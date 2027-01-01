from pathlib import Path

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="PHYSIOLENS_",
        env_file=BACKEND_DIR.parent / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    sqlite_path: Path = Path("data/physiolens.sqlite3")
    # When set, every request except /health must carry it in X-PhysioLens-Key.
    api_key: SecretStr | None = Field(default=None, min_length=32)
    cors_origins: list[str] = ["http://localhost:3000", "http://127.0.0.1:3000"]
