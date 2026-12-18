from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from pydantic_settings import BaseSettings, SettingsConfigDict

_SSLMODE_REQUIRE_VALUES = {"require", "verify-full", "verify-ca"}


def normalize_database_url(raw: str) -> str:
    url = raw.strip()
    if not url:
        return "sqlite+aiosqlite:///./wrapped_local.db"

    parts = urlsplit(url)
    if parts.scheme.lower() not in {"postgres", "postgresql", "postgresql+asyncpg"}:
        return url

    params = parse_qsl(parts.query, keep_blank_values=True)
    has_ssl = any(k.lower() == "ssl" for k, _ in params)
    cleaned: list[tuple[str, str]] = []
    for key, value in params:
        lower = key.lower()
        if lower == "channel_binding":
            # asyncpg rejects libpq's channel_binding query param with TypeError
            continue
        if lower == "sslmode":
            if has_ssl:
                continue
            ssl_val = "require" if value.lower() in _SSLMODE_REQUIRE_VALUES else value
            cleaned.append(("ssl", ssl_val))
            has_ssl = True
            continue
        cleaned.append((key, value))

    return urlunsplit(parts._replace(scheme="postgresql+asyncpg", query=urlencode(cleaned)))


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
    host_signup_code: str = ""

    dev_host_passphrase: str = "wrapped2026"
    static_dir: str = ""

    @property
    def async_database_url(self) -> str:
        return normalize_database_url(self.database_url)

    @property
    def spotify_configured(self) -> bool:
        return bool(self.spotify_client_id.strip())

    @property
    def signup_invite_required(self) -> bool:
        return bool(self.host_signup_code.strip())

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
