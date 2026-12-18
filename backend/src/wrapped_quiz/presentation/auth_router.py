from __future__ import annotations

import re
import secrets
import uuid
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi.responses import RedirectResponse
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from wrapped_quiz.application.game_service import GameManager
from wrapped_quiz.infrastructure.config import Settings
from wrapped_quiz.infrastructure.db import (
    HostAccountORM,
    HostSessionORM,
    LiveGameRoomORM,
    OAuthStateORM,
    QuestionORM,
    QuizORM,
    SubmissionORM,
)
from wrapped_quiz.infrastructure.security import (
    SlidingWindowRateLimiter,
    TokenCipher,
    hash_password,
    verify_password,
)
from wrapped_quiz.infrastructure.spotify import (
    SpotifyAPIError,
    SpotifyClient,
    generate_pkce_pair,
)
from wrapped_quiz.presentation.deps import (
    SESSION_COOKIE,
    HostPrincipal,
    get_app_settings,
    get_auth_rate_limiter,
    get_cipher,
    get_db_session,
    get_game_manager,
    get_optional_host,
    get_spotify_client,
    require_host,
)
from wrapped_quiz.presentation.schemas import (
    DevLoginSchema,
    HostLoginSchema,
    HostRegisterSchema,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])

_USERNAME_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{2,39}$")


def _normalize_username(raw: str) -> str:
    clean = raw.strip().lower()
    if "@" in clean:
        raise ValueError("Use a username handle, not an email address.")
    if len(clean) < 3 or len(clean) > 40:
        raise ValueError("Username must be 3 to 40 characters.")
    if not _USERNAME_RE.match(clean):
        raise ValueError(
            "Username must start with a letter or digit and use only "
            "letters, digits, '.', '_', or '-'."
        )
    return clean


def _client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for", "")
    if forwarded:
        # Use the rightmost hop appended by our reverse proxy to avoid spoofed leftmost values.
        parts = [part.strip() for part in forwarded.split(",") if part.strip()]
        if parts:
            return parts[-1]
    return request.client.host if request.client else "unknown"


def _enforce_auth_rate_limit(
    request: Request, limiter: SlidingWindowRateLimiter
) -> None:
    allowed, retry_after = limiter.check(f"auth:{_client_ip(request)}")
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many authentication attempts. Please try again later.",
            headers={"Retry-After": str(retry_after)},
        )


def _set_session_cookie(response: Response, session_id: str, settings: Settings) -> None:
    response.set_cookie(
        key=SESSION_COOKIE,
        value=session_id,
        httponly=True,
        samesite="lax",
        secure=settings.cookie_secure,
        max_age=60 * 60 * 24 * 14,
        path="/",
    )


@router.get("/me")
async def get_auth_me(
    host: HostPrincipal | None = Depends(get_optional_host),
    settings: Settings = Depends(get_app_settings),
    spotify: SpotifyClient = Depends(get_spotify_client),
) -> dict:
    host_connected = bool(host and host.spotify_access_token)
    catalog_available = host_connected or spotify.has_client_credentials
    return {
        "authenticated": host is not None,
        "host": (
            {
                "host_id": host.host_id,
                "display_name": host.display_name,
                "auth_mode": host.auth_mode,
                "spotify_connected": host_connected,
                "spotify_catalog_available": catalog_available,
            }
            if host
            else None
        ),
        "spotify_configured": settings.spotify_configured,
        "spotify_catalog_available": catalog_available,
        "dev_login_enabled": bool(settings.dev_host_passphrase),
        "signup_invite_required": settings.signup_invite_required,
    }


@router.post("/register", status_code=status.HTTP_201_CREATED)
async def register_host_account(
    body: HostRegisterSchema,
    request: Request,
    response: Response,
    db_session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_app_settings),
    spotify: SpotifyClient = Depends(get_spotify_client),
    limiter: SlidingWindowRateLimiter = Depends(get_auth_rate_limiter),
) -> dict:
    _enforce_auth_rate_limit(request, limiter)

    if settings.signup_invite_required:
        expected = settings.host_signup_code.strip()
        provided = body.invite_code.strip()
        if not provided or not secrets.compare_digest(provided, expected):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="A valid host invite code is required to create an account.",
            )

    try:
        username = _normalize_username(body.username)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)
        ) from exc

    existing = await db_session.scalar(
        select(HostAccountORM).where(HostAccountORM.username == username)
    )
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="That username is already registered.",
        )

    now = datetime.now(UTC)
    display_name = body.display_name.strip() or username
    account = HostAccountORM(
        id=str(uuid.uuid4()),
        username=username,
        display_name=display_name,
        password_hash=hash_password(body.password),
        created_at=now,
    )
    session_id = secrets.token_urlsafe(32)
    session_row = HostSessionORM(
        id=session_id,
        host_id=f"account:{account.id}",
        display_name=account.display_name,
        auth_mode="account",
        created_at=now,
    )
    db_session.add(account)
    db_session.add(session_row)
    try:
        await db_session.commit()
    except IntegrityError as exc:
        await db_session.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="That username is already registered.",
        ) from exc

    _set_session_cookie(response, session_id, settings)
    return {
        "host_id": session_row.host_id,
        "username": account.username,
        "display_name": session_row.display_name,
        "auth_mode": session_row.auth_mode,
        "spotify_connected": False,
        "spotify_catalog_available": spotify.has_client_credentials,
    }


@router.post("/login")
async def login_host_account(
    body: HostLoginSchema,
    request: Request,
    response: Response,
    db_session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_app_settings),
    spotify: SpotifyClient = Depends(get_spotify_client),
    limiter: SlidingWindowRateLimiter = Depends(get_auth_rate_limiter),
) -> dict:
    _enforce_auth_rate_limit(request, limiter)

    username = body.username.strip().lower()
    account = await db_session.scalar(
        select(HostAccountORM).where(HostAccountORM.username == username)
    )
    if account is None or not verify_password(body.password, account.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid username or password.",
        )

    session_id = secrets.token_urlsafe(32)
    session_row = HostSessionORM(
        id=session_id,
        host_id=f"account:{account.id}",
        display_name=account.display_name,
        auth_mode="account",
        created_at=datetime.now(UTC),
    )
    db_session.add(session_row)
    await db_session.commit()
    _set_session_cookie(response, session_id, settings)
    return {
        "host_id": session_row.host_id,
        "username": account.username,
        "display_name": session_row.display_name,
        "auth_mode": session_row.auth_mode,
        "spotify_connected": False,
        "spotify_catalog_available": spotify.has_client_credentials,
    }


@router.post("/dev-login")
async def dev_login(
    body: DevLoginSchema,
    response: Response,
    db_session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_app_settings),
    spotify: SpotifyClient = Depends(get_spotify_client),
) -> dict:
    if not settings.dev_host_passphrase:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Local dev login is disabled.",
        )
    if not secrets.compare_digest(body.passphrase, settings.dev_host_passphrase):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid host passphrase.",
        )

    session_id = secrets.token_urlsafe(32)
    row = HostSessionORM(
        id=session_id,
        host_id="dev:local-host",
        display_name=body.display_name.strip() or "Local Host",
        auth_mode="dev",
        created_at=datetime.now(UTC),
    )
    db_session.add(row)
    await db_session.commit()
    _set_session_cookie(response, session_id, settings)
    return {
        "host_id": row.host_id,
        "display_name": row.display_name,
        "auth_mode": row.auth_mode,
        "spotify_connected": False,
        "spotify_catalog_available": spotify.has_client_credentials,
    }


@router.get("/spotify/login")
async def spotify_login(
    db_session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_app_settings),
    cipher: TokenCipher = Depends(get_cipher),
    spotify: SpotifyClient = Depends(get_spotify_client),
) -> RedirectResponse:
    if not settings.spotify_configured:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="SPOTIFY_CLIENT_ID is not configured.",
        )
    verifier, challenge = generate_pkce_pair()
    state = secrets.token_urlsafe(32)
    db_session.add(
        OAuthStateORM(
            state=state,
            code_verifier_enc=cipher.encrypt(verifier),
            created_at=datetime.now(UTC),
        )
    )
    await db_session.commit()
    return RedirectResponse(url=spotify.build_authorize_url(state, challenge))


@router.get("/spotify/callback")
async def spotify_callback(
    code: str | None = None,
    state: str | None = None,
    error: str | None = None,
    db_session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_app_settings),
    cipher: TokenCipher = Depends(get_cipher),
    spotify: SpotifyClient = Depends(get_spotify_client),
) -> RedirectResponse:
    dest_base = (
        settings.frontend_url.rstrip("/")
        if settings.resolved_static_dir is None
        else settings.public_base_url.rstrip("/")
    )
    if error or not code or not state:
        return RedirectResponse(url=f"{dest_base}/host?auth_error={error or 'missing_code'}")

    oauth_row = await db_session.get(OAuthStateORM, state)
    if oauth_row is None:
        return RedirectResponse(url=f"{dest_base}/host?auth_error=invalid_state")

    await db_session.execute(delete(OAuthStateORM).where(OAuthStateORM.state == state))
    await db_session.commit()

    try:
        code_verifier = cipher.decrypt(oauth_row.code_verifier_enc)
    except ValueError:
        return RedirectResponse(url=f"{dest_base}/host?auth_error=invalid_state")

    try:
        tokens = await spotify.exchange_code(code, code_verifier)
        access_token = tokens["access_token"]
        refresh_token = tokens.get("refresh_token")
        expires_in = int(tokens.get("expires_in", 3600))
        profile = await spotify.get_current_user(access_token)
    except SpotifyAPIError:
        return RedirectResponse(url=f"{dest_base}/host?auth_error=token_exchange_failed")

    spotify_id = str(profile.get("id", ""))

    session_id = secrets.token_urlsafe(32)
    host_row = HostSessionORM(
        id=session_id,
        host_id=f"spotify:{spotify_id}",
        display_name=profile.get("display_name") or spotify_id or "Spotify Host",
        auth_mode="spotify",
        access_token_enc=cipher.encrypt(access_token),
        refresh_token_enc=cipher.encrypt(refresh_token) if refresh_token else None,
        token_expires_at=datetime.now(UTC) + timedelta(seconds=expires_in),
        created_at=datetime.now(UTC),
    )
    db_session.add(host_row)
    await db_session.commit()

    redirect = RedirectResponse(url=f"{dest_base}/host")
    _set_session_cookie(redirect, session_id, settings)
    return redirect


@router.get("/spotify/token")
async def get_spotify_sdk_token(host: HostPrincipal = Depends(require_host)) -> dict:
    if not host.spotify_access_token:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Spotify is not connected for this host session.",
        )
    return {"access_token": host.spotify_access_token}


@router.post("/logout")
async def logout(
    response: Response,
    host: HostPrincipal | None = Depends(get_optional_host),
    db_session: AsyncSession = Depends(get_db_session),
) -> dict:
    if host is not None:
        await db_session.execute(
            delete(HostSessionORM).where(HostSessionORM.id == host.session_id)
        )
        await db_session.commit()
    response.delete_cookie(SESSION_COOKIE, path="/")
    return {"ok": True}


@router.delete("/account")
async def delete_host_account(
    response: Response,
    host: HostPrincipal = Depends(require_host),
    db_session: AsyncSession = Depends(get_db_session),
    games: GameManager = Depends(get_game_manager),
) -> dict:
    if host.auth_mode != "account" or not host.host_id.startswith("account:"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only host accounts can be deleted here.",
        )

    account_id = host.host_id.removeprefix("account:")
    quiz_ids = list(
        await db_session.scalars(select(QuizORM.id).where(QuizORM.host_id == host.host_id))
    )
    if quiz_ids:
        # Delete children explicitly so SQLite (PRAGMA foreign_keys off by default) cleans up too.
        await db_session.execute(
            delete(LiveGameRoomORM).where(LiveGameRoomORM.quiz_id.in_(quiz_ids))
        )
        await db_session.execute(
            delete(SubmissionORM).where(SubmissionORM.quiz_id.in_(quiz_ids))
        )
        await db_session.execute(
            delete(QuestionORM).where(QuestionORM.quiz_id.in_(quiz_ids))
        )
        await db_session.execute(delete(QuizORM).where(QuizORM.id.in_(quiz_ids)))

    await db_session.execute(
        delete(LiveGameRoomORM).where(LiveGameRoomORM.host_id == host.host_id)
    )
    await db_session.execute(
        delete(HostSessionORM).where(HostSessionORM.host_id == host.host_id)
    )
    await db_session.execute(
        delete(HostAccountORM).where(HostAccountORM.id == account_id)
    )
    await db_session.commit()
    await games.delete_rooms_for_host(host.host_id)
    response.delete_cookie(SESSION_COOKIE, path="/")
    return {"ok": True}
