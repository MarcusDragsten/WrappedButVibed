from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from wrapped_quiz.application.game_service import GameManager
from wrapped_quiz.infrastructure.audio_preview import AudioPreviewResolver
from wrapped_quiz.infrastructure.config import Settings, get_settings
from wrapped_quiz.infrastructure.db import Database
from wrapped_quiz.infrastructure.repositories import SqlLiveGameRoomRepository
from wrapped_quiz.infrastructure.security import SlidingWindowRateLimiter, TokenCipher
from wrapped_quiz.infrastructure.spotify import SpotifyClient
from wrapped_quiz.infrastructure.ws_hub import WebSocketHub
from wrapped_quiz.presentation import (
    auth_router,
    game_router,
    quiz_router,
    spotify_router,
    team_wrapped_router,
)


def create_app(
    settings: Settings | None = None,
    spotify_client: SpotifyClient | None = None,
    audio_preview_resolver: AudioPreviewResolver | None = None,
) -> FastAPI:
    cfg = settings or get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        await app.state.db.create_tables()
        await app.state.game_manager.warm_load()
        try:
            yield
        finally:
            await app.state.audio_preview.aclose()
            await app.state.spotify.aclose()
            await app.state.db.dispose()

    app = FastAPI(title="WrappedButVibed API", version="0.1.0", lifespan=lifespan)

    app.state.settings = cfg
    app.state.db = Database(cfg.async_database_url)
    app.state.cipher = TokenCipher(cfg.app_secret)
    app.state.spotify = spotify_client or SpotifyClient(
        client_id=cfg.spotify_client_id,
        redirect_uri=cfg.spotify_redirect_uri,
        client_secret=cfg.spotify_client_secret,
    )
    app.state.audio_preview = audio_preview_resolver or AudioPreviewResolver()
    app.state.auth_rate_limiter = SlidingWindowRateLimiter(max_requests=10, window_seconds=900)
    app.state.game_manager = GameManager(
        repository=SqlLiveGameRoomRepository(app.state.db.session_factory)
    )
    app.state.ws_hub = WebSocketHub()

    allowed_origins = {
        cfg.frontend_url.rstrip("/"),
        "http://127.0.0.1:5173",
        "http://localhost:5173",
    }
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(allowed_origins),
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.get("/api/health")
    async def health() -> dict:
        return {"status": "ok", "spotify_configured": cfg.spotify_configured}

    app.include_router(auth_router.router)
    app.include_router(quiz_router.router)
    app.include_router(team_wrapped_router.router)
    app.include_router(spotify_router.router)
    app.include_router(game_router.router)

    static_dir = cfg.resolved_static_dir
    if static_dir is not None and (static_dir / "index.html").exists():
        assets_dir = static_dir / "assets"
        if assets_dir.exists():
            app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

        index_file = static_dir / "index.html"

        @app.get("/{full_path:path}", include_in_schema=False)
        async def spa_fallback(full_path: str) -> FileResponse:
            candidate = (static_dir / full_path).resolve()
            if (
                full_path
                and candidate.is_relative_to(static_dir.resolve())
                and candidate.is_file()
            ):
                return FileResponse(candidate)
            return FileResponse(index_file)

    return app


app = create_app()
