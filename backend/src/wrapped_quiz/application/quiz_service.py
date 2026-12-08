from __future__ import annotations

import asyncio
import logging
import secrets
import uuid
from dataclasses import replace
from datetime import UTC, datetime
from typing import Protocol

from wrapped_quiz.domain.entities import (
    Question,
    QuestionMix,
    Quiz,
    RoundCategory,
    ScoringConfig,
    TrackRef,
    WrappedSubmission,
)
from wrapped_quiz.domain.ports import QuestionRepository, QuizRepository, SubmissionRepository
from wrapped_quiz.domain.quiz_generator import (
    QuizGenerator,
    SongTarget,
    match_album_track,
    match_artist_track,
    match_track,
    parse_album_input,
)
from wrapped_quiz.domain.team_wrapped import TeamWrappedStats, compute_team_wrapped

logger = logging.getLogger(__name__)


class TrackSearcher(Protocol):
    async def __call__(self, query: str) -> list[TrackRef]: ...

_SUBMISSION_LIST_FIELDS = ("top_songs", "top_artists", "top_genres")
_SUBMISSION_STR_FIELDS = (
    "top_album",
    "top_podcast",
    "intro_track",
    "sound_status",
    "listening_place",
    "year_as_book",
    "audio_twin_location",
    "audio_twin_gift_song",
)
_SUBMISSION_NUM_FIELDS = (
    "top_song_play_count",
    "genres_count",
    "songs_count",
    "artists_count",
    "minutes_listened",
    "listening_age",
    "listening_power",
    "top_artist_rank_pct",
    "top_artist_global_fan_rank",
)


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

    async def get_team_wrapped(
        self, quiz_id: str, host_id: str
    ) -> tuple[Quiz, TeamWrappedStats]:
        quiz = await self.get_quiz_for_host(quiz_id, host_id)
        subs = await self._submissions.list_by_quiz(quiz_id)
        return quiz, compute_team_wrapped(subs)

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

    async def update_submission(
        self,
        quiz_id: str,
        host_id: str,
        submission_id: str,
        updates: dict[str, object],
    ) -> WrappedSubmission:
        await self.get_quiz_for_host(quiz_id, host_id)
        existing = await self._submissions.get(submission_id)
        if existing is None or existing.quiz_id != quiz_id:
            raise NotFoundError("Submission not found.")

        patch: dict[str, object] = {}
        if "nickname" in updates:
            nick = updates["nickname"]
            if not isinstance(nick, str):
                raise ValueError("Nickname must be 1 to 40 characters.")
            patch["nickname"] = nick
        for field_name in _SUBMISSION_LIST_FIELDS:
            if field_name in updates:
                raw = updates[field_name]
                patch[field_name] = list(raw) if isinstance(raw, list) else []
        for field_name in _SUBMISSION_STR_FIELDS:
            if field_name in updates:
                raw = updates[field_name]
                patch[field_name] = raw.strip() or None if isinstance(raw, str) else None
        for field_name in _SUBMISSION_NUM_FIELDS:
            if field_name in updates:
                patch[field_name] = updates[field_name]

        updated = replace(existing, **patch)
        updated.validate()
        return await self._submissions.update(updated)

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
        track_searcher: TrackSearcher | None = None,
        question_mix: QuestionMix = QuestionMix.MUSIC_HEAVY,
    ) -> list[Question]:
        await self.get_quiz_for_host(quiz_id, host_id)
        submissions = await self._submissions.list_by_quiz(quiz_id)
        generated, song_targets = self._generator.generate_with_song_targets(
            quiz_id=quiz_id,
            submissions=submissions,
            max_questions=max_questions,
            seed=seed,
            playlist_tracks=playlist_tracks,
            question_mix=question_mix,
        )
        if track_searcher is not None:
            await self._auto_match_tracks(generated, song_targets, track_searcher)

        if replace_existing:
            return await self._questions.replace_all(quiz_id, generated)

        existing = await self._questions.list_by_quiz(quiz_id)
        offset = len(existing)
        for i, q in enumerate(generated):
            q.position = offset + i
            await self._questions.create(q)
        return await self._questions.list_by_quiz(quiz_id)

    async def _auto_match_tracks(
        self,
        questions: list[Question],
        song_targets: dict[str, SongTarget],
        track_searcher: TrackSearcher,
    ) -> None:
        unmatched = [
            (q, song_targets[q.id])
            for q in questions
            if q.track is None and q.id in song_targets and song_targets[q.id].query.strip()
        ]
        if not unmatched:
            return

        unique_lookups: dict[tuple[str, str], str] = {}
        for _, target in unmatched:
            raw = target.query.strip()
            unique_lookups.setdefault((target.kind, raw.lower()), raw)

        sem = asyncio.Semaphore(4)
        cache: dict[tuple[str, str], list[TrackRef]] = {}
        rate_limited = False

        async def _safe_search(query: str) -> list[TrackRef]:
            nonlocal rate_limited
            if rate_limited:
                return []
            try:
                return await track_searcher(query)
            except Exception as exc:
                if getattr(exc, "status_code", None) == 429:
                    rate_limited = True
                logger.warning("Best-effort track search failed for %r: %s", query, exc)
                return []

        async def _lookup(key: tuple[str, str], raw_query: str) -> None:
            kind, _ = key
            async with sem:
                if kind == "artist":
                    safe_artist = raw_query.replace('"', "").strip()
                    if not safe_artist:
                        cache[key] = []
                        return
                    results = await _safe_search(f'artist:"{safe_artist}"')
                    if (
                        not rate_limited
                        and match_artist_track(raw_query, results) is None
                    ):
                        fallback = await _safe_search(safe_artist)
                        if fallback:
                            results = results + fallback
                    cache[key] = results
                elif kind == "album":
                    album_title, artist_hint = parse_album_input(raw_query)
                    safe_album = album_title.replace('"', "").strip()
                    safe_artist = artist_hint.replace('"', "").strip() if artist_hint else ""
                    if not safe_album:
                        cache[key] = []
                        return
                    strict_query = (
                        f'album:"{safe_album}" artist:"{safe_artist}"'
                        if safe_artist
                        else f'album:"{safe_album}"'
                    )
                    results = await _safe_search(strict_query)
                    if (
                        not rate_limited
                        and match_album_track(raw_query, results) is None
                    ):
                        fallback_query = (
                            f"{safe_album} {safe_artist}" if safe_artist else safe_album
                        )
                        fallback = await _safe_search(fallback_query)
                        if fallback:
                            results = results + fallback
                    cache[key] = results
                else:
                    cache[key] = await _safe_search(raw_query)

        kind_rank = {"song": 0, "album": 1, "artist": 2}
        ordered_lookups = sorted(
            unique_lookups.items(), key=lambda item: kind_rank.get(item[0][0], 3)
        )
        await asyncio.gather(*(_lookup(k, raw) for k, raw in ordered_lookups))

        used_uris = {q.track.uri for q in questions if q.track is not None}
        mystery_uris = {
            q.track.uri
            for q in questions
            if q.track is not None
            and (q.spoiler_shield or q.category == RoundCategory.TOP_SONG_MYSTERY)
        }

        # Match song targets first, then album, then artist so mystery songs aren't spoiled.
        for q, target in unmatched:
            if target.kind != "song":
                continue
            candidates = cache.get(("song", target.query.strip().lower())) or []
            best = match_track(target.query, candidates, fallback_top_result=True)
            if best is not None:
                q.track = best
                used_uris.add(best.uri)
                if q.spoiler_shield or q.category == RoundCategory.TOP_SONG_MYSTERY:
                    mystery_uris.add(best.uri)
                if target.masked_subtitle is not None:
                    q.subtitle = target.masked_subtitle

        for q, target in unmatched:
            if target.kind != "album":
                continue
            candidates = cache.get(("album", target.query.strip().lower())) or []
            best = match_album_track(
                target.query,
                candidates,
                exclude_uris=used_uris,
                mystery_uris=mystery_uris,
                allow_excluded_fallback=True,
            )
            if best is not None:
                q.track = best
                used_uris.add(best.uri)

        for q, target in unmatched:
            if target.kind != "artist":
                continue
            candidates = cache.get(("artist", target.query.strip().lower())) or []
            best = match_artist_track(
                target.query,
                candidates,
                exclude_uris=used_uris,
                mystery_uris=mystery_uris,
                allow_excluded_fallback=True,
            )
            if best is not None:
                q.track = best
                used_uris.add(best.uri)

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
