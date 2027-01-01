from collections.abc import Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from csv import DictReader
from datetime import datetime
from io import StringIO
from pathlib import Path
from threading import Event

import pytest
from fastapi.testclient import TestClient
from httpx2 import Response
from sqlalchemy import event, inspect, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.main import app
from app.models.rehabilitation import Measurement, RehabilitationSession
from app.routers import sessions

API = "/api/v1"
SESSION_START = "2024-01-02T03:00:00Z"
SESSION_END = "2024-01-02T03:00:02Z"
PATIENT = {
    "patient_code": "TEST-001",
    "display_name": "Demo Patient",
    "affected_side": "right",
}
EXERCISE = {
    "exercise_code": "elbow_flexion",
    "name": "Elbow flexion",
    "joint": "elbow",
    "movement_type": "flexion",
}
MEASUREMENT = {
    "timestamp_ms": 1500,
    "angle_deg": 95,
    "rom_deg": 10,
    "repetitions": 2,
    "measurement_valid": True,
    "is_synthetic": True,
}


@pytest.fixture
def database_path(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    path = tmp_path / "physiolens.sqlite3"
    monkeypatch.setenv("PHYSIOLENS_SQLITE_PATH", str(path))
    return path


@pytest.fixture
def client(database_path: Path) -> Iterator[TestClient]:
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture
def session_payload(client: TestClient) -> dict:
    patient = client.post(f"{API}/patients", json=PATIENT)
    exercise = client.post(f"{API}/exercises", json=EXERCISE)
    assert patient.status_code == exercise.status_code == 201
    return {
        "patient_id": patient.json()["id"],
        "exercise_id": exercise.json()["id"],
        "side": "right",
        "measurement_source": "mock",
        "started_at": SESSION_START,
    }


@pytest.fixture
def session_url(client: TestClient, session_payload: dict) -> str:
    response = client.post(f"{API}/sessions", json=session_payload)
    assert response.status_code == 201
    return f"{API}/sessions/{response.json()['id']}"


def test_tables_and_foreign_keys(client: TestClient) -> None:
    engine = app.state.engine
    schema = inspect(engine)
    assert set(schema.get_table_names()) == {
        "patients",
        "exercises",
        "rehabilitation_sessions",
        "measurements",
        "safety_events",
        "doctor_reviews",
        "exercise_plans",
    }
    assert {
        fk["referred_table"]
        for fk in schema.get_foreign_keys("rehabilitation_sessions")
    } == {
        "patients",
        "exercises",
        "exercise_plans",
    }
    assert (
        schema.get_foreign_keys("measurements")[0]["referred_table"]
        == "rehabilitation_sessions"
    )
    with engine.begin() as connection:
        assert connection.scalar(text("PRAGMA foreign_keys")) == 1
        with pytest.raises(IntegrityError, match="FOREIGN KEY constraint failed"):
            connection.execute(
                text("""
                INSERT INTO measurements (
                    session_id, timestamp_ms, repetitions, measurement_valid, is_synthetic, created_at
                ) VALUES (999, 0, 0, 0, 1, CURRENT_TIMESTAMP)
            """)
            )


def test_patient_catalog(client: TestClient) -> None:
    url = f"{API}/patients"
    assert client.get(url).json() == []
    response = client.post(url, json=PATIENT)
    assert response.status_code == 201
    patient = response.json()
    assert patient["is_synthetic"] is True
    assert patient["created_at"].endswith("Z")
    assert client.get(url).json() == [patient]
    assert client.get(f"{url}/{patient['id']}").json() == patient
    assert client.post(url, json=PATIENT).status_code == 409
    assert client.post(url, json=PATIENT | {"is_synthetic": False}).status_code == 422
    assert client.post(url, json=PATIENT | {"age": -1}).status_code == 422
    assert client.get(f"{url}/999").status_code == 404


def test_exercise_catalog(client: TestClient) -> None:
    url = f"{API}/exercises"
    flexion = client.post(url, json=EXERCISE)
    extension = client.post(
        url,
        json=EXERCISE
        | {
            "exercise_code": "elbow_extension",
            "movement_type": "extension",
            "name": "Elbow extension",
        },
    )
    assert flexion.status_code == extension.status_code == 201
    assert client.get(url).json() == [flexion.json(), extension.json()]
    assert client.get(f"{url}/{extension.json()['id']}").json() == extension.json()
    assert client.post(url, json=EXERCISE).status_code == 409
    assert client.post(url, json=EXERCISE | {"joint": "knee"}).status_code == 422
    assert client.get(f"{url}/999").status_code == 404


def test_session_creation_retrieval_and_filter(
    client: TestClient, session_payload: dict
) -> None:
    url = f"{API}/sessions"
    response = client.post(
        url, json=session_payload | {"started_at": "2026-12-28T10:00:00+07:00"}
    )
    assert response.status_code == 201
    session = response.json()
    assert session["started_at"] == "2026-12-28T03:00:00Z"
    assert session["status"] == "in_progress"
    assert session["ended_at"] is None
    assert session["is_synthetic"] is True
    second_patient = client.post(
        f"{API}/patients", json=PATIENT | {"patient_code": "TEST-002"}
    )
    second = client.post(
        url, json=session_payload | {"patient_id": second_patient.json()["id"]}
    )
    assert second.status_code == 201
    assert client.get(url).json() == [session, second.json()]
    assert client.get(url, params={"patient_id": session["patient_id"]}).json() == [
        session
    ]
    assert client.get(f"{url}/{session['id']}").json() == session


def test_missing_and_invalid_identifiers(
    client: TestClient, session_payload: dict
) -> None:
    url = f"{API}/sessions"
    for missing_field in ("patient_id", "exercise_id"):
        assert (
            client.post(url, json=session_payload | {missing_field: 999}).status_code
            == 404
        )
        assert (
            client.post(url, json=session_payload | {missing_field: 0}).status_code
            == 422
        )
    assert client.get(f"{url}/999").status_code == 404
    assert client.patch(f"{url}/999/complete").status_code == 404
    assert client.get(f"{url}/999/measurements").status_code == 404
    assert client.post(f"{url}/999/measurements", json=MEASUREMENT).status_code == 404
    assert (
        client.post(url, json=session_payload | {"side": "unknown"}).status_code == 422
    )
    assert (
        client.post(
            url, json=session_payload | {"measurement_source": "video"}
        ).status_code
        == 422
    )


@pytest.mark.parametrize(
    "changes",
    [
        {"angle_deg": None},
        {"angle_deg": -1},
        {"angle_deg": 181},
        {"angle_deg": "Infinity"},
        {"rom_deg": "NaN"},
        {"timestamp_ms": -1},
        {"repetitions": -1},
        {"measurement_valid": False, "angle_deg": None},
        {"measurement_valid": False, "angle_deg": None, "invalid_reason": " "},
        {"measurement_valid": False, "angle_deg": 0, "invalid_reason": "occlusion"},
        {"measurement_valid": True, "invalid_reason": "occlusion"},
    ],
)
def test_measurement_validation(
    client: TestClient, session_url: str, changes: dict
) -> None:
    assert (
        client.post(
            f"{session_url}/measurements", json=MEASUREMENT | changes
        ).status_code
        == 422
    )
    assert client.get(f"{session_url}/measurements").json() == []


def test_nonfinite_json_number(client: TestClient, session_url: str) -> None:
    response = client.post(
        f"{session_url}/measurements",
        content='{"timestamp_ms":0,"angle_deg":1e999,"repetitions":0,'
        '"measurement_valid":true,"is_synthetic":true}',
        headers={"Content-Type": "application/json"},
    )
    assert response.status_code == 422


def test_completion_uses_valid_samples(client: TestClient, session_url: str) -> None:
    measurements_url = f"{session_url}/measurements"
    samples = [
        MEASUREMENT,
        MEASUREMENT | {"timestamp_ms": 500, "angle_deg": 25, "repetitions": 1},
        MEASUREMENT
        | {
            "timestamp_ms": 1900,
            "angle_deg": None,
            "repetitions": 100,
            "measurement_valid": False,
            "invalid_reason": "occlusion",
        },
    ]
    responses = [client.post(measurements_url, json=sample) for sample in samples]
    assert [response.status_code for response in responses] == [201, 201, 201]
    assert responses[2].json()["angle_deg"] is None

    # Simulate a numeric angle stored by an earlier Phase 2 build.
    with Session(app.state.engine) as db:
        legacy_sample = db.get(Measurement, responses[2].json()["id"])
        legacy_sample.angle_deg = 180
        db.commit()

    recorded = client.get(measurements_url).json()
    assert recorded == [responses[index].json() for index in (1, 0, 2)]
    assert all(
        record["session_id"] == int(session_url.rsplit("/", 1)[1])
        for record in recorded
    )

    response = client.patch(f"{session_url}/complete", json={"ended_at": SESSION_END})
    assert response.status_code == 200
    summary = response.json()
    assert summary["status"] == "completed"
    assert (summary["min_angle_deg"], summary["max_angle_deg"], summary["rom_deg"]) == (
        25,
        95,
        70,
    )
    assert summary["repetitions"] == 2
    assert summary["ended_at"] == SESSION_END
    assert client.get(session_url).json() == summary
    assert client.patch(f"{session_url}/complete").status_code == 409
    assert client.post(measurements_url, json=MEASUREMENT).status_code == 409


@pytest.mark.parametrize(
    ("minimum", "maximum"), [(0.0, 79.345678), (25.121337, 104.949873), (0.0, 0.0)]
)
def test_completion_preserves_angle_precision_and_zero(
    client: TestClient, session_url: str, minimum: float, maximum: float
) -> None:
    for payload in [
        MEASUREMENT | {"timestamp_ms": 0, "angle_deg": minimum},
        MEASUREMENT | {"timestamp_ms": 500, "angle_deg": maximum},
        MEASUREMENT
        | {
            "timestamp_ms": 1900,
            "angle_deg": None,
            "rom_deg": 180,
            "repetitions": 100,
            "measurement_valid": False,
            "invalid_reason": "occlusion",
        },
    ]:
        assert (
            client.post(f"{session_url}/measurements", json=payload).status_code == 201
        )
    response = client.patch(f"{session_url}/complete", json={"ended_at": SESSION_END})
    assert response.status_code == 200
    result = response.json()
    assert result["min_angle_deg"] == minimum
    assert result["max_angle_deg"] == maximum
    assert result["rom_deg"] == maximum - minimum
    assert result["repetitions"] == MEASUREMENT["repetitions"]


@pytest.mark.parametrize("measurement_valid", [True, False])
def test_completion_rejects_latest_timestamp_past_duration(
    client: TestClient, session_url: str, measurement_valid: bool
) -> None:
    measurements_url = f"{session_url}/measurements"
    latest = MEASUREMENT | {
        "measurement_valid": measurement_valid,
        "angle_deg": 95 if measurement_valid else None,
        "invalid_reason": None if measurement_valid else "occlusion",
    }
    assert client.post(measurements_url, json=latest).status_code == 201
    earlier = MEASUREMENT | {"timestamp_ms": 300}
    assert client.post(measurements_url, json=earlier).status_code == 201
    before = client.get(session_url).json()

    response = client.patch(
        f"{session_url}/complete", json={"ended_at": "2024-01-02T03:00:01.499999Z"}
    )
    assert response.status_code == 422
    assert (
        response.json()["detail"]
        == "Latest measurement timestamp_ms exceeds session duration"
    )
    assert client.get(session_url).json() == before

    response = client.patch(
        f"{session_url}/complete", json={"ended_at": "2024-01-02T10:00:01.500+07:00"}
    )
    assert response.status_code == 200
    assert response.json()["status"] == "completed"
    assert response.json()["ended_at"] == "2024-01-02T03:00:01.500000Z"


def test_completion_with_default_end_checks_duration(
    client: TestClient, session_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    assert (
        client.post(f"{session_url}/measurements", json=MEASUREMENT).status_code == 201
    )
    monkeypatch.setattr(sessions, "utc_now", lambda: datetime(2024, 1, 2, 3, 0, 1))
    assert client.patch(f"{session_url}/complete").status_code == 422
    assert client.get(session_url).json()["status"] == "in_progress"
    monkeypatch.setattr(sessions, "utc_now", lambda: datetime(2024, 1, 2, 3, 0, 2))
    response = client.patch(f"{session_url}/complete")
    assert response.status_code == 200
    assert response.json()["ended_at"] == SESSION_END


def test_no_valid_angles_and_completion_time(
    client: TestClient, session_url: str
) -> None:
    invalid = MEASUREMENT | {
        "measurement_valid": False,
        "invalid_reason": "missing landmarks",
    }
    del invalid["angle_deg"]
    recorded = client.post(f"{session_url}/measurements", json=invalid)
    assert recorded.status_code == 201
    assert recorded.json()["angle_deg"] is None
    assert (
        client.patch(
            f"{session_url}/complete", json={"ended_at": "2000-01-01T00:00:00Z"}
        ).status_code
        == 422
    )
    response = client.patch(f"{session_url}/complete", json={"ended_at": SESSION_END})
    assert response.status_code == 200
    summary = response.json()
    assert (
        summary["min_angle_deg"]
        is summary["max_angle_deg"]
        is summary["rom_deg"]
        is None
    )
    assert summary["repetitions"] == 0


def test_cancelled_session_rejects_writes(client: TestClient, session_url: str) -> None:
    with Session(app.state.engine) as db:
        record = db.get(RehabilitationSession, int(session_url.rsplit("/", 1)[1]))
        record.status = "cancelled"
        db.commit()
    assert client.get(session_url).json()["status"] == "cancelled"
    assert client.patch(f"{session_url}/complete").status_code == 409
    assert (
        client.post(f"{session_url}/measurements", json=MEASUREMENT).status_code == 409
    )
    assert (
        client.post(
            f"{session_url}/measurements/batch", json={"measurements": [MEASUREMENT]}
        ).status_code
        == 409
    )
    assert client.get(f"{session_url}/export.csv").status_code == 409


def test_camera_and_mock_provenance(
    client: TestClient, session_payload: dict, session_url: str
) -> None:
    assert (
        client.post(
            f"{session_url}/measurements", json=MEASUREMENT | {"is_synthetic": False}
        ).status_code
        == 422
    )
    camera = client.post(
        f"{API}/sessions", json=session_payload | {"measurement_source": "camera"}
    )
    assert camera.status_code == 201
    session = camera.json()
    assert session["is_synthetic"] is False
    patient = client.get(f"{API}/patients/{session['patient_id']}").json()
    assert patient["is_synthetic"] is True
    url = f"{API}/sessions/{session['id']}/measurements"
    assert client.post(url, json=MEASUREMENT).status_code == 422
    response = client.post(url, json=MEASUREMENT | {"is_synthetic": False})
    assert response.status_code == 201
    assert response.json()["is_synthetic"] is False


def test_persistence_across_startup(database_path: Path) -> None:
    with TestClient(app) as client:
        created = client.post(f"{API}/patients", json=PATIENT)
        assert created.status_code == 201
    with TestClient(app) as client:
        assert client.get(f"{API}/patients").json() == [created.json()]


def test_cors_and_openapi(client: TestClient) -> None:
    headers = {
        "Origin": "http://localhost:3000",
        "Access-Control-Request-Method": "PATCH",
    }
    assert (
        client.options(f"{API}/sessions/1/complete", headers=headers).headers[
            "access-control-allow-origin"
        ]
        == headers["Origin"]
    )
    headers["Origin"] = "http://example.test"
    assert (
        client.options(f"{API}/sessions/1/complete", headers=headers).status_code == 400
    )
    paths = client.get("/openapi.json").json()["paths"]
    assert (
        sum(len(methods) for path, methods in paths.items() if path.startswith(API))
        == 29
    )


def test_batch_saves_every_sample_or_none(client: TestClient, session_url: str) -> None:
    url = f"{session_url}/measurements"
    samples = [{**MEASUREMENT, "timestamp_ms": ms} for ms in (0, 200, 400)]
    saved = client.post(f"{url}/batch", json={"measurements": samples})
    assert saved.status_code == 201
    assert saved.json() == client.get(url).json()
    assert [item["timestamp_ms"] for item in saved.json()] == [0, 200, 400]

    other_source = {**samples[0], "is_synthetic": not samples[0]["is_synthetic"]}
    invalid = {**samples[0], "angle_deg": None}
    for body in ([samples[0], other_source], [samples[0], invalid], [], samples * 34):
        response = client.post(f"{url}/batch", json={"measurements": body})
        assert response.status_code == 422
    assert len(client.get(url).json()) == 3

    client.patch(f"{session_url}/complete")
    closed = client.post(f"{url}/batch", json={"measurements": samples})
    assert closed.status_code == 409


def test_camera_batch_retry_is_idempotent_and_conflicts_are_atomic(
    client: TestClient, session_payload: dict
) -> None:
    response = client.post(
        f"{API}/sessions", json=session_payload | {"measurement_source": "camera"}
    )
    session_id = response.json()["id"]
    url = f"{API}/sessions/{session_id}/measurements"
    first, second, third = [
        MEASUREMENT | {"is_synthetic": False, "timestamp_ms": ms, "repetitions": count}
        for ms, count in ((0, 0), (200, 1), (400, 1))
    ]
    assert (
        client.post(f"{url}/batch", json={"measurements": [second, first]}).status_code
        == 422
    )
    assert (
        client.post(f"{url}/batch", json={"measurements": [first, first]}).status_code
        == 422
    )
    assert client.get(url).json() == []

    batch = {"measurements": [first, second]}
    initial = client.post(f"{url}/batch", json=batch)
    assert initial.status_code == 201
    assert client.post(f"{url}/batch", json=batch).json() == initial.json()
    assert client.post(url, json=second).json() == initial.json()[1]
    assert client.post(url, json=first | {"timestamp_ms": 100}).status_code == 409
    assert client.post(url, json=second | {"angle_deg": 90}).status_code == 409
    assert client.post(url, json=third | {"repetitions": 0}).status_code == 422
    assert (
        client.post(f"{url}/batch", json={"measurements": [second, third]}).status_code
        == 409
    )
    assert client.get(url).json() == initial.json()
    assert client.post(url, json=third).status_code == 201
    assert client.patch(f"{API}/sessions/{session_id}/complete").status_code == 200
    assert client.post(f"{url}/batch", json=batch).status_code == 409


def race_session_requests(
    first: Callable[[], Response], second: Callable[[], Response]
) -> tuple[Response, Response]:
    """Hold the first SQLite writer until the second request attempts to begin."""
    first_has_lock = Event()
    second_attempted_begin = Event()
    release_first = Event()
    engine = app.state.engine

    def before_begin(_conn, _cursor, statement, *_args):
        if statement == "BEGIN IMMEDIATE" and first_has_lock.is_set():
            second_attempted_begin.set()

    def after_begin(_conn, _cursor, statement, *_args):
        if statement == "BEGIN IMMEDIATE" and not first_has_lock.is_set():
            first_has_lock.set()
            assert release_first.wait(timeout=10), "First writer was not released"

    event.listen(engine, "before_cursor_execute", before_begin)
    event.listen(engine, "after_cursor_execute", after_begin)
    try:
        with ThreadPoolExecutor(max_workers=2) as executor:
            first_result = executor.submit(first)
            try:
                assert first_has_lock.wait(timeout=10), "First writer did not begin"
                second_result = executor.submit(second)
                assert second_attempted_begin.wait(timeout=10), (
                    "Second writer did not begin"
                )
            finally:
                release_first.set()
            return first_result.result(timeout=10), second_result.result(timeout=10)
    finally:
        event.remove(engine, "after_cursor_execute", after_begin)
        event.remove(engine, "before_cursor_execute", before_begin)


@pytest.fixture
def camera_url(client: TestClient, session_payload: dict) -> str:
    response = client.post(
        f"{API}/sessions", json=session_payload | {"measurement_source": "camera"}
    )
    assert response.status_code == 201
    return f"{API}/sessions/{response.json()['id']}"


@pytest.fixture
def camera_samples() -> list[dict]:
    return [
        MEASUREMENT
        | {
            "is_synthetic": False,
            "timestamp_ms": 200 * rep,
            "angle_deg": angle,
            "repetitions": rep,
        }
        for rep, angle in enumerate((0, 63.25, 92))
    ]


@pytest.mark.parametrize("overlap", [False, True], ids=["identical", "overlapping"])
def test_concurrent_camera_batches(
    client: TestClient, camera_url: str, camera_samples: list[dict], overlap: bool
) -> None:
    measurements = f"{camera_url}/measurements"
    first_batch = {"measurements": camera_samples[:2]}
    second_batch = {"measurements": camera_samples[1:]} if overlap else first_batch
    first, second = race_session_requests(
        lambda: client.post(f"{measurements}/batch", json=first_batch),
        lambda: client.post(f"{measurements}/batch", json=second_batch),
    )
    assert first.status_code == 201
    assert second.status_code == (409 if overlap else 201)
    if not overlap:
        assert second.json() == first.json()
    stored = client.get(measurements).json()
    assert stored == first.json()
    assert [sample["timestamp_ms"] for sample in stored] == [0, 200]

    completed = client.patch(f"{camera_url}/complete", json={"ended_at": SESSION_END})
    assert completed.status_code == 200
    assert completed.json()["rom_deg"] == 63.25
    assert completed.json()["repetitions"] == 1
    assert client.post(f"{measurements}/batch", json=second_batch).status_code == 409
    assert client.get(measurements).json() == stored


@pytest.mark.parametrize(
    "complete_first", [False, True], ids=["batch-first", "complete-first"]
)
def test_camera_batch_races_completion(
    client: TestClient,
    camera_url: str,
    camera_samples: list[dict],
    complete_first: bool,
) -> None:
    measurements = f"{camera_url}/measurements"
    initial = client.post(measurements, json=camera_samples[0])
    assert initial.status_code == 201

    def post_batch():
        return client.post(
            f"{measurements}/batch", json={"measurements": camera_samples[1:]}
        )

    def complete():
        return client.patch(f"{camera_url}/complete", json={"ended_at": SESSION_END})

    if complete_first:
        completed, submitted = race_session_requests(complete, post_batch)
    else:
        submitted, completed = race_session_requests(post_batch, complete)
    assert completed.status_code == 200
    assert submitted.status_code == (409 if complete_first else 201)
    stored = client.get(measurements).json()
    assert stored == (
        [initial.json()] if complete_first else [initial.json(), *submitted.json()]
    )
    assert [sample["timestamp_ms"] for sample in stored] == (
        [0] if complete_first else [0, 200, 400]
    )
    angles = [sample["angle_deg"] for sample in stored]
    summary = completed.json()
    assert summary == client.get(camera_url).json()
    assert summary["status"] == "completed"
    assert summary["min_angle_deg"] == min(angles)
    assert summary["max_angle_deg"] == max(angles)
    assert summary["rom_deg"] == max(angles) - min(angles)
    assert summary["repetitions"] == max(sample["repetitions"] for sample in stored)
    assert post_batch().status_code == 409
    assert client.get(measurements).json() == stored


@pytest.mark.parametrize(
    "complete_first", [False, True], ids=["alert-first", "complete-first"]
)
def test_safety_event_races_completion(
    client: TestClient,
    camera_url: str,
    camera_samples: list[dict],
    complete_first: bool,
) -> None:
    measurements = f"{camera_url}/measurements"
    batch = client.post(f"{measurements}/batch", json={"measurements": camera_samples})
    assert batch.status_code == 201

    def alert():
        return client.post(
            f"{camera_url}/safety-events",
            json={"kind": "pain", "angle_deg": 92, "timestamp_ms": 400},
        )

    def complete():
        return client.patch(
            f"{camera_url}/complete",
            json={"ended_at": SESSION_END, "pain_reported": False},
        )

    if complete_first:
        completed, submitted = race_session_requests(complete, alert)
    else:
        submitted, completed = race_session_requests(alert, complete)
    assert completed.status_code == 200
    assert submitted.status_code == (409 if complete_first else 200)
    summary = completed.json()
    assert summary == client.get(camera_url).json()
    assert summary["status"] == "completed"
    assert summary["pain_reported"] is (not complete_first)
    assert [event["kind"] for event in summary["safety_events"]] == (
        [] if complete_first else ["pain"]
    )
    assert ("pain" in summary["review_reasons"]) is (not complete_first)
    assert summary["rom_deg"] == 92 and summary["repetitions"] == 2
    assert alert().status_code == 409
    assert client.get(measurements).json() == batch.json()


@pytest.mark.parametrize("source", ["camera", "mock"])
def test_csv_exports_persisted_samples_with_precision_and_provenance(
    client: TestClient, session_payload: dict, source: str
) -> None:
    name = '  =Gập khuỷu tay, "trái"'
    exercise = client.post(
        f"{API}/exercises",
        json=EXERCISE | {"exercise_code": "csv-elbow", "name": name},
    )
    assert exercise.status_code == 201
    created = client.post(
        f"{API}/sessions",
        json=session_payload
        | {
            "exercise_id": exercise.json()["id"],
            "measurement_source": source,
            "side": "left",
        },
    )
    sid = created.json()["id"]
    url = f"{API}/sessions/{sid}"
    csv_url = f"{url}/export.csv"
    assert client.get(csv_url).status_code == 409
    synthetic = source == "mock"
    sample = MEASUREMENT | {"is_synthetic": synthetic, "repetitions": 0}
    samples = [
        sample | {"timestamp_ms": 0, "angle_deg": 0, "rom_deg": 0, "confidence": 0.92},
        sample
        | {
            "timestamp_ms": 200,
            "angle_deg": 78.123456789,
            "rom_deg": 78.123456789,
            "repetitions": 1,
            "compensation": "none",
            "plane_offset_deg": 2.125,
            "trunk_lean_deg": 3.25,
        },
        sample
        | {
            "timestamp_ms": 400,
            "angle_deg": None,
            "rom_deg": None,
            "measurement_valid": False,
            "invalid_reason": "@Mất dấu",
            "repetitions": 1,
        },
    ]
    assert (
        client.post(
            f"{url}/measurements/batch", json={"measurements": samples}
        ).status_code
        == 201
    )
    result = client.patch(f"{url}/complete")
    assert result.status_code == 200
    assert result.json()["rom_deg"] == 78.123456789
    assert result.json()["repetitions"] == 1

    download = client.get(csv_url)
    assert download.status_code == 200
    assert download.headers["content-type"] == "text/csv; charset=utf-8"
    assert (
        download.headers["content-disposition"]
        == f'attachment; filename="physiolens-session-{sid}.csv"'
    )
    assert download.headers["cache-control"] == "private, no-store"
    assert download.content.startswith(b"\xef\xbb\xbf")
    rows = list(DictReader(StringIO(download.content.decode("utf-8-sig"))))
    assert [row["timestamp_ms"] for row in rows] == ["0", "200", "400"]
    for row in rows:
        assert row["session_id"] == str(sid)
        assert row["assessment_status"] == "draft_pending_review"
        assert row["exercise_code"] == "csv-elbow"
        assert row["exercise"] == "'" + name.lstrip()
        assert row["side"] == "left"
        assert row["measurement_source"] == source
        assert (
            row["session_is_synthetic"] == row["is_synthetic"] == str(synthetic).lower()
        )
    assert float(rows[0]["angle_deg"]) == 0
    assert rows[0]["confidence"] == "0.92"
    assert rows[1]["angle_deg"] == rows[1]["rom_deg"] == "78.123456789"
    assert rows[1]["repetitions"] == "1"
    assert rows[1]["compensation"] == "none"
    assert rows[1]["plane_offset_deg"] == "2.125"
    assert rows[1]["trunk_lean_deg"] == "3.25"
    assert rows[2]["angle_deg"] == rows[2]["rom_deg"] == ""
    assert rows[2]["measurement_valid"] == "false"
    assert rows[2]["invalid_reason"] == "'@Mất dấu"


def test_empty_completed_csv_preserves_session_metadata(
    client: TestClient, session_url: str
) -> None:
    assert client.patch(f"{session_url}/complete").status_code == 200
    download = client.get(f"{session_url}/export.csv")
    (row,) = DictReader(StringIO(download.content.decode("utf-8-sig")))
    assert row["session_id"] == session_url.rsplit("/", 1)[-1]
    assert row["session_is_synthetic"] == "true"
    assert row["timestamp_ms"] == row["measurement_valid"] == ""
    assert client.get(f"{API}/sessions/99999/export.csv").status_code == 404
