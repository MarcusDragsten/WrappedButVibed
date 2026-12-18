from __future__ import annotations

import json

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status

from wrapped_quiz.application.game_service import GameManager
from wrapped_quiz.application.quiz_service import (
    ForbiddenError,
    NotFoundError,
    QuizService,
    TrackSearcher,
)
from wrapped_quiz.domain.entities import SOUND_STATUS_CHOICES, TrackRef
from wrapped_quiz.infrastructure.spotify import SpotifyAPIError, SpotifyClient
from wrapped_quiz.infrastructure.tabular_import import (
    parse_tabular_submissions,
    preview_tabular_file,
)
from wrapped_quiz.presentation.deps import (
    HostPrincipal,
    get_game_manager,
    get_quiz_service,
    get_spotify_client,
    require_host,
    resolve_catalog_access_token,
)
from wrapped_quiz.presentation.schemas import (
    AuditSubmissionsRequestSchema,
    CopySubmissionsRequestSchema,
    CopySubmissionsResponseSchema,
    GenerateQuestionsSchema,
    ImportCommitResponse,
    ImportPreviewResponse,
    QuestionInputSchema,
    QuestionResponseSchema,
    QuizCreateSchema,
    QuizResponseSchema,
    QuizUpdateSchema,
    ReorderQuestionsSchema,
    SubmissionAuditResponseSchema,
    SubmissionCreateSchema,
    SubmissionResponseSchema,
    SubmissionUpdateSchema,
    UnifySubmissionsRequestSchema,
    UnifySubmissionsResponseSchema,
)

MAX_UPLOAD_BYTES = 5 * 1024 * 1024  # 5 MB ceiling for CSV/XLSX imports

router = APIRouter(tags=["quizzes"])


def _handle_domain_error(exc: Exception) -> HTTPException:
    if isinstance(exc, NotFoundError):
        return HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
    if isinstance(exc, ForbiddenError):
        return HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc))
    if isinstance(exc, ValueError):
        return HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    return HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail=str(exc))


@router.get("/api/quizzes", response_model=list[QuizResponseSchema])
async def list_quizzes(
    host: HostPrincipal = Depends(require_host),
    service: QuizService = Depends(get_quiz_service),
) -> list[QuizResponseSchema]:
    quizzes = await service.list_quizzes(host.host_id)
    return [QuizResponseSchema.from_domain(q) for q in quizzes]


@router.post("/api/quizzes", response_model=QuizResponseSchema, status_code=201)
async def create_quiz(
    body: QuizCreateSchema,
    host: HostPrincipal = Depends(require_host),
    service: QuizService = Depends(get_quiz_service),
) -> QuizResponseSchema:
    try:
        quiz = await service.create_quiz(
            host.host_id,
            body.title,
            body.scoring.to_domain() if body.scoring else None,
        )
        return QuizResponseSchema.from_domain(quiz)
    except Exception as exc:
        raise _handle_domain_error(exc) from exc


@router.get("/api/quizzes/{quiz_id}", response_model=QuizResponseSchema)
async def get_quiz(
    quiz_id: str,
    host: HostPrincipal = Depends(require_host),
    service: QuizService = Depends(get_quiz_service),
) -> QuizResponseSchema:
    try:
        quiz = await service.get_quiz_for_host(quiz_id, host.host_id)
        return QuizResponseSchema.from_domain(quiz)
    except Exception as exc:
        raise _handle_domain_error(exc) from exc


@router.patch("/api/quizzes/{quiz_id}", response_model=QuizResponseSchema)
async def update_quiz(
    quiz_id: str,
    body: QuizUpdateSchema,
    host: HostPrincipal = Depends(require_host),
    service: QuizService = Depends(get_quiz_service),
) -> QuizResponseSchema:
    try:
        quiz = await service.update_quiz(
            quiz_id,
            host.host_id,
            title=body.title,
            submissions_open=body.submissions_open,
            scoring=body.scoring.to_domain() if body.scoring else None,
        )
        return QuizResponseSchema.from_domain(quiz)
    except Exception as exc:
        raise _handle_domain_error(exc) from exc


@router.delete("/api/quizzes/{quiz_id}")
async def delete_quiz(
    quiz_id: str,
    host: HostPrincipal = Depends(require_host),
    service: QuizService = Depends(get_quiz_service),
    games: GameManager = Depends(get_game_manager),
) -> dict:
    try:
        await service.delete_quiz(quiz_id, host.host_id)
        await games.delete_rooms_for_quiz(quiz_id)
        return {"ok": True}
    except Exception as exc:
        raise _handle_domain_error(exc) from exc


# --- Submissions & CSV/XLSX Import ---


@router.get("/api/quizzes/{quiz_id}/submissions", response_model=list[SubmissionResponseSchema])
async def list_submissions(
    quiz_id: str,
    host: HostPrincipal = Depends(require_host),
    service: QuizService = Depends(get_quiz_service),
) -> list[SubmissionResponseSchema]:
    try:
        subs = await service.list_submissions(quiz_id, host.host_id)
        return [SubmissionResponseSchema.from_domain(s) for s in subs]
    except Exception as exc:
        raise _handle_domain_error(exc) from exc


@router.delete("/api/quizzes/{quiz_id}/submissions")
async def purge_submissions(
    quiz_id: str,
    host: HostPrincipal = Depends(require_host),
    service: QuizService = Depends(get_quiz_service),
) -> dict:
    try:
        deleted = await service.purge_submissions(quiz_id, host.host_id)
        return {"deleted": deleted}
    except Exception as exc:
        raise _handle_domain_error(exc) from exc


@router.post(
    "/api/quizzes/{quiz_id}/submissions/audit",
    response_model=SubmissionAuditResponseSchema,
)
async def audit_submissions(
    quiz_id: str,
    body: AuditSubmissionsRequestSchema | None = None,
    host: HostPrincipal = Depends(require_host),
    service: QuizService = Depends(get_quiz_service),
    spotify: SpotifyClient = Depends(get_spotify_client),
) -> SubmissionAuditResponseSchema:
    try:
        has_catalog = bool(host.spotify_access_token) or spotify.has_client_credentials
        verify_spotify = (
            body.verify_spotify if body and body.verify_spotify is not None else has_catalog
        )
        track_searcher: TrackSearcher | None = None
        catalog_available = has_catalog
        if verify_spotify and has_catalog:
            access_token = await resolve_catalog_access_token(host, spotify)
            if access_token:
                async def _search_tracks(query: str) -> list[TrackRef]:
                    return await spotify.search_tracks(access_token, query, limit=10)

                track_searcher = _search_tracks
            else:
                catalog_available = False

        report = await service.audit_submissions(
            quiz_id,
            host.host_id,
            track_searcher=track_searcher,
            verify_spotify=verify_spotify,
            spotify_connected=catalog_available,
            submission_ids=body.submission_ids if body else None,
        )
        return SubmissionAuditResponseSchema.from_domain(report)
    except Exception as exc:
        raise _handle_domain_error(exc) from exc


@router.post(
    "/api/quizzes/{quiz_id}/submissions/unify",
    response_model=UnifySubmissionsResponseSchema,
)
async def unify_submissions(
    quiz_id: str,
    body: UnifySubmissionsRequestSchema,
    host: HostPrincipal = Depends(require_host),
    service: QuizService = Depends(get_quiz_service),
) -> UnifySubmissionsResponseSchema:
    try:
        updated_count, refreshed = await service.unify_submission_values(
            quiz_id,
            host.host_id,
            field=body.field,
            from_values=body.from_values,
            to_value=body.to_value,
            submission_ids=body.submission_ids,
        )
        return UnifySubmissionsResponseSchema(
            updated_count=updated_count,
            submissions=[SubmissionResponseSchema.from_domain(s) for s in refreshed],
        )
    except Exception as exc:
        raise _handle_domain_error(exc) from exc


@router.post(
    "/api/quizzes/{quiz_id}/submissions/copy",
    response_model=CopySubmissionsResponseSchema,
)
async def copy_submissions(
    quiz_id: str,
    body: CopySubmissionsRequestSchema,
    host: HostPrincipal = Depends(require_host),
    service: QuizService = Depends(get_quiz_service),
) -> CopySubmissionsResponseSchema:
    try:
        result = await service.copy_submissions(
            quiz_id,
            host.host_id,
            source_quiz_id=body.source_quiz_id,
            submission_ids=body.submission_ids,
            on_duplicate=body.on_duplicate,
        )
        return CopySubmissionsResponseSchema(
            copied_count=result.copied_count,
            updated_count=result.updated_count,
            skipped_count=result.skipped_count,
            skipped_nicknames=result.skipped_nicknames,
            submissions=[SubmissionResponseSchema.from_domain(s) for s in result.submissions],
        )
    except Exception as exc:
        raise _handle_domain_error(exc) from exc


@router.patch(
    "/api/quizzes/{quiz_id}/submissions/{submission_id}",
    response_model=SubmissionResponseSchema,
)
async def update_submission(
    quiz_id: str,
    submission_id: str,
    body: SubmissionUpdateSchema,
    host: HostPrincipal = Depends(require_host),
    service: QuizService = Depends(get_quiz_service),
) -> SubmissionResponseSchema:
    try:
        updated = await service.update_submission(
            quiz_id,
            host.host_id,
            submission_id,
            body.model_dump(exclude_unset=True),
        )
        return SubmissionResponseSchema.from_domain(updated)
    except Exception as exc:
        raise _handle_domain_error(exc) from exc


@router.delete("/api/quizzes/{quiz_id}/submissions/{submission_id}")
async def delete_submission(
    quiz_id: str,
    submission_id: str,
    host: HostPrincipal = Depends(require_host),
    service: QuizService = Depends(get_quiz_service),
) -> dict:
    try:
        await service.delete_submission(quiz_id, host.host_id, submission_id)
        return {"ok": True}
    except Exception as exc:
        raise _handle_domain_error(exc) from exc


@router.post("/api/quizzes/{quiz_id}/import/preview", response_model=ImportPreviewResponse)
async def import_preview(
    quiz_id: str,
    file: UploadFile = File(...),
    host: HostPrincipal = Depends(require_host),
    service: QuizService = Depends(get_quiz_service),
) -> ImportPreviewResponse:
    try:
        await service.get_quiz_for_host(quiz_id, host.host_id)
        data = await file.read()
        if len(data) > MAX_UPLOAD_BYTES:
            raise ValueError("File exceeds 5 MB limit.")
        preview = preview_tabular_file(file.filename or "upload.csv", data)
        return ImportPreviewResponse(
            headers=preview.headers,
            sample_rows=preview.sample_rows,
            total_rows=preview.total_rows,
            suggested_mapping=preview.suggested_mapping,
        )
    except Exception as exc:
        raise _handle_domain_error(exc) from exc


@router.post("/api/quizzes/{quiz_id}/import/commit", response_model=ImportCommitResponse)
async def import_commit(
    quiz_id: str,
    file: UploadFile = File(...),
    mapping: str = Form(...),
    host: HostPrincipal = Depends(require_host),
    service: QuizService = Depends(get_quiz_service),
) -> ImportCommitResponse:
    try:
        await service.get_quiz_for_host(quiz_id, host.host_id)
        data = await file.read()
        if len(data) > MAX_UPLOAD_BYTES:
            raise ValueError("File exceeds 5 MB limit.")
        try:
            col_mapping = json.loads(mapping)
            if not isinstance(col_mapping, dict):
                raise ValueError("mapping must be a JSON object.")
        except json.JSONDecodeError as exc:
            raise ValueError("Invalid JSON in column mapping.") from exc

        result = parse_tabular_submissions(
            file.filename or "upload.csv", data, col_mapping, quiz_id
        )
        imported = 0
        if result.submissions:
            saved = await service.import_submissions(quiz_id, host.host_id, result.submissions)
            imported = len(saved)
        return ImportCommitResponse(imported_count=imported, row_errors=result.row_errors)
    except Exception as exc:
        raise _handle_domain_error(exc) from exc


# --- Questions & Generator ---


@router.get("/api/quizzes/{quiz_id}/questions", response_model=list[QuestionResponseSchema])
async def list_questions(
    quiz_id: str,
    host: HostPrincipal = Depends(require_host),
    service: QuizService = Depends(get_quiz_service),
) -> list[QuestionResponseSchema]:
    try:
        qs = await service.list_questions(quiz_id, host.host_id)
        return [QuestionResponseSchema.from_domain(q) for q in qs]
    except Exception as exc:
        raise _handle_domain_error(exc) from exc


@router.post(
    "/api/quizzes/{quiz_id}/questions/generate",
    response_model=list[QuestionResponseSchema],
)
async def generate_questions(
    quiz_id: str,
    body: GenerateQuestionsSchema,
    host: HostPrincipal = Depends(require_host),
    service: QuizService = Depends(get_quiz_service),
    spotify: SpotifyClient = Depends(get_spotify_client),
) -> list[QuestionResponseSchema]:
    try:
        playlist_tracks: list[TrackRef] | None = None
        if body.playlist_id:
            if not host.spotify_access_token:
                raise ValueError("Connect Spotify first to match playlist tracks.")
            try:
                playlist_tracks = await spotify.get_playlist_items(
                    host.spotify_access_token, body.playlist_id
                )
            except SpotifyAPIError as exc:
                raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

        track_searcher: TrackSearcher | None = None
        if body.auto_search_spotify:
            access_token = await resolve_catalog_access_token(host, spotify)
            if access_token:
                async def _search_tracks(query: str) -> list[TrackRef]:
                    return await spotify.search_tracks(access_token, query, limit=10)

                track_searcher = _search_tracks

        qs = await service.generate_questions(
            quiz_id,
            host.host_id,
            max_questions=body.max_questions,
            replace_existing=body.replace_existing,
            playlist_tracks=playlist_tracks,
            seed=body.seed,
            track_searcher=track_searcher,
            question_mix=body.question_mix,
        )
        return [QuestionResponseSchema.from_domain(q) for q in qs]
    except HTTPException:
        raise
    except Exception as exc:
        raise _handle_domain_error(exc) from exc


@router.post(
    "/api/quizzes/{quiz_id}/questions",
    response_model=QuestionResponseSchema,
    status_code=201,
)
async def add_question(
    quiz_id: str,
    body: QuestionInputSchema,
    host: HostPrincipal = Depends(require_host),
    service: QuizService = Depends(get_quiz_service),
) -> QuestionResponseSchema:
    try:
        q = await service.add_question(quiz_id, host.host_id, body.to_domain())
        return QuestionResponseSchema.from_domain(q)
    except Exception as exc:
        raise _handle_domain_error(exc) from exc


@router.put(
    "/api/quizzes/{quiz_id}/questions/{question_id}",
    response_model=QuestionResponseSchema,
)
async def update_question(
    quiz_id: str,
    question_id: str,
    body: QuestionInputSchema,
    host: HostPrincipal = Depends(require_host),
    service: QuizService = Depends(get_quiz_service),
) -> QuestionResponseSchema:
    try:
        q = await service.update_question(
            quiz_id, host.host_id, body.to_domain(question_id=question_id, quiz_id=quiz_id)
        )
        return QuestionResponseSchema.from_domain(q)
    except Exception as exc:
        raise _handle_domain_error(exc) from exc


@router.delete("/api/quizzes/{quiz_id}/questions/{question_id}")
async def delete_question(
    quiz_id: str,
    question_id: str,
    host: HostPrincipal = Depends(require_host),
    service: QuizService = Depends(get_quiz_service),
) -> dict:
    try:
        await service.delete_question(quiz_id, host.host_id, question_id)
        return {"ok": True}
    except Exception as exc:
        raise _handle_domain_error(exc) from exc


@router.post(
    "/api/quizzes/{quiz_id}/questions/reorder",
    response_model=list[QuestionResponseSchema],
)
async def reorder_questions(
    quiz_id: str,
    body: ReorderQuestionsSchema,
    host: HostPrincipal = Depends(require_host),
    service: QuizService = Depends(get_quiz_service),
) -> list[QuestionResponseSchema]:
    try:
        qs = await service.reorder_questions(quiz_id, host.host_id, body.ordered_ids)
        return [QuestionResponseSchema.from_domain(q) for q in qs]
    except Exception as exc:
        raise _handle_domain_error(exc) from exc


# --- Public Wrapped 2026 Intake Form ---


@router.get("/api/intake/{token}")
async def get_intake_info(
    token: str,
    service: QuizService = Depends(get_quiz_service),
) -> dict:
    try:
        quiz = await service.get_intake_info(token)
        return {
            "quiz_title": quiz.title,
            "submissions_open": quiz.submissions_open,
            "sound_status_choices": list(SOUND_STATUS_CHOICES),
        }
    except Exception as exc:
        raise _handle_domain_error(exc) from exc


@router.post("/api/intake/{token}", status_code=201)
async def submit_intake(
    token: str,
    body: SubmissionCreateSchema,
    service: QuizService = Depends(get_quiz_service),
) -> dict:
    try:
        saved = await service.submit_wrapped(token, body.to_domain())
        return {"id": saved.id, "nickname": saved.nickname}
    except Exception as exc:
        raise _handle_domain_error(exc) from exc
