from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Response, status
from fastapi.responses import JSONResponse

from wrapped_quiz.application.quiz_service import (
    ForbiddenError,
    NotFoundError,
    QuizService,
    TrackSearcher,
)
from wrapped_quiz.domain.entities import TrackRef
from wrapped_quiz.infrastructure.spotify import SpotifyAPIError, SpotifyClient
from wrapped_quiz.presentation.deps import (
    HostPrincipal,
    get_quiz_service,
    get_spotify_client,
    require_host,
)
from wrapped_quiz.presentation.schemas import TrackRefSchema
from wrapped_quiz.presentation.team_wrapped_schemas import (
    CreateTeamPlaylistRequestSchema,
    CreateTeamPlaylistResponseSchema,
    ResolvedMixtapeItemSchema,
    ResolveMixtapeRequestSchema,
    ResolveMixtapeResponseSchema,
    SharedTeamWrappedResponseSchema,
    TeamWrappedResponseSchema,
    TeamWrappedShareResponseSchema,
)

router = APIRouter(tags=["team-wrapped"])


def _dedupe_track_uris(raw_uris: list[str]) -> list[str]:
    seen: set[str] = set()
    clean: list[str] = []
    for raw in raw_uris:
        uri = raw.strip()
        if not uri.startswith("spotify:track:") or " " in uri:
            continue
        if uri not in seen:
            seen.add(uri)
            clean.append(uri)
    return clean


@router.get("/api/quizzes/{quiz_id}/team-wrapped", response_model=TeamWrappedResponseSchema)
async def get_team_wrapped(
    quiz_id: str,
    host: HostPrincipal = Depends(require_host),
    service: QuizService = Depends(get_quiz_service),
) -> TeamWrappedResponseSchema:
    try:
        quiz, stats = await service.get_team_wrapped(quiz_id, host.host_id)
        return TeamWrappedResponseSchema.from_domain(quiz, stats)
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except ForbiddenError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc


@router.post(
    "/api/quizzes/{quiz_id}/team-wrapped/share",
    response_model=TeamWrappedShareResponseSchema,
)
async def enable_team_wrapped_share(
    quiz_id: str,
    host: HostPrincipal = Depends(require_host),
    service: QuizService = Depends(get_quiz_service),
) -> TeamWrappedShareResponseSchema:
    try:
        quiz = await service.enable_wrapped_share(quiz_id, host.host_id)
        return TeamWrappedShareResponseSchema(
            enabled=bool(quiz.wrapped_share_token),
            share_token=quiz.wrapped_share_token,
        )
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except ForbiddenError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc


@router.delete(
    "/api/quizzes/{quiz_id}/team-wrapped/share",
    response_model=TeamWrappedShareResponseSchema,
)
async def disable_team_wrapped_share(
    quiz_id: str,
    host: HostPrincipal = Depends(require_host),
    service: QuizService = Depends(get_quiz_service),
) -> TeamWrappedShareResponseSchema:
    try:
        await service.disable_wrapped_share(quiz_id, host.host_id)
        return TeamWrappedShareResponseSchema(enabled=False, share_token=None)
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except ForbiddenError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc


@router.get(
    "/api/shared/team-wrapped/{token}",
    response_model=SharedTeamWrappedResponseSchema,
)
async def get_shared_team_wrapped(
    token: str,
    service: QuizService = Depends(get_quiz_service),
) -> SharedTeamWrappedResponseSchema:
    try:
        quiz, stats, resolved_items = await service.get_shared_team_wrapped(token)
        return SharedTeamWrappedResponseSchema.from_domain(
            quiz,
            stats,
            resolved_mixtape=[
                ResolvedMixtapeItemSchema(
                    submission_id=item.submission_id,
                    nickname=item.nickname,
                    track=TrackRefSchema.from_domain(item.track) if item.track else None,
                    album_image_url=item.album_image_url,
                )
                for item in resolved_items
            ],
        )
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.post(
    "/api/quizzes/{quiz_id}/team-wrapped/mixtape/resolve",
    response_model=ResolveMixtapeResponseSchema,
)
async def resolve_team_mixtape(
    quiz_id: str,
    body: ResolveMixtapeRequestSchema | None = None,
    host: HostPrincipal = Depends(require_host),
    service: QuizService = Depends(get_quiz_service),
    spotify: SpotifyClient = Depends(get_spotify_client),
) -> ResolveMixtapeResponseSchema:
    try:
        has_token = bool(host.spotify_access_token)
        track_searcher: TrackSearcher | None = None
        if host.spotify_access_token:
            access_token = host.spotify_access_token

            async def _search_tracks(query: str) -> list[TrackRef]:
                return await spotify.search_tracks(access_token, query, limit=5)

            track_searcher = _search_tracks

        items, rate_limited = await service.resolve_team_mixtape(
            quiz_id,
            host.host_id,
            track_searcher=track_searcher,
            submission_ids=body.submission_ids if body else None,
        )
        return ResolveMixtapeResponseSchema(
            spotify_connected=has_token,
            rate_limited=rate_limited,
            items=[
                ResolvedMixtapeItemSchema(
                    submission_id=item.submission_id,
                    nickname=item.nickname,
                    track=TrackRefSchema.from_domain(item.track) if item.track else None,
                    album_image_url=item.album_image_url,
                )
                for item in items
            ],
        )
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except ForbiddenError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc


@router.post(
    "/api/quizzes/{quiz_id}/team-wrapped/playlist",
    response_model=CreateTeamPlaylistResponseSchema,
    status_code=status.HTTP_201_CREATED,
)
async def create_team_playlist(
    quiz_id: str,
    body: CreateTeamPlaylistRequestSchema | None = None,
    host: HostPrincipal = Depends(require_host),
    service: QuizService = Depends(get_quiz_service),
    spotify: SpotifyClient = Depends(get_spotify_client),
) -> CreateTeamPlaylistResponseSchema | Response:
    if not host.spotify_access_token:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Connect Spotify first to export a team playlist.",
        )

    try:
        quiz = await service.get_quiz_for_host(quiz_id, host.host_id)
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except ForbiddenError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc

    access_token = host.spotify_access_token
    requested_uris = body.track_uris if body and body.track_uris else None

    if requested_uris:
        track_uris = _dedupe_track_uris(requested_uris)
    else:
        async def _search_tracks(query: str) -> list[TrackRef]:
            return await spotify.search_tracks(access_token, query, limit=5)

        resolved_items, _ = await service.resolve_team_mixtape(
            quiz_id,
            host.host_id,
            track_searcher=_search_tracks,
            resolve_albums=False,
        )
        track_uris = _dedupe_track_uris(
            [item.track.uri for item in resolved_items if item.track is not None]
        )

    if not track_uris:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No Spotify tracks could be resolved for this team's #1 songs.",
        )

    raw_name = (body.name or "").strip() if body else ""
    playlist_name = (raw_name or f"{quiz.title} — Office Mixtape 2026")[:100]
    raw_desc = (body.description or "").strip() if body else ""
    playlist_desc = (
        raw_desc
        or "Our team's #1 songs from Spotify Wrapped 2026, created with WrappedButVibed."
    )[:300]

    try:
        created = await spotify.create_playlist(
            access_token,
            name=playlist_name,
            description=playlist_desc,
            public=False,
        )
        await spotify.add_tracks_to_playlist(access_token, created["id"], track_uris)
    except SpotifyAPIError as exc:
        if exc.status_code == 403:
            return JSONResponse(
                status_code=status.HTTP_403_FORBIDDEN,
                content={
                    "detail": (
                        "Spotify playlist permission is missing. Reconnect Spotify to grant "
                        "private playlist access."
                    ),
                    "needs_reconnect": True,
                },
            )
        if exc.status_code == 401:
            return JSONResponse(
                status_code=status.HTTP_401_UNAUTHORIZED,
                content={
                    "detail": "Your Spotify session expired. Reconnect Spotify and try again.",
                    "needs_reconnect": True,
                },
            )
        if exc.status_code == 429:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Spotify rate limit reached. Wait a few seconds and try again.",
            ) from exc
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    return CreateTeamPlaylistResponseSchema(
        playlist_id=created["id"],
        name=created["name"],
        external_url=created.get("external_url"),
        track_count=len(track_uris),
    )
