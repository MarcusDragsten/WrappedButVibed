from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status

from wrapped_quiz.infrastructure.audio_preview import AudioPreviewResolver
from wrapped_quiz.infrastructure.spotify import SpotifyAPIError, SpotifyClient
from wrapped_quiz.presentation.deps import (
    HostPrincipal,
    get_audio_preview_resolver,
    get_spotify_client,
    require_host,
)
from wrapped_quiz.presentation.schemas import TrackRefSchema

router = APIRouter(tags=["spotify"])


def _require_spotify_token(host: HostPrincipal) -> str:
    if not host.spotify_access_token:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Spotify is not connected for this host session.",
        )
    return host.spotify_access_token


@router.get("/api/spotify/playlists")
async def list_playlists(
    host: HostPrincipal = Depends(require_host),
    spotify: SpotifyClient = Depends(get_spotify_client),
) -> list[dict]:
    token = _require_spotify_token(host)
    try:
        return await spotify.list_user_playlists(token)
    except SpotifyAPIError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@router.get("/api/spotify/playlists/{playlist_id}/items", response_model=list[TrackRefSchema])
async def get_playlist_items(
    playlist_id: str,
    host: HostPrincipal = Depends(require_host),
    spotify: SpotifyClient = Depends(get_spotify_client),
) -> list[TrackRefSchema]:
    token = _require_spotify_token(host)
    try:
        tracks = await spotify.get_playlist_items(token, playlist_id)
        return [TrackRefSchema.from_domain(t) for t in tracks]
    except SpotifyAPIError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@router.get("/api/spotify/search", response_model=list[TrackRefSchema])
async def search_tracks(
    q: str = Query(min_length=1, max_length=120),
    limit: int = Query(default=10, ge=1, le=10),
    host: HostPrincipal = Depends(require_host),
    spotify: SpotifyClient = Depends(get_spotify_client),
) -> list[TrackRefSchema]:
    try:
        if host.spotify_access_token:
            token = host.spotify_access_token
        elif spotify.has_client_credentials:
            token = await spotify.get_app_access_token()
        else:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Spotify catalog search is not available for this host session.",
            )
        tracks = await spotify.search_tracks(token, q, limit=limit)
        return [TrackRefSchema.from_domain(t) for t in tracks]
    except SpotifyAPIError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@router.get("/api/audio/preview")
async def get_audio_preview(
    title: str = Query(min_length=1, max_length=160),
    artist: str = Query(default="", max_length=160),
    _host: HostPrincipal = Depends(require_host),
    previews: AudioPreviewResolver = Depends(get_audio_preview_resolver),
) -> dict[str, str | None]:
    preview_url = await previews.resolve_preview(title, artist)
    return {"preview_url": preview_url}
