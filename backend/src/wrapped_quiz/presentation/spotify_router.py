from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status

from wrapped_quiz.infrastructure.spotify import SpotifyAPIError, SpotifyClient
from wrapped_quiz.presentation.deps import HostPrincipal, get_spotify_client, require_host
from wrapped_quiz.presentation.schemas import TrackRefSchema

router = APIRouter(prefix="/api/spotify", tags=["spotify"])


def _require_spotify_token(host: HostPrincipal) -> str:
    if not host.spotify_access_token:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Spotify is not connected for this host session.",
        )
    return host.spotify_access_token


@router.get("/playlists")
async def list_playlists(
    host: HostPrincipal = Depends(require_host),
    spotify: SpotifyClient = Depends(get_spotify_client),
) -> list[dict]:
    token = _require_spotify_token(host)
    try:
        return await spotify.list_user_playlists(token)
    except SpotifyAPIError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@router.get("/playlists/{playlist_id}/items", response_model=list[TrackRefSchema])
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


@router.get("/search", response_model=list[TrackRefSchema])
async def search_tracks(
    q: str = Query(min_length=1, max_length=120),
    limit: int = Query(default=10, ge=1, le=10),
    host: HostPrincipal = Depends(require_host),
    spotify: SpotifyClient = Depends(get_spotify_client),
) -> list[TrackRefSchema]:
    token = _require_spotify_token(host)
    try:
        tracks = await spotify.search_tracks(token, q, limit=limit)
        return [TrackRefSchema.from_domain(t) for t in tracks]
    except SpotifyAPIError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
