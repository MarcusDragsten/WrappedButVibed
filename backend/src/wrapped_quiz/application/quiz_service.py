from __future__ import annotations

import secrets
import uuid
from datetime import UTC, datetime

from wrapped_quiz.domain.entities import (
    Question,
    Quiz,
    ScoringConfig,
    TrackRef,
    WrappedSubmission,
)
from wrapped_quiz.domain.ports import QuestionRepository, QuizRepository, SubmissionRepository
from wrapped_quiz.domain.quiz_generator import QuizGenerator


class NotFoundError(Exception):
    pass


class ForbiddenError(Exception):
    pass


class QuizService:
    def __init__(
        self,
        quizzes: QuizRepository,
        submissions: SubmissionRepository,
        questions: QuestionRepository,
        generator: QuizGenerator | None = None,
    ) -> None:
        self._quizzes = quizzes
        self._submissions = submissions
        self._questions = questions
        self._generator = generator or QuizGenerator()

    async def create_quiz(
        self, host_id: str, title: str, scoring: ScoringConfig | None = None
    ) -> Quiz:
        clean_title = title.strip()
        if not clean_title or len(clean_title) > 120:
            raise ValueError("Quiz title must be 1 to 120 characters.")
        now = datetime.now(UTC)
        quiz = Quiz(
            id=str(uuid.uuid4()),
            host_id=host_id,
            title=clean_title,
            intake_token=secrets.token_urlsafe(18),
            submissions_open=True,
            scoring=scoring or ScoringConfig(),
            created_at=now,
            updated_at=now,
        )
        return await self._quizzes.create(quiz)

    async def list_quizzes(self, host_id: str) -> list[Quiz]:
        return await self._quizzes.list_by_host(host_id)

    async def get_quiz_for_host(self, quiz_id: str, host_id: str) -> Quiz:
        quiz = await self._quizzes.get(quiz_id)
        if quiz is None:
            raise NotFoundError("Quiz not found.")
        if quiz.host_id != host_id:
            raise ForbiddenError("You do not own this quiz.")
        return quiz

    async def update_quiz(
        self,
        quiz_id: str,
        host_id: str,
        *,
        title: str | None = None,
        submissions_open: bool | None = None,
        scoring: ScoringConfig | None = None,
    ) -> Quiz:
        quiz = await self.get_quiz_for_host(quiz_id, host_id)
        if title is not None:
            clean = title.strip()
            if not clean or len(clean) > 120:
                raise ValueError("Quiz title must be 1 to 120 characters.")
            quiz.title = clean
        if submissions_open is not None:
            quiz.submissions_open = submissions_open
        if scoring is not None:
            quiz.scoring = scoring
        quiz.updated_at = datetime.now(UTC)
        return await self._quizzes.update(quiz)

    async def delete_quiz(self, quiz_id: str, host_id: str) -> None:
        await self.get_quiz_for_host(quiz_id, host_id)
        await self._quizzes.delete(quiz_id)

    async def get_intake_info(self, token: str) -> Quiz:
        quiz = await self._quizzes.get_by_intake_token(token)
        if quiz is None:
            raise NotFoundError("Submission link not found.")
        return quiz

    async def submit_wrapped(self, token: str, submission: WrappedSubmission) -> WrappedSubmission:
        quiz = await self.get_intake_info(token)
        if not quiz.submissions_open:
            raise ForbiddenError("Submissions are currently closed for this quiz.")
        submission.id = str(uuid.uuid4())
        submission.quiz_id = quiz.id
        submission.submitted_at = datetime.now(UTC)
        submission.validate()
        return await self._submissions.create(submission)

    async def list_submissions(self, quiz_id: str, host_id: str) -> list[WrappedSubmission]:
        await self.get_quiz_for_host(quiz_id, host_id)
        return await self._submissions.list_by_quiz(quiz_id)

    async def import_submissions(
        self, quiz_id: str, host_id: str, items: list[WrappedSubmission]
    ) -> list[WrappedSubmission]:
        await self.get_quiz_for_host(quiz_id, host_id)
        if not items:
            raise ValueError("No valid rows found to import.")
        now = datetime.now(UTC)
        for item in items:
            item.id = str(uuid.uuid4())
            item.quiz_id = quiz_id
            item.submitted_at = now
            item.validate()
        return await self._submissions.create_many(items)

    async def delete_submission(self, quiz_id: str, host_id: str, submission_id: str) -> None:
        await self.get_quiz_for_host(quiz_id, host_id)
        await self._submissions.delete(submission_id)

    async def purge_submissions(self, quiz_id: str, host_id: str) -> int:
        await self.get_quiz_for_host(quiz_id, host_id)
        return await self._submissions.delete_by_quiz(quiz_id)

    async def list_questions(self, quiz_id: str, host_id: str) -> list[Question]:
        await self.get_quiz_for_host(quiz_id, host_id)
        return await self._questions.list_by_quiz(quiz_id)

    async def generate_questions(
        self,
        quiz_id: str,
        host_id: str,
        *,
        max_questions: int = 15,
        replace_existing: bool = True,
        playlist_tracks: list[TrackRef] | None = None,
        seed: int | None = None,
    ) -> list[Question]:
        await self.get_quiz_for_host(quiz_id, host_id)
        submissions = await self._submissions.list_by_quiz(quiz_id)
        generated = self._generator.generate(
            quiz_id=quiz_id,
            submissions=submissions,
            max_questions=max_questions,
            seed=seed,
            playlist_tracks=playlist_tracks,
        )
        if replace_existing:
            return await self._questions.replace_all(quiz_id, generated)

        existing = await self._questions.list_by_quiz(quiz_id)
        offset = len(existing)
        for i, q in enumerate(generated):
            q.position = offset + i
            await self._questions.create(q)
        return await self._questions.list_by_quiz(quiz_id)

    async def add_question(self, quiz_id: str, host_id: str, question: Question) -> Question:
        await self.get_quiz_for_host(quiz_id, host_id)
        existing = await self._questions.list_by_quiz(quiz_id)
        question.id = str(uuid.uuid4())
        question.quiz_id = quiz_id
        question.position = len(existing)
        question.validate()
        return await self._questions.create(question)

    async def update_question(self, quiz_id: str, host_id: str, question: Question) -> Question:
        await self.get_quiz_for_host(quiz_id, host_id)
        existing = await self._questions.get(question.id)
        if existing is None or existing.quiz_id != quiz_id:
            raise NotFoundError("Question not found.")
        question.quiz_id = quiz_id
        question.validate()
        return await self._questions.update(question)

    async def delete_question(self, quiz_id: str, host_id: str, question_id: str) -> None:
        await self.get_quiz_for_host(quiz_id, host_id)
        existing = await self._questions.get(question_id)
        if existing is None or existing.quiz_id != quiz_id:
            raise NotFoundError("Question not found.")
        await self._questions.delete(question_id)

    async def reorder_questions(
        self, quiz_id: str, host_id: str, ordered_ids: list[str]
    ) -> list[Question]:
        await self.get_quiz_for_host(quiz_id, host_id)
        return await self._questions.reorder(quiz_id, ordered_ids)
