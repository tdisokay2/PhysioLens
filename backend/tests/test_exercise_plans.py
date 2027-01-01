import re
import sqlite3
from datetime import timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import update
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.main import app
from app.models.rehabilitation import ExercisePlan, utc_now
from app.seed_demo import SeedConfig, seed_demo

API = "/api/v1"


@pytest.fixture
def path(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    path = tmp_path / "plans.sqlite3"
    monkeypatch.setenv("PHYSIOLENS_SQLITE_PATH", str(path))
    seed_demo(SeedConfig(patients=3, sessions=6), Settings(sqlite_path=path))
    return path


@pytest.fixture
def client(path: Path):
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture
def prescription(client: TestClient) -> dict:
    exercises = client.get(f"{API}/exercises").json()
    shoulder = next(e for e in exercises if e["exercise_code"] == "shoulder_flexion")
    return {
        "patient_id": client.get(f"{API}/patients").json()[0]["id"],
        "exercise_id": shoulder["id"],
        "side": "right",
        "target_angle_deg": 130,
        "safety_limit_deg": 140,
        "repetitions": 2,
        "sessions_per_week": 5,
        "total_sessions": 2,
    }


@pytest.fixture
def plan(client: TestClient, prescription: dict) -> dict:
    response = client.post(f"{API}/plans", json=prescription)
    assert response.status_code == 201, response.text
    return response.json()


def exercise(client: TestClient, home: str, angles=(10, 120), **complete) -> dict:
    started = client.post(f"{home}/sessions")
    assert started.status_code == 201, started.text
    url = f"{home}/sessions/{started.json()['id']}"
    samples = [
        {
            "timestamp_ms": 0,
            "angle_deg": angle,
            "repetitions": index * 2,
            "measurement_valid": True,
            "is_synthetic": False,
            "confidence": 0.9,
            "compensation": "none",
        }
        for index, angle in enumerate(angles)
    ]
    saved = client.post(f"{url}/measurements/batch", json={"measurements": samples})
    assert saved.status_code == 201, saved.text
    done = client.patch(f"{url}/complete", json={"pain_reported": False, **complete})
    assert done.status_code == 200, done.text
    return done.json()


def test_home_session_takes_every_setting_from_the_plan(
    client: TestClient, plan: dict
) -> None:
    home = f"{API}/home/{plan['token']}"
    shown = client.get(home).json()
    assert shown["state"] == "active"
    assert shown["safety_limit_deg"] == 140
    assert not {"patient_id", "token", "id"} & shown.keys()

    session = exercise(client, home)
    assert session["plan_id"] == plan["id"]
    assert session["safety_limit_deg"] == 140
    assert (session["side"], session["measurement_source"]) == ("right", "camera")
    progress = client.get(home).json()["progress"]
    assert (progress["done"], progress["full"], progress["last_7_days"]) == (1, 1, 1)
    assert progress["best_angle_deg"] == 120

    exercise(client, home, angles=(10, 125))
    assert client.get(home).json()["state"] == "completed"
    assert client.post(f"{home}/sessions").status_code == 409


@pytest.mark.parametrize(
    "angles, complete", [((10, 146), {}), ((10, 120), {"pain_reported": True})]
)
def test_an_alert_holds_the_plan_until_a_doctor_reviews_it(
    client: TestClient, plan: dict, angles: tuple, complete: dict
) -> None:
    home = f"{API}/home/{plan['token']}"
    session = exercise(client, home, angles=angles, **complete)
    assert session["needs_review"]
    assert client.get(home).json()["on_hold"]
    assert client.post(f"{home}/sessions").status_code == 409

    review = {"decision": "accept"}
    client.post(f"{API}/sessions/{session['id']}/reviews", json=review)
    assert not client.get(home).json()["on_hold"]
    assert client.post(f"{home}/sessions").status_code == 201


def test_a_closed_browser_cannot_hide_an_alert(client: TestClient, plan: dict) -> None:
    home = f"{API}/home/{plan['token']}"
    empty = client.post(f"{home}/sessions").json()["id"]
    hurt = client.post(f"{home}/sessions").json()["id"]
    assert client.get(f"{API}/sessions/{empty}").json()["status"] == "cancelled"
    event = {"kind": "pain"}
    client.post(f"{home}/sessions/{hurt}/safety-events", json=event)
    assert client.get(home).json()["on_hold"]
    # The browser closed before completing. The next attempt closes the session.
    assert client.post(f"{home}/sessions").status_code == 409
    closed = client.get(f"{API}/sessions/{hurt}").json()
    assert closed["status"] == "completed"
    assert "pain" in closed["review_reasons"]


def test_a_link_reaches_only_its_own_sessions(
    client: TestClient, plan: dict, prescription: dict
) -> None:
    other = client.post(f"{API}/plans", json={**prescription, "side": "left"}).json()
    home = f"{API}/home/{plan['token']}"
    foreign = [
        client.post(f"{API}/home/{other['token']}/sessions").json()["id"],
        client.get(f"{API}/sessions").json()[0]["id"],
        9999,
    ]
    for session_id in foreign:
        url = f"{home}/sessions/{session_id}"
        assert client.get(url).status_code == 404
        assert client.get(f"{url}/measurements").status_code == 404
        assert client.patch(f"{url}/complete").status_code == 404
        pain = client.post(f"{url}/safety-events", json={"kind": "pain"})
        assert pain.status_code == 404
    assert client.get(f"{API}/home/{'x' * 32}").status_code == 404


def test_stopping_or_replacing_a_link(client: TestClient, plan: dict) -> None:
    home = f"{API}/home/{plan['token']}"
    url = f"{API}/plans/{plan['id']}"
    replaced = client.post(f"{url}/link").json()
    assert replaced["token"] != plan["token"]
    assert client.get(home).status_code == 404

    home = f"{API}/home/{replaced['token']}"
    session_id = client.post(f"{home}/sessions").json()["id"]
    assert client.post(f"{url}/stop").json()["state"] == "stopped"
    assert client.get(home).status_code == 410
    assert client.post(f"{home}/sessions").status_code == 410
    # The session that was already running can still report and close.
    running = f"{home}/sessions/{session_id}"
    pain = client.post(f"{running}/safety-events", json={"kind": "pain"})
    assert pain.status_code == 200
    assert client.patch(f"{running}/complete").status_code == 200
    assert client.post(f"{url}/stop").status_code == 409
    assert client.post(f"{url}/link").status_code == 409


def test_expiry_and_expected_sessions(client: TestClient, plan: dict) -> None:
    def shift(**values) -> None:
        with Session(app.state.engine) as db:
            db.execute(update(ExercisePlan).values(**values))
            db.commit()

    plans = f"{API}/patients/{plan['patient_id']}/plans"
    assert client.get(plans).json()[0]["progress"]["expected"] == 0
    shift(created_at=utc_now() - timedelta(days=2))
    assert client.get(plans).json()[0]["progress"]["expected"] == 1
    shift(created_at=utc_now() - timedelta(days=60))
    assert client.get(plans).json()[0]["progress"]["expected"] == 2
    shift(expires_at=utc_now())
    assert client.get(plans).json()[0]["state"] == "expired"
    assert client.get(f"{API}/home/{plan['token']}").status_code == 410


@pytest.mark.parametrize(
    "change, status",
    [
        ({}, 409),
        ({"side": "left", "safety_limit_deg": None}, 422),
        ({"side": "left", "target_angle_deg": 141}, 422),
        ({"side": "left", "repetitions": 0}, 422),
        ({"side": "left", "patient_id": 9999}, 404),
        ({"side": "left", "exercise_id": 9999}, 404),
        ({"side": "left"}, 201),
    ],
)
def test_prescription_rules(
    client: TestClient, plan: dict, prescription: dict, change: dict, status: int
) -> None:
    response = client.post(f"{API}/plans", json={**prescription, **change})
    assert response.status_code == status


def test_schema_1_gains_the_plan_column(path: Path) -> None:
    with TestClient(app) as client:
        expected = client.get(f"{API}/sessions").json()
    downgrade_to_1(path)
    for _ in range(2):
        with TestClient(app) as client:
            assert client.get(f"{API}/sessions").json() == expected
    with sqlite3.connect(path) as connection:
        keys = connection.execute("PRAGMA foreign_key_list(rehabilitation_sessions)")
        assert "exercise_plans" in {row[2] for row in keys}
        assert connection.execute("PRAGMA user_version").fetchone() == (2,)
        assert connection.execute(
            "SELECT 1 FROM sqlite_master WHERE name = 'ix_rehabilitation_sessions_plan_id'"
        ).fetchone()


def downgrade_to_1(path: Path) -> None:
    """SQLite cannot drop a foreign key column, so rebuild the table without it."""
    connection = sqlite3.connect(path)
    name = "rehabilitation_sessions"
    master = "SELECT sql FROM sqlite_master WHERE name = ?"
    sql = connection.execute(master, (name,)).fetchone()[0]
    old = re.sub(
        r"\s*plan_id INTEGER,|,\s*FOREIGN KEY\(plan_id\)[^,)]*\([^)]*\)", "", sql
    )
    assert "plan_id" not in old
    columns = [row[1] for row in connection.execute(f"PRAGMA table_info({name})")]
    kept = ", ".join(column for column in columns if column != "plan_id")
    rows = connection.execute(f"SELECT {kept} FROM {name}").fetchall()
    connection.execute(f"DROP TABLE {name}")
    connection.execute(old)
    marks = ", ".join("?" * (len(columns) - 1))
    connection.executemany(f"INSERT INTO {name} ({kept}) VALUES ({marks})", rows)
    connection.execute("DROP TABLE exercise_plans")
    connection.execute("PRAGMA user_version = 1")
    connection.commit()
    connection.close()
