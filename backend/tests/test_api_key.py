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
        for path in (
            "/api/v1/patients",
            "/api/v1/sessions/1/export.csv",
            "/docs",
            "/openapi.json",
        ):
            response = client.get(path)
            assert response.status_code == 401
            assert response.headers["cache-control"] == "private, no-store"
        wrong = {"X-PhysioLens-Key": "wrong"}
        assert client.get("/api/v1/patients", headers=wrong).status_code == 401
        assert client.post("/api/v1/patients", json={}).status_code == 401
        right = {"X-PhysioLens-Key": KEY}
        response = client.get("/api/v1/patients", headers=right)
        assert response.status_code == 200
        assert response.headers["cache-control"] == "private, no-store"
        preflight = client.options(
            "/api/v1/patients",
            headers={
                "Origin": "http://localhost:3000",
                "Access-Control-Request-Method": "GET",
                "Access-Control-Request-Headers": "X-PhysioLens-Key",
            },
        )
        assert preflight.status_code == 200


def test_short_key_is_refused(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("PHYSIOLENS_API_KEY", "")
    with pytest.raises(ValidationError):
        Settings()
