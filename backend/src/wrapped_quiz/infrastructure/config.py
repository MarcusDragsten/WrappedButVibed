from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


def normalize_database_url(raw: str) -> str:
    if not raw.strip():
        return "sqlite+aiosqlite:///./wrapped_local.db"
    url = raw.strip()
    if url.startswith("postgres://"):
        url = "postgresql+asyncpg://" + url[len("postgres://") :]
    elif url.startswith("postgresql://") and "+asyncpg" not in url:
        url = "postgresql+asyncpg://" + url[len("postgresql://") :]
    # asyncpg uses ssl=require rather than sslmode=require
    if "postgresql+asyncpg://" in url and "sslmode=" in url:
        url = url.replace("sslmode=", "ssl=")
    return url


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    database_url: str = ""
    app_secret: str = "dev-change-me-in-production-32bytes"
    public_base_url: str = "http://127.0.0.1:8000"
    frontend_url: str = "http://127.0.0.1:5173"

    spotify_client_id: str = ""
    spotify_client_secret: str = ""
    spotify_redirect_uri: str = "http://127.0.0.1:8000/api/auth/spotify/callback"
    host_spotify_ids: str = ""

    dev_host_passphrase: str = "wrapped2026"
    static_dir: str = ""

    @property
    def async_database_url(self) -> str:
        return normalize_database_url(self.database_url)

    @property
    def spotify_configured(self) -> bool:
        return bool(self.spotify_client_id.strip())

    @property
    def allowed_spotify_ids(self) -> set[str]:
        return {
            item.strip()
            for item in self.host_spotify_ids.split(",")
            if item.strip()
        }

    @property
    def cookie_secure(self) -> bool:
        return self.public_base_url.startswith("https://")

    @property
    def resolved_static_dir(self) -> Path | None:
        if self.static_dir:
            p = Path(self.static_dir)
            return p if p.exists() else None
        candidate = Path(__file__).resolve().parents[4] / "frontend" / "dist"
        return candidate if candidate.exists() else None


@lru_cache
def get_settings() -> Settings:
    return Settings()
