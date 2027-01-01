"""Rules and sample cases from the E08 survey package. All values are synthetic."""

from collections.abc import Callable

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.exc import IntegrityError

from app.core.config import Settings
from app.main import app
from app.seed_demo import SeedConfig, seed_demo
from app.services.clinical_rules import classify, near_threshold
from tests.test_exercise_plans import downgrade_to_1

API = "/api/v1"
Measure = Callable[..., dict]


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("PHYSIOLENS_SQLITE_PATH", str(tmp_path / "clinical.sqlite3"))
    with TestClient(app) as test_client:
        yield test_client


def start(client: TestClient, exercise: str, **options) -> str:
    joint, movement = exercise.split("_")
    patients = client.get(f"{API}/patients").json()
    if not patients:
        profile = {
            "patient_code": "T-1",
            "display_name": "Demo",
            "affected_side": "right",
        }
        patients = [client.post(f"{API}/patients", json=profile).json()]
    exercises = {e["exercise_code"]: e for e in client.get(f"{API}/exercises").json()}
    if exercise not in exercises:
        body = {
            "exercise_code": exercise,
            "name": exercise,
            "joint": joint,
            "movement_type": movement,
        }
        response = client.post(f"{API}/exercises", json=body)
        assert response.status_code == 201, response.text
        exercises[exercise] = response.json()
    response = client.post(
        f"{API}/sessions",
        json={
            "patient_id": patients[0]["id"],
            "exercise_id": exercises[exercise]["id"],
            "side": "right",
            "measurement_source": "camera",
            "started_at": "2026-01-01T00:00:00Z",
            **options,
        },
    )
    assert response.status_code == 201, response.text
    return f"{API}/sessions/{response.json()['id']}"


def sample(angle: float | None, **fields) -> dict:
    return {
        "timestamp_ms": 0,
        "angle_deg": angle,
        "repetitions": 0,
        "measurement_valid": angle is not None,
        "invalid_reason": None if angle is not None else "low_confidence",
        "is_synthetic": False,
        **fields,
    }


@pytest.fixture
def measure(client: TestClient) -> Measure:
    def run(exercise: str, *samples: dict, complete: dict | None = None, **options):
        url = start(client, exercise, **options)
        for item in samples:
            response = client.post(f"{url}/measurements", json=item)
            assert response.status_code == 201, response.text
        response = client.patch(f"{url}/complete", json=complete or {})
        assert response.status_code == 200, response.text
        return response.json()

    return run


@pytest.mark.parametrize(
    ("joint", "movement", "angle", "expected"),
    [
        ("elbow", "flexion", 135, "normal"),
        ("elbow", "flexion", 134.9, "suspected"),
        ("elbow", "flexion", 113, "suspected"),
        ("elbow", "flexion", 112.9, "limited"),
        ("elbow", "extension", 0, "normal"),
        ("elbow", "extension", 1, "suspected"),
        ("elbow", "extension", 10, "suspected"),
        ("elbow", "extension", 10.1, "limited"),
        ("shoulder", "flexion", 162, "normal"),
        ("shoulder", "flexion", 161.5, "suspected"),
        ("shoulder", "abduction", 134.9, "limited"),
        ("knee", "flexion", 135, None),
    ],
)
def test_reference_bands(joint, movement, angle, expected) -> None:
    assert classify(joint, movement, angle) == expected


def test_buffer_includes_five_degrees_on_both_sides() -> None:
    near = [a for a in range(125, 175) if near_threshold("shoulder", "flexion", a)]
    assert near == [*range(130, 141), *range(157, 168)]


def test_case_01_normal_shoulder_is_not_queued(measure: Measure) -> None:
    result = measure(
        "shoulder_flexion",
        sample(
            168.5,
            trunk_lean_deg=3.2,
            plane_offset_deg=5.0,
            confidence=0.94,
            compensation="none",
        ),
        complete={"pain_reported": False},
    )
    assert result["classification"] == "normal"
    assert result["review_reasons"] == [] and result["needs_review"] is False
    assert result["compensation_detected"] == ["none"]
    assert result["reviews"] == []


def test_case_02_buffer_goes_to_the_doctor(measure: Measure) -> None:
    result = measure(
        "shoulder_flexion",
        sample(
            160.2,
            confidence=0.91,
            compensation="none",
            trunk_lean_deg=4,
            plane_offset_deg=6,
        ),
        side="left",
    )
    assert result["side"] == "left"
    assert result["classification"] == "suspected"
    assert result["review_reasons"] == ["near_threshold"]
    assert result["needs_review"] is True
    # Nobody answered the pain question, so it stays unknown.
    assert result["pain_reported"] is None


def test_case_03_compensated_angle_never_becomes_the_result(measure: Measure) -> None:
    lean = {"trunk_lean_deg": 16.5, "confidence": 0.89, "compensation": "trunk_lean"}
    result = measure(
        "shoulder_abduction",
        sample(120, confidence=0.89, compensation="none", trunk_lean_deg=3),
        sample(152, timestamp_ms=500, **lean),
        sample(30, timestamp_ms=900, repetitions=1, compensation="none"),
    )
    assert result["assessed_angle_deg"] == 120 and result["rom_deg"] == 90
    assert result["classification"] == "limited"
    assert result["compensation_detected"] == ["trunk_lean"]
    assert result["compensated_repetitions"] == 1
    assert result["review_reasons"] == ["compensation"]

    only = measure("shoulder_abduction", sample(152, **lean))
    assert only["assessed_angle_deg"] is None and only["classification"] is None
    assert only["review_reasons"] == ["compensation", "no_valid_angle"]

    clean = measure(
        "shoulder_abduction",
        sample(152, **lean),
        sample(135.5, timestamp_ms=500, confidence=0.89, compensation="none"),
    )
    assert clean["assessed_angle_deg"] == 135.5
    assert clean["needs_review"] is True


@pytest.mark.parametrize(
    "quality",
    [
        {"confidence": 0.42},
        {"plane_offset_deg": 28.0},
        {"trunk_lean_deg": 16.5},
        {"trunk_lean_deg": 16.5, "compensation": "none"},
    ],
)
def test_case_04_poor_conditions_are_refused(client: TestClient, quality: dict) -> None:
    url = f"{start(client, 'shoulder_flexion')}/measurements"
    assert client.post(url, json=sample(105, **quality)).status_code == 422
    assert client.post(url, json=sample(None, **quality)).status_code == 201


def test_case_04_unsupported_knee_and_combined_quality_failure(
    client: TestClient,
) -> None:
    knee = {
        "exercise_code": "knee_flexion",
        "name": "Synthetic knee flexion",
        "joint": "knee",
        "movement_type": "flexion",
    }
    assert client.post(f"{API}/exercises", json=knee).status_code == 422
    url = start(client, "shoulder_flexion", side="left")
    poor = {"confidence": 0.42, "plane_offset_deg": 28}
    assert (
        client.post(f"{url}/measurements", json=sample(105, **poor)).status_code == 422
    )
    rejected = client.post(f"{url}/measurements", json=sample(None, **poor))
    assert rejected.status_code == 201 and rejected.json()["angle_deg"] is None
    result = client.patch(f"{url}/complete").json()
    assert result["assessed_angle_deg"] is None and result["needs_review"] is True


def test_case_05_extension_deficit(measure: Measure) -> None:
    result = measure(
        "elbow_extension",
        sample(90, confidence=0.92),
        sample(14, timestamp_ms=500, confidence=0.92),
    )
    assert result["assessed_angle_deg"] == 14
    assert result["classification"] == "limited"
    # 14° lies within 5° of the 10° limit, so a doctor confirms it.
    assert result["review_reasons"] == ["near_threshold"]
    # Elbow sessions do not check the trunk. Unknown is not "none".
    assert result["compensation_detected"] is None


def test_case_06_pain_and_limit_stop_reach_the_doctor(client: TestClient) -> None:
    url = start(client, "shoulder_flexion", safety_limit_deg=140)
    client.post(f"{url}/measurements", json=sample(146, confidence=0.9))
    event = {"kind": "pain", "angle_deg": 146, "timestamp_ms": 0}
    first = client.post(f"{url}/safety-events", json=event)
    assert first.status_code == 200
    assert first.json()["status"] == "in_progress"
    assert first.json()["needs_review"] is True
    assert first.json()["review_reasons"] == ["limit_exceeded", "pain"]
    # A retry after a lost reply does not duplicate the alert.
    assert client.post(f"{url}/safety-events", json=event).json() == first.json()
    result = client.patch(f"{url}/complete", json={"pain_reported": False}).json()
    assert result["pain_reported"] is True
    # Both reasons survive completion, in its canonical review order.
    assert [e["kind"] for e in result["safety_events"]] == ["pain", "limit_exceeded"]
    assert result["review_reasons"] == ["pain", "limit_exceeded"]
    assert client.post(f"{url}/safety-events", json=event).status_code == 409


def test_case_06_alert_survives_without_a_saved_measurement(client: TestClient) -> None:
    url = start(client, "shoulder_flexion", safety_limit_deg=140)
    alert = client.post(
        f"{url}/safety-events",
        json={"kind": "pain", "angle_deg": 146, "timestamp_ms": 10},
    ).json()
    assert alert["needs_review"] is True
    assert [
        (event["kind"], event["timestamp_ms"]) for event in alert["safety_events"]
    ] == [
        ("pain", 10),
        ("limit_exceeded", 10),
    ]
    assert client.get(f"{url}/measurements").json() == []
    result = client.patch(f"{url}/complete").json()
    assert result["review_reasons"] == ["pain", "limit_exceeded", "no_valid_angle"]
    assert result["assessed_angle_deg"] is None


def test_pain_reported_at_completion_still_creates_an_alert(measure: Measure) -> None:
    result = measure(
        "elbow_flexion", sample(150, confidence=0.9), complete={"pain_reported": True}
    )
    assert result["needs_review"] is True
    (event,) = result["safety_events"]
    assert (event["kind"], event["angle_deg"], event["timestamp_ms"]) == (
        "pain",
        None,
        None,
    )


def test_low_average_confidence_is_queued(measure: Measure) -> None:
    result = measure("elbow_flexion", sample(150, confidence=0.6))
    assert result["review_reasons"] == ["low_confidence"]


def test_doctor_review_keeps_the_draft_and_cannot_be_rewritten(
    client: TestClient, measure: Measure
) -> None:
    draft = measure("elbow_flexion", sample(133, confidence=0.9))
    url = f"{API}/sessions/{draft['id']}/reviews"
    for invalid in (
        {"decision": "override_angle", "override_angle_deg": 140},
        {"decision": "override_angle", "override_reason": "x"},
        {"decision": "override_class", "override_reason": "x"},
        {"decision": "accept", "override_class": "normal"},
    ):
        assert client.post(url, json=invalid).status_code == 422

    body = {
        "decision": "override_angle",
        "override_angle_deg": 138,
        "override_reason": "Đo lại bằng thước",
    }
    response = client.post(url, json=body)
    assert response.status_code == 201
    result = response.json()
    assert result["needs_review"] is False
    assert (result["assessed_angle_deg"], result["classification"]) == (
        133,
        "suspected",
    )
    review = result["reviews"][0]
    assert (review["original_angle_deg"], review["original_classification"]) == (
        133,
        "suspected",
    )
    assert (review["final_angle_deg"], review["final_classification"]) == (
        138,
        "normal",
    )
    export = client.get(f"{API}/sessions/{draft['id']}/export.csv")
    assert export.status_code == 200
    assert ",reviewed," in export.text
    assert len(client.post(url, json={"decision": "accept"}).json()["reviews"]) == 2

    for statement in (
        "DELETE FROM doctor_reviews",
        "UPDATE doctor_reviews SET final_angle_deg = 1",
    ):
        with (
            pytest.raises(IntegrityError, match="append-only"),
            app.state.engine.begin() as connection,
        ):
            connection.execute(text(statement))


def test_open_session_cannot_be_reviewed(client: TestClient) -> None:
    url = start(client, "elbow_flexion")
    response = client.post(f"{url}/reviews", json={"decision": "accept"})
    assert response.status_code == 409


def test_an_older_database_is_upgraded_without_losing_rows(
    tmp_path, monkeypatch
) -> None:
    path = tmp_path / "old.sqlite3"
    monkeypatch.setenv("PHYSIOLENS_SQLITE_PATH", str(path))
    seed_demo(SeedConfig(patients=3, sessions=6), Settings(sqlite_path=path))
    with TestClient(app) as client:
        expected = client.get(f"{API}/sessions").json()

    # Return the file to the layout that was released before these rules.
    downgrade_to_1(path)
    added = {
        "measurements": [
            "confidence",
            "trunk_lean_deg",
            "plane_offset_deg",
            "compensation",
        ],
        "rehabilitation_sessions": [
            "measure_type",
            "safety_limit_deg",
            "pain_reported",
            "confidence_score",
            "compensation_detected",
            "compensated_repetitions",
            "assessed_angle_deg",
            "classification",
            "review_reasons",
            "rule_version",
        ],
    }
    engine = create_engine(f"sqlite:///{path}")
    with engine.begin() as connection:
        connection.execute(text("DROP TABLE doctor_reviews"))
        connection.execute(text("DROP TABLE safety_events"))
        for table, columns in added.items():
            for column in columns:
                connection.execute(text(f"ALTER TABLE {table} DROP COLUMN {column}"))
        connection.execute(text("PRAGMA user_version = 0"))
    engine.dispose()

    for _ in range(2):
        with TestClient(app) as client:
            upgraded = client.get(f"{API}/sessions").json()
            for new, old in zip(upgraded, expected, strict=True):
                assert new == old
    assert all(item["classification"] for item in upgraded)
