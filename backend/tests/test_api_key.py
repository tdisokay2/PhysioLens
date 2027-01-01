from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.core.config import Settings
from app.main import app

KEY = "k" * 40


def test_requests_need_the_key_when_it_is_set(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    monkeypatch.setenv("PHYSIOLENS_SQLITE_PATH", str(tmp_path / "key.sqlite3"))
    monkeypatch.setenv("PHYSIOLENS_API_KEY", KEY)
    with TestClient(app) as client:
        assert client.get("/health").status_code == 200
        for path in ("/api/v1/patients", "/docs", "/openapi.json"):
            assert client.get(path).status_code == 401
        wrong = {"X-PhysioLens-Key": "wrong"}
        assert client.get("/api/v1/patients", headers=wrong).status_code == 401
        assert client.post("/api/v1/patients", json={}).status_code == 401
        right = {"X-PhysioLens-Key": KEY}
        assert client.get("/api/v1/patients", headers=right).status_code == 200


def test_short_key_is_refused(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("PHYSIOLENS_API_KEY", "")
    with pytest.raises(ValidationError):
        Settings()
