from collections.abc import Iterator
from datetime import datetime
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import inspect, text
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
        == 28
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
