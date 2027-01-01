from dataclasses import replace
from datetime import UTC, date, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import select, text
from sqlalchemy.orm import Session, selectinload

from app import demo_mock
from app import seed_demo as seed_module
from app.core.config import Settings
from app.database.connection import create_sqlite_engine
from app.demo_mock import run_demo
from app.main import app
from app.models.rehabilitation import (
    Exercise,
    Measurement,
    Patient,
    RehabilitationSession,
)
from app.seed_demo import SeedConfig, seed_demo
from app.services.mock_measurements import MockConfig, mock_measurements


def test_mock_reports_unrounded_angles_and_running_range() -> None:
    valid = []
    for event in mock_measurements(MockConfig(amplitude_deg=73.25713)):
        if event.measurement_valid:
            valid.append(event.angle_deg)
            assert event.rom_deg == max(valid) - min(valid)
    assert any(angle != round(angle, 2) for angle in valid)


def snapshot(settings: Settings) -> list[list[tuple]]:
    engine = create_sqlite_engine(settings.sqlite_path)
    try:
        with engine.connect() as connection:
            return [
                connection.execute(select(table).order_by(table.c.id)).all()
                for table in (
                    Patient.__table__,
                    Exercise.__table__,
                    RehabilitationSession.__table__,
                    Measurement.__table__,
                )
            ]
    finally:
        engine.dispose()


def test_seed_reproducibility_and_idempotency(tmp_path, monkeypatch) -> None:
    config = SeedConfig(seed=7, patients=3, sessions=9, reference_date=date(2026, 1, 1))
    first_db = tmp_path / "first.sqlite3"
    monkeypatch.setenv("PHYSIOLENS_SQLITE_PATH", str(first_db))
    first = seed_demo(config)
    second_settings = Settings(sqlite_path=tmp_path / "second.sqlite3")
    assert seed_demo(config, second_settings) == first
    original = snapshot(Settings())
    assert snapshot(second_settings) == original
    assert [len(rows) for rows in original] == [3, 4, 9, first.measurements]
    assert seed_demo(config) == replace(first, created=False)
    assert snapshot(Settings()) == original
    new_batch = seed_demo(config.model_copy(update={"seed": 8}))
    assert new_batch.batch != first.batch
    assert [len(rows) for rows in snapshot(Settings())][:3] == [6, 4, 18]


def test_default_data_relationships_timing_and_progress(tmp_path, monkeypatch) -> None:
    reference = datetime(2026, 12, 28)
    monkeypatch.setattr(seed_module, "utc_now", lambda: reference)
    settings = Settings(sqlite_path=tmp_path / "default.sqlite3")
    result = seed_demo(SeedConfig(), settings)
    assert (result.patients, result.exercises, result.sessions) == (15, 4, 240)
    engine = create_sqlite_engine(settings.sqlite_path)
    oldest = datetime(2026, 11, 30)
    try:
        with Session(engine) as db:
            assert db.scalar(text("PRAGMA foreign_keys")) == 1
            assert db.execute(text("PRAGMA foreign_key_check")).all() == []
            sessions = db.scalars(
                select(RehabilitationSession)
                .options(
                    selectinload(RehabilitationSession.measurements),
                    selectinload(RehabilitationSession.patient),
                    selectinload(RehabilitationSession.exercise),
                )
                .order_by(RehabilitationSession.started_at)
            ).all()
            assert len({session.started_at.date() for session in sessions}) == 28
            assert (
                sum(len(session.measurements) for session in sessions)
                == result.measurements
            )
            assert {session.exercise.movement_type for session in sessions} == {
                "flexion",
                "extension",
            }
            assert any(
                not sample.measurement_valid
                for session in sessions
                for sample in session.measurements
            )
            for session in sessions:
                assert session.status == "completed"
                assert session.measurement_source == "mock" and session.is_synthetic
                assert session.patient.is_synthetic
                assert session.patient.patient_code.startswith("DEMO-P3-")
                assert session.side == session.patient.affected_side
                assert oldest <= session.started_at < session.ended_at < reference
                samples = sorted(
                    session.measurements, key=lambda sample: sample.timestamp_ms
                )
                assert len(samples) >= 60
                assert samples[0].timestamp_ms == 0
                assert (
                    session.started_at
                    + timedelta(milliseconds=samples[-1].timestamp_ms)
                    == session.ended_at
                )
                assert all(sample.is_synthetic for sample in samples)
                valid = [sample for sample in samples if sample.measurement_valid]
                assert all(
                    0 <= sample.angle_deg <= 180 and sample.invalid_reason is None
                    for sample in valid
                )
                assert all(
                    sample.angle_deg is None and sample.invalid_reason
                    for sample in samples
                    if not sample.measurement_valid
                )
                assert [sample.repetitions for sample in samples] == sorted(
                    sample.repetitions for sample in samples
                )
                assert session.min_angle_deg == min(
                    sample.angle_deg for sample in valid
                )
                assert session.max_angle_deg == max(
                    sample.angle_deg for sample in valid
                )
                assert (
                    session.rom_deg
                    == valid[-1].rom_deg
                    == session.max_angle_deg - session.min_angle_deg
                )
                assert session.repetitions == max(
                    sample.repetitions for sample in valid
                )

            improving = [
                s.rom_deg
                for s in sessions
                if s.patient.display_name == "Demo Improving 001"
            ]
            stable = [
                s.rom_deg
                for s in sessions
                if s.patient.display_name == "Demo Stable 002"
            ]
            fluctuating = [
                s.rom_deg
                for s in sessions
                if s.patient.display_name == "Demo Fluctuating 003"
            ]
            assert improving[-1] > improving[0] + 30
            assert max(stable) - min(stable) < 5
            assert fluctuating[1] > fluctuating[0] > fluctuating[2]
    finally:
        engine.dispose()


def test_future_seed_date_is_rejected_and_legacy_batch_is_preserved(
    tmp_path, monkeypatch
) -> None:
    settings = Settings(sqlite_path=tmp_path / "legacy.sqlite3")
    legacy_config = SeedConfig(patients=3, sessions=4, reference_date=date(2027, 1, 4))
    monkeypatch.setattr(seed_module, "utc_now", lambda: datetime(2026, 12, 28, 23, 59))
    with pytest.raises(ValueError, match="on or before the current UTC date"):
        seed_demo(legacy_config, settings)
    assert not settings.sqlite_path.exists()

    # Recreate the old batch under a clock when its reference date is allowed.
    monkeypatch.setattr(seed_module, "utc_now", lambda: datetime(2027, 1, 4))
    legacy = seed_demo(legacy_config, settings)
    before = snapshot(settings)

    default_config = SeedConfig(patients=3, sessions=4)
    monkeypatch.setattr(seed_module, "utc_now", lambda: datetime(2026, 12, 28))
    current = seed_demo(default_config, settings)
    assert current.batch != legacy.batch
    after = snapshot(settings)
    assert [len(rows) for rows in after] == [
        6,
        4,
        8,
        legacy.measurements + current.measurements,
    ]
    assert all(
        row in newer
        for older, newer in zip(before, after, strict=True)
        for row in older
    )

    monkeypatch.setattr(seed_module, "utc_now", lambda: datetime(2026, 12, 29))
    assert seed_demo(SeedConfig(patients=3, sessions=4), settings) == replace(
        current, created=False
    )
    assert snapshot(settings) == after


def test_mock_stream_direction_and_invalid_tracking() -> None:
    config = MockConfig(
        duration_ms=9050, interval_ms=1000, seed=5, invalid_probability=1
    )
    stream = list(mock_measurements(config))
    assert stream == list(mock_measurements(config))
    assert stream != list(mock_measurements(config.model_copy(update={"seed": 9})))
    assert [event.timestamp_ms for event in stream] == [*range(0, 9050, 1000), 9050]
    assert all(event.is_synthetic for event in stream)
    assert stream[0].repetitions == 0 and stream[-1].repetitions == 2
    assert all(
        not event.measurement_valid
        and event.angle_deg is None
        and event.invalid_reason
        and event.repetitions == 0
        for event in stream[1:-1]
    )
    flexion = list(
        mock_measurements(
            MockConfig(duration_ms=4000, interval_ms=1000, invalid_probability=0)
        )
    )
    extension = list(
        mock_measurements(
            MockConfig(
                exercise="elbow_extension",
                duration_ms=4000,
                interval_ms=1000,
                invalid_probability=0,
            )
        )
    )
    assert flexion[0].angle_deg < flexion[2].angle_deg
    assert extension[0].angle_deg > extension[2].angle_deg
    with pytest.raises(ValidationError):
        MockConfig(interval_ms=0)


def test_demo_api_and_seed_preserve_unrelated_data(tmp_path, monkeypatch) -> None:
    monkeypatch.setenv("PHYSIOLENS_SQLITE_PATH", str(tmp_path / "integration.sqlite3"))
    config = SeedConfig(patients=3, sessions=6)
    with TestClient(app) as client:

        def request(method, path, payload):
            response = client.request(method, f"/api/v1{path}", json=payload)
            assert response.is_success, response.text
            return response.json()

        unrelated = request(
            "POST",
            "/patients",
            {
                "patient_code": "KEEP-001",
                "display_name": "Existing Demo",
                "affected_side": "left",
            },
        )
        exercise = request(
            "POST",
            "/exercises",
            {
                "exercise_code": "elbow_extension",
                "name": "Existing extension",
                "joint": "elbow",
                "movement_type": "extension",
            },
        )
        camera = request(
            "POST",
            "/sessions",
            {
                "patient_id": unrelated["id"],
                "exercise_id": exercise["id"],
                "side": "left",
                "measurement_source": "camera",
                "started_at": "2026-01-01T00:00:00Z",
            },
        )
        seed = seed_demo(config)
        assert request("GET", f"/patients/{unrelated['id']}", None) == unrelated
        assert request("GET", f"/exercises/{exercise['id']}", None) == exercise
        assert request("GET", f"/sessions/{camera['id']}", None) == camera

        start = datetime(2025, 6, 3, tzinfo=UTC)
        mock = MockConfig(
            exercise="elbow_extension", duration_ms=4250, interval_ms=200, seed=7
        )
        demo = run_demo(request, seed.first_patient_id, mock, start)
        summary = demo["session"]
        assert summary["status"] == "completed"
        assert summary["measurement_source"] == "mock" and summary["is_synthetic"]
        assert summary["exercise_id"] == exercise["id"]
        assert datetime.fromisoformat(summary["ended_at"]) == start + timedelta(
            milliseconds=4250
        )
        samples = request("GET", f"/sessions/{summary['id']}/measurements", None)
        assert len(samples) == demo["measurements"] == 23
        assert samples[-1]["timestamp_ms"] == 4250
        assert demo["invalid_measurements"] > 0
        assert all(sample["is_synthetic"] for sample in samples)
        assert summary["rom_deg"] == samples[-1]["rom_deg"]
        assert summary["repetitions"] == 1
        before = snapshot(Settings())
        assert seed_demo(config) == replace(seed, created=False)
        assert snapshot(Settings()) == before


def test_seed_preserves_database_on_catalog_conflict(tmp_path, monkeypatch) -> None:
    monkeypatch.setenv("PHYSIOLENS_SQLITE_PATH", str(tmp_path / "conflict.sqlite3"))
    with TestClient(app) as client:
        response = client.post(
            "/api/v1/exercises",
            json={
                "exercise_code": "elbow_extension",
                "name": "Conflicting demo exercise",
                "joint": "elbow",
                "movement_type": "flexion",
            },
        )
        assert response.status_code == 201
    before = snapshot(Settings())
    with pytest.raises(ValueError, match="incompatible movement"):
        seed_demo(SeedConfig(patients=3, sessions=3))
    assert snapshot(Settings()) == before


def test_accelerated_demo_defaults_to_ending_now(tmp_path, monkeypatch) -> None:
    monkeypatch.setenv("PHYSIOLENS_SQLITE_PATH", str(tmp_path / "timing.sqlite3"))
    now = datetime(2026, 12, 28, 0, 0, 3, 123456, tzinfo=UTC)
    monkeypatch.setattr(seed_module, "utc_now", lambda: now.replace(tzinfo=None))
    monkeypatch.setattr(demo_mock, "utc_now", lambda: now.replace(tzinfo=None))
    seeded = seed_demo(SeedConfig(patients=1, sessions=1))
    mock = MockConfig(duration_ms=12_000)

    with TestClient(app) as client:

        def request(method, path, payload):
            response = client.request(method, f"/api/v1{path}", json=payload)
            assert response.is_success, response.text
            return response.json()

        result = run_demo(request, seeded.first_patient_id, mock)
        summary = result["session"]
        duration = timedelta(milliseconds=mock.duration_ms)
        assert summary["status"] == "completed"
        assert datetime.fromisoformat(summary["started_at"]) == now - duration
        assert datetime.fromisoformat(summary["ended_at"]) == now
        measurements = request("GET", f"/sessions/{summary['id']}/measurements", None)
        assert measurements[-1]["timestamp_ms"] == mock.duration_ms

        with pytest.raises(ValueError, match="end at or before the current UTC time"):
            run_demo(
                request,
                seeded.first_patient_id,
                mock,
                started_at=now - timedelta(seconds=1),
            )
        assert len(request("GET", "/sessions", None)) == 2
