import re
import sqlite3
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from logging import LogRecord
from pathlib import Path
from threading import Barrier

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import update
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.main import HideHomeLinkFromAccessLog, app
from app.models.rehabilitation import ExercisePlan, RehabilitationSession, utc_now
from app.routers import home as home_router
from app.seed_demo import SeedConfig, seed_demo
from app.services.exercise_plans import STOP_FINISH_WINDOW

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
            "timestamp_ms": index,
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
    saved = client.get(f"{API}/sessions/{session['id']}").json()
    assert saved["plan_id"] == plan["id"]
    assert session["safety_limit_deg"] == 140
    assert (saved["side"], saved["measurement_source"]) == ("right", "camera")
    assert set(session) == {
        "id",
        "status",
        "safety_limit_deg",
        "repetitions",
        "assessed_angle_deg",
        "needs_review",
    }
    progress = client.get(home).json()["progress"]
    assert (progress["done"], progress["full"], progress["last_7_days"]) == (1, 1, 1)
    assert progress["best_angle_deg"] == 120

    exercise(client, home, angles=(10, 125))
    assert client.get(home).json()["state"] == "completed"
    assert client.post(f"{home}/sessions").status_code == 409
    assert client.get(f"{home}/sessions/{session['id']}").status_code == 200
    with Session(app.state.engine) as db:
        db.execute(update(ExercisePlan).values(expires_at=utc_now()))
        db.commit()
    assert client.get(home).status_code == 410
    assert client.get(f"{home}/sessions/{session['id']}").status_code == 410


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
    with Session(app.state.engine) as db:
        db.execute(
            update(RehabilitationSession)
            .where(RehabilitationSession.id == empty)
            .values(
                started_at=utc_now() - timedelta(minutes=31),
                updated_at=utc_now() - timedelta(minutes=31),
            )
        )
        db.commit()
    hurt = client.post(f"{home}/sessions").json()["id"]
    assert client.get(f"{API}/sessions/{empty}").json()["status"] == "cancelled"
    event = {"kind": "pain"}
    client.post(f"{home}/sessions/{hurt}/safety-events", json=event)
    assert client.get(home).json()["on_hold"]
    assert client.post(f"{home}/sessions").status_code == 409
    assert client.get(f"{API}/sessions/{hurt}").json()["status"] == "in_progress"
    with Session(app.state.engine) as db:
        db.execute(
            update(RehabilitationSession)
            .where(RehabilitationSession.id == hurt)
            .values(
                started_at=utc_now() - timedelta(minutes=31),
                updated_at=utc_now() - timedelta(minutes=31),
            )
        )
        db.commit()
    # The next request can finalize an idle session and preserve its safety event.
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
        assert (
            client.post(
                f"{url}/measurements/batch", json={"measurements": [camera_sample(0)]}
            ).status_code
            == 404
        )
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
    running = f"{home}/sessions/{session_id}"
    saved = client.post(
        f"{running}/measurements/batch", json={"measurements": [camera_sample(0)]}
    )
    assert saved.status_code == 201
    assert client.post(f"{url}/stop").json()["state"] == "stopped"
    assert client.get(home).status_code == 410
    assert client.post(f"{home}/sessions").status_code == 410
    # The session that was already running can still report and close.
    assert client.get(running).status_code == 200
    assert client.get(f"{running}/measurements").json() == saved.json()
    assert (
        client.post(
            f"{running}/measurements/batch", json={"measurements": [camera_sample(0)]}
        ).status_code
        == 410
    )
    pain = client.post(f"{running}/safety-events", json={"kind": "pain"})
    assert pain.status_code == 200
    assert client.patch(f"{running}/complete").status_code == 200
    assert client.get(running).status_code == 410
    assert client.get(f"{running}/measurements").status_code == 410
    assert client.post(f"{url}/stop").status_code == 409
    assert client.post(f"{url}/link").status_code == 409


@pytest.mark.parametrize(
    "expires_first", [False, True], ids=["stop-grace", "token-expiry"]
)
def test_stopped_recovery_ends_at_earlier_deadline(
    client: TestClient, plan: dict, monkeypatch: pytest.MonkeyPatch, expires_first: bool
) -> None:
    home = f"{API}/home/{plan['token']}"
    started = client.post(f"{home}/sessions")
    assert started.status_code == 201
    running = f"{home}/sessions/{started.json()['id']}"
    stopped = client.post(f"{API}/plans/{plan['id']}/stop").json()
    stopped_at = datetime.fromisoformat(stopped["stopped_at"]).replace(tzinfo=None)
    deadline = stopped_at + STOP_FINISH_WINDOW
    if expires_first:
        deadline = stopped_at + STOP_FINISH_WINDOW / 2
        with Session(app.state.engine) as db:
            db.execute(
                update(ExercisePlan)
                .where(ExercisePlan.id == plan["id"])
                .values(expires_at=deadline)
            )
            db.commit()
    monkeypatch.setattr(
        home_router, "utc_now", lambda: deadline - timedelta(microseconds=1)
    )
    assert client.get(running).status_code == 200
    assert client.get(f"{running}/measurements").status_code == 200

    monkeypatch.setattr(home_router, "utc_now", lambda: deadline)
    assert client.get(running).status_code == 410
    assert client.get(f"{running}/measurements").status_code == 410
    assert (
        client.patch(f"{running}/complete", json={"pain_reported": False}).status_code
        == 410
    )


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


def camera_sample(timestamp_ms: int) -> dict:
    return {
        "timestamp_ms": timestamp_ms,
        "angle_deg": 0,
        "repetitions": 0,
        "measurement_valid": True,
        "is_synthetic": False,
    }


def test_concurrent_home_starts_and_duplicate_batch(
    client: TestClient, plan: dict
) -> None:
    home = f"{API}/home/{plan['token']}"
    barrier = Barrier(2)

    def start():
        barrier.wait(timeout=5)
        return client.post(f"{home}/sessions")

    with ThreadPoolExecutor(max_workers=2) as executor:
        starts = list(executor.map(lambda _: start(), range(2)))
    assert sorted(response.status_code for response in starts) == [201, 409]
    sid = next(
        response.json()["id"] for response in starts if response.status_code == 201
    )
    url = f"{home}/sessions/{sid}"
    upload = {"measurements": [camera_sample(0), camera_sample(1)]}
    first = client.post(f"{url}/measurements/batch", json=upload)
    assert first.status_code == 201
    assert not {"id", "session_id", "created_at"} & first.json()[0].keys()
    assert client.post(f"{url}/measurements/batch", json=upload).json() == first.json()
    assert client.get(f"{url}/measurements").json() == first.json()
    assert client.get(url).headers["cache-control"] == "private, no-store"
    assert client.get(url).headers["referrer-policy"] == "no-referrer"
    assert [
        s["id"]
        for s in client.get(f"{API}/sessions").json()
        if s["plan_id"] == plan["id"]
    ] == [sid]


@pytest.mark.parametrize("change", ["expire", "rotate", "stop"])
def test_home_credential_boundaries(
    client: TestClient, plan: dict, change: str
) -> None:
    home = f"{API}/home/{plan['token']}"
    sid = client.post(f"{home}/sessions").json()["id"]
    url = f"{home}/sessions/{sid}"
    plan_url = f"{API}/plans/{plan['id']}"
    if change == "rotate":
        assert client.post(f"{plan_url}/link").status_code == 200
    elif change == "stop":
        assert client.post(f"{plan_url}/stop").status_code == 200
        with Session(app.state.engine) as db:
            db.execute(
                update(ExercisePlan).values(
                    stopped_at=utc_now() - timedelta(minutes=16)
                )
            )
            db.commit()
    else:
        with Session(app.state.engine) as db:
            db.execute(update(ExercisePlan).values(expires_at=utc_now()))
            db.commit()
    denied = 404 if change == "rotate" else 410
    for method, path, data in (
        ("GET", home, None),
        ("POST", f"{home}/sessions", None),
        ("GET", url, None),
        ("GET", f"{url}/measurements", None),
        ("POST", f"{url}/measurements/batch", {"measurements": [camera_sample(0)]}),
        ("POST", f"{url}/safety-events", {"kind": "pain"}),
        ("PATCH", f"{url}/complete", None),
    ):
        assert client.request(method, path, json=data).status_code == denied


def test_legacy_exercise_is_not_available_for_new_plans(
    client: TestClient, prescription: dict
) -> None:
    exercise = client.post(
        f"{API}/exercises",
        json={
            "exercise_code": "smoke_elbow_flexion_e6508f49",
            "joint": "elbow",
            "movement_type": "flexion",
            "name": "Smoke test",
        },
    )
    assert exercise.status_code == 201
    assert not exercise.json()["available_for_measurement"]
    assert (
        client.post(
            f"{API}/plans", json=prescription | {"exercise_id": exercise.json()["id"]}
        ).status_code
        == 422
    )


def test_access_log_omits_home_credentials() -> None:
    def entry(target: str) -> LogRecord:
        return LogRecord(
            "uvicorn.access",
            20,
            "",
            0,
            "%s %s %s %s %s",
            ("127.0.0.1", "GET", target, "1.1", 200),
            None,
        )

    log_filter = HideHomeLinkFromAccessLog()
    assert not log_filter.filter(entry("/api/v1/home/synthetic-test-token/sessions/1"))
    assert log_filter.filter(entry("/health"))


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


@pytest.mark.parametrize("legacy_version", [0, 1])
def test_legacy_schema_upgrades_with_rows_and_foreign_keys(
    path: Path, legacy_version: int
) -> None:
    with TestClient(app) as client:
        expected = client.get(f"{API}/sessions").json()
        patients = client.get(f"{API}/patients").json()
        measurements = {
            row["id"]: client.get(f"{API}/sessions/{row['id']}/measurements").json()
            for row in expected
        }
    downgrade_to_1(path)
    if legacy_version == 0:
        with sqlite3.connect(path) as connection:
            connection.execute("DROP TABLE doctor_reviews")
            connection.execute("DROP TABLE safety_events")
            for name in (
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
            ):
                connection.execute(
                    f"ALTER TABLE rehabilitation_sessions DROP COLUMN {name}"
                )
            for name in (
                "confidence",
                "trunk_lean_deg",
                "plane_offset_deg",
                "compensation",
            ):
                connection.execute(f"ALTER TABLE measurements DROP COLUMN {name}")
            connection.execute("PRAGMA user_version = 0")
    for _ in range(2):
        with TestClient(app) as client:
            assert client.get(f"{API}/patients").json() == patients
            assert client.get(f"{API}/sessions").json() == expected
            for sid, samples in measurements.items():
                assert (
                    client.get(f"{API}/sessions/{sid}/measurements").json() == samples
                )
    with sqlite3.connect(path) as connection:
        keys = connection.execute("PRAGMA foreign_key_list(rehabilitation_sessions)")
        assert "exercise_plans" in {row[2] for row in keys}
        assert connection.execute("PRAGMA user_version").fetchone() == (2,)
        assert connection.execute("PRAGMA foreign_key_check").fetchall() == []
        assert connection.execute(
            "SELECT 1 FROM sqlite_master WHERE name = 'ix_rehabilitation_sessions_plan_id'"
        ).fetchone()


def test_backup_restore_and_newer_schema_rejection(
    path: Path, tmp_path: Path, monkeypatch
) -> None:
    with TestClient(app) as client:
        expected = client.get(f"{API}/sessions").json()
    restored = tmp_path / "restored.sqlite3"
    with sqlite3.connect(path) as source, sqlite3.connect(restored) as destination:
        source.backup(destination)
    monkeypatch.setenv("PHYSIOLENS_SQLITE_PATH", str(restored))
    with TestClient(app) as client:
        assert client.get(f"{API}/sessions").json() == expected
    with sqlite3.connect(restored) as connection:
        assert connection.execute("PRAGMA quick_check").fetchone() == ("ok",)
        connection.execute("PRAGMA user_version = 3")
    with (
        pytest.raises(RuntimeError, match="newer than this application"),
        TestClient(app),
    ):
        pytest.fail("A newer database version was accepted")
    with sqlite3.connect(restored) as connection:
        assert connection.execute("PRAGMA user_version").fetchone() == (3,)
        assert connection.execute(
            "SELECT count(*) FROM rehabilitation_sessions"
        ).fetchone() == (len(expected),)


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
