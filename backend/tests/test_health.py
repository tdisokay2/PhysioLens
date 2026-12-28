from pathlib import Path

from fastapi.testclient import TestClient
from pytest import MonkeyPatch

from app.main import app


def test_health_and_database_startup(tmp_path: Path, monkeypatch: MonkeyPatch) -> None:
    database_path = tmp_path / "data" / "test.sqlite3"
    monkeypatch.setenv("PHYSIOLENS_SQLITE_PATH", str(database_path))

    with TestClient(app) as client:
        response = client.get("/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok"}
    assert database_path.is_file()
