import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import app
from app.seed_demo import SeedConfig, seed_demo


@pytest.fixture
def dashboard_client(tmp_path, monkeypatch):
    path = tmp_path / "dashboard.sqlite3"
    monkeypatch.setenv("PHYSIOLENS_SQLITE_PATH", str(path))
    with TestClient(app) as client:
        yield client, Settings(sqlite_path=path)


def test_dashboard_counts_are_live(dashboard_client):
    client, settings = dashboard_client
    endpoint = "/api/v1/dashboard/counts"
    assert client.get(endpoint).json() == {
        "patients": 0,
        "exercises": 0,
        "sessions": 0,
        "completed_sessions": 0,
        "measurements": 0,
    }
    seed = seed_demo(SeedConfig(patients=3, sessions=4), settings)
    assert client.get(endpoint).json() == {
        "patients": seed.patients,
        "exercises": seed.exercises,
        "sessions": seed.sessions,
        "completed_sessions": seed.sessions,
        "measurements": seed.measurements,
    }
    exercise = client.get("/api/v1/exercises").json()[0]
    created = client.post(
        "/api/v1/sessions",
        json={
            "patient_id": seed.first_patient_id,
            "exercise_id": exercise["id"],
            "side": "left",
            "measurement_source": "mock",
        },
    )
    assert created.status_code == 201
    assert client.get(endpoint).json()["sessions"] == 5
    assert client.get(endpoint).json()["completed_sessions"] == 4


def test_mock_preview_is_bounded_deterministic_and_read_only(dashboard_client):
    client, settings = dashboard_client
    seed_demo(SeedConfig(patients=1, sessions=1), settings)
    exercises = client.get("/api/v1/exercises").json()
    endpoint = "/api/v1/mock/measurements"
    payload = {
        "exercise_id": exercises[0]["id"],
        "duration_ms": 4000,
        "interval_ms": 200,
    }
    before = client.get("/api/v1/dashboard/counts").json()
    response = client.post(endpoint, json=payload)
    assert response.status_code == 200
    events = response.json()
    assert events == client.post(endpoint, json=payload).json()
    assert [item["timestamp_ms"] for item in events] == list(range(0, 4001, 200))
    assert all(item["is_synthetic"] for item in events)
    assert any(not item["measurement_valid"] for item in events)
    assert all(
        item["angle_deg"] is None and item["invalid_reason"]
        for item in events
        if not item["measurement_valid"]
    )
    extension = client.post(
        endpoint, json=payload | {"exercise_id": exercises[1]["id"]}
    )
    assert extension.status_code == 200
    assert extension.json()[0]["angle_deg"] > events[0]["angle_deg"]
    assert client.get("/api/v1/dashboard/counts").json() == before


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("duration_ms", 60001),
        ("duration_ms", 3999),
        ("interval_ms", 99),
        ("interval_ms", 1001),
        ("seed", -1),
        ("exercise_id", "1"),
    ],
)
def test_mock_preview_rejects_invalid_inputs(dashboard_client, field, value):
    client, _ = dashboard_client
    assert (
        client.post(
            "/api/v1/mock/measurements", json={"exercise_id": 1, field: value}
        ).status_code
        == 422
    )


def test_mock_preview_requires_existing_exercise(dashboard_client):
    client, _ = dashboard_client
    assert (
        client.post("/api/v1/mock/measurements", json={"exercise_id": 1}).status_code
        == 404
    )
