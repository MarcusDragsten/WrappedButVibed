from __future__ import annotations

import pytest

from wrapped_quiz.infrastructure.config import normalize_database_url


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("", "sqlite+aiosqlite:///./wrapped_local.db"),
        ("   ", "sqlite+aiosqlite:///./wrapped_local.db"),
        ("sqlite+aiosqlite:///./custom.db", "sqlite+aiosqlite:///./custom.db"),
        (
            "postgresql://user:pass@ep-cool-123-pooler.aws.neon.tech/neondb"
            "?sslmode=require&channel_binding=require",
            "postgresql+asyncpg://user:pass@ep-cool-123-pooler.aws.neon.tech/neondb?ssl=require",
        ),
        (
            "postgres://user:p%40ss@ep-cool-123-pooler.aws.neon.tech:5432/neondb"
            "?sslmode=verify-full&channel_binding=require&application_name=wrapped",
            "postgresql+asyncpg://user:p%40ss@ep-cool-123-pooler.aws.neon.tech:5432/neondb"
            "?ssl=require&application_name=wrapped",
        ),
        (
            "postgresql://user:pass@host/db?sslmode=verify-ca",
            "postgresql+asyncpg://user:pass@host/db?ssl=require",
        ),
        (
            "postgresql+asyncpg://user:pass@host/db?sslmode=require&channel_binding=require",
            "postgresql+asyncpg://user:pass@host/db?ssl=require",
        ),
        (
            "postgres://user:pass@host/db",
            "postgresql+asyncpg://user:pass@host/db",
        ),
    ],
)
def test_normalize_database_url(raw: str, expected: str) -> None:
    assert normalize_database_url(raw) == expected
