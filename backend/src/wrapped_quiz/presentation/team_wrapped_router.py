from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status

from wrapped_quiz.application.quiz_service import ForbiddenError, NotFoundError, QuizService
from wrapped_quiz.presentation.deps import HostPrincipal, get_quiz_service, require_host
from wrapped_quiz.presentation.team_wrapped_schemas import TeamWrappedResponseSchema

router = APIRouter(tags=["team-wrapped"])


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
