from __future__ import annotations

from collections.abc import AsyncGenerator
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from fastapi import Cookie, Depends, HTTPException, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from wrapped_quiz.application.game_service import GameManager
from wrapped_quiz.application.quiz_service import QuizService
from wrapped_quiz.infrastructure.audio_preview import AudioPreviewResolver
from wrapped_quiz.infrastructure.config import Settings
from wrapped_quiz.infrastructure.db import Database, HostSessionORM
from wrapped_quiz.infrastructure.repositories import (
    SqlQuestionRepository,
    SqlQuizRepository,
    SqlSubmissionRepository,
)
from wrapped_quiz.infrastructure.security import SlidingWindowRateLimiter, TokenCipher
from wrapped_quiz.infrastructure.spotify import SpotifyAPIError, SpotifyClient
from wrapped_quiz.infrastructure.ws_hub import WebSocketHub

SESSION_COOKIE = "wbv_session"


@dataclass
class HostPrincipal:
    session_id: str
    host_id: str
    display_name: str
    auth_mode: str
    spotify_access_token: str | None = None


def get_app_settings(request: Request) -> Settings:
    return request.app.state.settings


def get_cipher(request: Request) -> TokenCipher:
    return request.app.state.cipher


def get_spotify_client(request: Request) -> SpotifyClient:
    return request.app.state.spotify


def get_audio_preview_resolver(request: Request) -> AudioPreviewResolver:
    return request.app.state.audio_preview


def get_auth_rate_limiter(request: Request) -> SlidingWindowRateLimiter:
    return request.app.state.auth_rate_limiter


def get_game_manager(request: Request) -> GameManager:
    return request.app.state.game_manager


def get_ws_hub(request: Request) -> WebSocketHub:
    return request.app.state.ws_hub


async def get_db_session(request: Request) -> AsyncGenerator[AsyncSession, None]:
    db: Database = request.app.state.db
    async with db.session_factory() as session:
        yield session


def get_quiz_service(session: AsyncSession = Depends(get_db_session)) -> QuizService:
    return QuizService(
        quizzes=SqlQuizRepository(session),
        submissions=SqlSubmissionRepository(session),
        questions=SqlQuestionRepository(session),
    )


async def _load_host_principal(
    session_id: str | None,
    db_session: AsyncSession,
    cipher: TokenCipher,
    spotify: SpotifyClient,
) -> HostPrincipal | None:
    if not session_id:
        return None
    row = await db_session.get(HostSessionORM, session_id)
    if row is None:
        return None

    access_token: str | None = None
    if row.auth_mode == "spotify" and row.access_token_enc:
        try:
            access_token = cipher.decrypt(row.access_token_enc)
        except ValueError:
            await db_session.delete(row)
            await db_session.commit()
            return None
        now = datetime.now(UTC)
        expires_at = row.token_expires_at
        if expires_at is not None:
            if expires_at.tzinfo is None:
                expires_at = expires_at.replace(tzinfo=UTC)
            # Refresh proactively 5 minutes before Spotify's 60-minute expiry
            if expires_at <= now + timedelta(minutes=5) and row.refresh_token_enc:
                try:
                    refresh_tok = cipher.decrypt(row.refresh_token_enc)
                except ValueError:
                    await db_session.delete(row)
                    await db_session.commit()
                    return None
                try:
                    refreshed = await spotify.refresh_access_token(refresh_tok)
                    access_token = refreshed["access_token"]
                    row.access_token_enc = cipher.encrypt(access_token)
                    if refreshed.get("refresh_token"):
                        row.refresh_token_enc = cipher.encrypt(refreshed["refresh_token"])
                    row.token_expires_at = now + timedelta(
                        seconds=int(refreshed.get("expires_in", 3600))
                    )
                    await db_session.commit()
                except SpotifyAPIError:
                    return None

    return HostPrincipal(
        session_id=row.id,
        host_id=row.host_id,
        display_name=row.display_name,
        auth_mode=row.auth_mode,
        spotify_access_token=access_token,
    )


async def get_optional_host(
    response: Response,
    wbv_session: str | None = Cookie(default=None, alias=SESSION_COOKIE),
    db_session: AsyncSession = Depends(get_db_session),
    cipher: TokenCipher = Depends(get_cipher),
    spotify: SpotifyClient = Depends(get_spotify_client),
) -> HostPrincipal | None:
    principal = await _load_host_principal(wbv_session, db_session, cipher, spotify)
    if wbv_session and principal is None:
        response.delete_cookie(SESSION_COOKIE, path="/")
    return principal


async def require_host(
    host: HostPrincipal | None = Depends(get_optional_host),
) -> HostPrincipal:
    if host is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Host authentication required.",
        )
    return host


async def resolve_catalog_access_token(
    host: HostPrincipal,
    spotify: SpotifyClient,
) -> str | None:
    if host.spotify_access_token:
        return host.spotify_access_token
    if not spotify.has_client_credentials:
        return None
    try:
        return await spotify.get_app_access_token()
    except SpotifyAPIError:
        return None
