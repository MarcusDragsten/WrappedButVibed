from __future__ import annotations

import secrets
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Response, status
from fastapi.responses import RedirectResponse
from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession

from wrapped_quiz.infrastructure.config import Settings
from wrapped_quiz.infrastructure.db import HostSessionORM, OAuthStateORM
from wrapped_quiz.infrastructure.security import TokenCipher
from wrapped_quiz.infrastructure.spotify import (
    SpotifyAPIError,
    SpotifyClient,
    generate_pkce_pair,
)
from wrapped_quiz.presentation.deps import (
    SESSION_COOKIE,
    HostPrincipal,
    get_app_settings,
    get_cipher,
    get_db_session,
    get_optional_host,
    get_spotify_client,
    require_host,
)
from wrapped_quiz.presentation.schemas import DevLoginSchema

router = APIRouter(prefix="/api/auth", tags=["auth"])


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
) -> dict:
    return {
        "authenticated": host is not None,
        "host": (
            {
                "host_id": host.host_id,
                "display_name": host.display_name,
                "auth_mode": host.auth_mode,
                "spotify_connected": bool(host.spotify_access_token),
            }
            if host
            else None
        ),
        "spotify_configured": settings.spotify_configured,
        "dev_login_enabled": bool(settings.dev_host_passphrase),
    }


@router.post("/dev-login")
async def dev_login(
    body: DevLoginSchema,
    response: Response,
    db_session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_app_settings),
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
    if settings.allowed_spotify_ids and spotify_id not in settings.allowed_spotify_ids:
        return RedirectResponse(url=f"{dest_base}/host?auth_error=host_not_allowed")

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
