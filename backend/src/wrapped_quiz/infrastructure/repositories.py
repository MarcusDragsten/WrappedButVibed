from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from wrapped_quiz.domain.entities import (
    ProfileClue,
    ProfileDossier,
    Question,
    QuestionKind,
    Quiz,
    RoundCategory,
    ScoringConfig,
    TrackRef,
    WrappedSubmission,
)
from wrapped_quiz.infrastructure.db import (
    LiveGameRoomORM,
    QuestionORM,
    QuizORM,
    SubmissionORM,
)


def _ensure_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=UTC)


def _quiz_to_domain(row: QuizORM) -> Quiz:
    sc = row.scoring_json or {}
    return Quiz(
        id=row.id,
        host_id=row.host_id,
        title=row.title,
        intake_token=row.intake_token,
        wrapped_share_token=row.wrapped_share_token,
        submissions_open=row.submissions_open,
        scoring=ScoringConfig(
            speed_bonus_enabled=bool(sc.get("speed_bonus_enabled", True)),
            timer_enabled=bool(sc.get("timer_enabled", True)),
            default_timer_seconds=int(sc.get("default_timer_seconds", 30)),
            base_points=int(sc.get("base_points", 1000)),
            max_speed_bonus=int(sc.get("max_speed_bonus", 500)),
            numeric_tolerance_pct=float(sc.get("numeric_tolerance_pct", 0.25)),
        ),
        created_at=_ensure_utc(row.created_at),
        updated_at=_ensure_utc(row.updated_at),
    )


def _scoring_to_dict(sc: ScoringConfig) -> dict:
    return {
        "speed_bonus_enabled": sc.speed_bonus_enabled,
        "timer_enabled": sc.timer_enabled,
        "default_timer_seconds": sc.default_timer_seconds,
        "base_points": sc.base_points,
        "max_speed_bonus": sc.max_speed_bonus,
        "numeric_tolerance_pct": sc.numeric_tolerance_pct,
    }


def _sub_to_domain(row: SubmissionORM) -> WrappedSubmission:
    d = row.stats_json or {}
    return WrappedSubmission(
        id=row.id,
        quiz_id=row.quiz_id,
        nickname=row.nickname,
        submitted_at=_ensure_utc(row.submitted_at),
        top_songs=list(d.get("top_songs") or []),
        top_song_play_count=d.get("top_song_play_count"),
        top_artists=list(d.get("top_artists") or []),
        top_genres=list(d.get("top_genres") or []),
        genres_count=d.get("genres_count"),
        songs_count=d.get("songs_count"),
        artists_count=d.get("artists_count"),
        minutes_listened=d.get("minutes_listened"),
        top_album=d.get("top_album"),
        top_podcast=d.get("top_podcast"),
        intro_track=d.get("intro_track"),
        listening_age=d.get("listening_age"),
        sound_status=d.get("sound_status"),
        listening_place=d.get("listening_place"),
        year_as_book=d.get("year_as_book"),
        listening_power=d.get("listening_power"),
        top_artist_rank_pct=d.get("top_artist_rank_pct"),
        top_artist_global_fan_rank=d.get("top_artist_global_fan_rank"),
        audio_twin_location=d.get("audio_twin_location"),
        audio_twin_gift_song=d.get("audio_twin_gift_song"),
    )


def _sub_to_dict(sub: WrappedSubmission) -> dict:
    return {
        "top_songs": sub.top_songs,
        "top_song_play_count": sub.top_song_play_count,
        "top_artists": sub.top_artists,
        "top_genres": sub.top_genres,
        "genres_count": sub.genres_count,
        "songs_count": sub.songs_count,
        "artists_count": sub.artists_count,
        "minutes_listened": sub.minutes_listened,
        "top_album": sub.top_album,
        "top_podcast": sub.top_podcast,
        "intro_track": sub.intro_track,
        "listening_age": sub.listening_age,
        "sound_status": sub.sound_status,
        "listening_place": sub.listening_place,
        "year_as_book": sub.year_as_book,
        "listening_power": sub.listening_power,
        "top_artist_rank_pct": sub.top_artist_rank_pct,
        "top_artist_global_fan_rank": sub.top_artist_global_fan_rank,
        "audio_twin_location": sub.audio_twin_location,
        "audio_twin_gift_song": sub.audio_twin_gift_song,
    }


def _extra_to_domain(extra: dict | None) -> tuple[int, ProfileDossier | None]:
    if not extra:
        return 1, None
    multiplier = int(extra.get("points_multiplier", 1) or 1)
    raw_dossier = extra.get("profile_dossier")
    dossier: ProfileDossier | None = None
    if isinstance(raw_dossier, dict):
        clues = [
            ProfileClue(
                label=str(c["label"]),
                value=str(c["value"]),
                stage=int(c["stage"]),
            )
            for c in (raw_dossier.get("clues") or [])
            if isinstance(c, dict) and "label" in c and "value" in c and "stage" in c
        ]
        dossier = ProfileDossier(
            clues=clues,
            top_artist=raw_dossier.get("top_artist"),
            top_song=raw_dossier.get("top_song"),
            minutes_listened=raw_dossier.get("minutes_listened"),
            avatar_initial=raw_dossier.get("avatar_initial"),
        )
    return multiplier, dossier


def _extra_from_domain(q: Question) -> dict | None:
    if q.points_multiplier == 1 and q.profile_dossier is None:
        return None
    dossier_dict: dict | None = None
    if q.profile_dossier is not None:
        d = q.profile_dossier
        dossier_dict = {
            "clues": [
                {"label": c.label, "value": c.value, "stage": c.stage} for c in d.clues
            ],
            "top_artist": d.top_artist,
            "top_song": d.top_song,
            "minutes_listened": d.minutes_listened,
            "avatar_initial": d.avatar_initial,
        }
    return {
        "points_multiplier": q.points_multiplier,
        "profile_dossier": dossier_dict,
    }


def _question_to_domain(row: QuestionORM) -> Question:
    track: TrackRef | None = None
    if row.track_json:
        t = row.track_json
        track = TrackRef(
            uri=t["uri"],
            name=t["name"],
            artist=t["artist"],
            album_image_url=t.get("album_image_url"),
            start_ms=int(t.get("start_ms", 0)),
            external_url=t.get("external_url"),
            album_name=t.get("album_name"),
        )
    points_multiplier, profile_dossier = _extra_to_domain(row.extra_json)
    return Question(
        id=row.id,
        quiz_id=row.quiz_id,
        position=row.position,
        category=RoundCategory(row.category),
        kind=QuestionKind(row.kind),
        prompt=row.prompt,
        subtitle=row.subtitle,
        options=list(row.options_json or []),
        correct_option_index=row.correct_option_index,
        correct_numeric_value=row.correct_numeric_value,
        numeric_unit=row.numeric_unit,
        numeric_min=row.numeric_min,
        numeric_max=row.numeric_max,
        reveal_detail=row.reveal_detail,
        spoiler_shield=row.spoiler_shield,
        track=track,
        timer_seconds=row.timer_seconds,
        subject_nickname=row.subject_nickname,
        points_multiplier=points_multiplier,
        profile_dossier=profile_dossier,
    )


def _track_to_dict(track: TrackRef | None) -> dict | None:
    if track is None:
        return None
    return {
        "uri": track.uri,
        "name": track.name,
        "artist": track.artist,
        "album_image_url": track.album_image_url,
        "start_ms": track.start_ms,
        "external_url": track.external_url,
        "album_name": track.album_name,
    }


def _question_to_orm(q: Question) -> QuestionORM:
    return QuestionORM(
        id=q.id,
        quiz_id=q.quiz_id,
        position=q.position,
        category=q.category.value,
        kind=q.kind.value,
        prompt=q.prompt,
        subtitle=q.subtitle,
        options_json=q.options,
        correct_option_index=q.correct_option_index,
        correct_numeric_value=q.correct_numeric_value,
        numeric_unit=q.numeric_unit,
        numeric_min=q.numeric_min,
        numeric_max=q.numeric_max,
        reveal_detail=q.reveal_detail,
        spoiler_shield=q.spoiler_shield,
        track_json=_track_to_dict(q.track),
        timer_seconds=q.timer_seconds,
        subject_nickname=q.subject_nickname,
        extra_json=_extra_from_domain(q),
    )


class SqlQuizRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._s = session

    async def create(self, quiz: Quiz) -> Quiz:
        row = QuizORM(
            id=quiz.id,
            host_id=quiz.host_id,
            title=quiz.title,
            intake_token=quiz.intake_token,
            wrapped_share_token=quiz.wrapped_share_token,
            submissions_open=quiz.submissions_open,
            scoring_json=_scoring_to_dict(quiz.scoring),
            created_at=quiz.created_at,
            updated_at=quiz.updated_at,
        )
        self._s.add(row)
        await self._s.commit()
        return quiz

    async def get(self, quiz_id: str) -> Quiz | None:
        row = await self._s.get(QuizORM, quiz_id)
        return _quiz_to_domain(row) if row else None

    async def get_by_intake_token(self, token: str) -> Quiz | None:
        res = await self._s.execute(select(QuizORM).where(QuizORM.intake_token == token))
        row = res.scalar_one_or_none()
        return _quiz_to_domain(row) if row else None

    async def get_by_wrapped_share_token(self, token: str) -> Quiz | None:
        if not token:
            return None
        res = await self._s.execute(select(QuizORM).where(QuizORM.wrapped_share_token == token))
        row = res.scalar_one_or_none()
        return _quiz_to_domain(row) if row else None

    async def list_by_host(self, host_id: str) -> list[Quiz]:
        res = await self._s.execute(
            select(QuizORM)
            .where(QuizORM.host_id == host_id)
            .order_by(QuizORM.created_at.desc())
        )
        return [_quiz_to_domain(r) for r in res.scalars().all()]

    async def update(self, quiz: Quiz) -> Quiz:
        row = await self._s.get(QuizORM, quiz.id)
        if row is None:
            return quiz
        row.title = quiz.title
        row.wrapped_share_token = quiz.wrapped_share_token
        row.submissions_open = quiz.submissions_open
        row.scoring_json = _scoring_to_dict(quiz.scoring)
        row.updated_at = quiz.updated_at
        await self._s.commit()
        return quiz

    async def delete(self, quiz_id: str) -> None:
        await self._s.execute(
            delete(LiveGameRoomORM).where(LiveGameRoomORM.quiz_id == quiz_id)
        )
        await self._s.execute(delete(SubmissionORM).where(SubmissionORM.quiz_id == quiz_id))
        await self._s.execute(delete(QuestionORM).where(QuestionORM.quiz_id == quiz_id))
        await self._s.execute(delete(QuizORM).where(QuizORM.id == quiz_id))
        await self._s.commit()


class SqlSubmissionRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._s = session

    async def create(self, submission: WrappedSubmission) -> WrappedSubmission:
        self._s.add(
            SubmissionORM(
                id=submission.id,
                quiz_id=submission.quiz_id,
                nickname=submission.nickname,
                submitted_at=submission.submitted_at,
                stats_json=_sub_to_dict(submission),
            )
        )
        await self._s.commit()
        return submission

    async def create_many(self, submissions: list[WrappedSubmission]) -> list[WrappedSubmission]:
        for sub in submissions:
            self._s.add(
                SubmissionORM(
                    id=sub.id,
                    quiz_id=sub.quiz_id,
                    nickname=sub.nickname,
                    submitted_at=sub.submitted_at,
                    stats_json=_sub_to_dict(sub),
                )
            )
        await self._s.commit()
        return submissions

    async def get(self, submission_id: str) -> WrappedSubmission | None:
        row = await self._s.get(SubmissionORM, submission_id)
        return _sub_to_domain(row) if row else None

    async def list_by_quiz(self, quiz_id: str) -> list[WrappedSubmission]:
        res = await self._s.execute(
            select(SubmissionORM)
            .where(SubmissionORM.quiz_id == quiz_id)
            .order_by(SubmissionORM.submitted_at.asc())
        )
        return [_sub_to_domain(r) for r in res.scalars().all()]

    async def update(self, submission: WrappedSubmission) -> WrappedSubmission:
        row = await self._s.get(SubmissionORM, submission.id)
        if row is None:
            return submission
        row.nickname = submission.nickname
        row.stats_json = _sub_to_dict(submission)
        await self._s.commit()
        return submission

    async def delete_by_quiz(self, quiz_id: str) -> int:
        res = await self._s.execute(
            delete(SubmissionORM).where(SubmissionORM.quiz_id == quiz_id)
        )
        await self._s.commit()
        return res.rowcount or 0

    async def delete(self, submission_id: str) -> None:
        await self._s.execute(delete(SubmissionORM).where(SubmissionORM.id == submission_id))
        await self._s.commit()


class SqlQuestionRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._s = session

    async def list_by_quiz(self, quiz_id: str) -> list[Question]:
        res = await self._s.execute(
            select(QuestionORM)
            .where(QuestionORM.quiz_id == quiz_id)
            .order_by(QuestionORM.position.asc())
        )
        return [_question_to_domain(r) for r in res.scalars().all()]

    async def get(self, question_id: str) -> Question | None:
        row = await self._s.get(QuestionORM, question_id)
        return _question_to_domain(row) if row else None

    async def create(self, question: Question) -> Question:
        self._s.add(_question_to_orm(question))
        await self._s.commit()
        return question

    async def replace_all(self, quiz_id: str, questions: list[Question]) -> list[Question]:
        await self._s.execute(delete(QuestionORM).where(QuestionORM.quiz_id == quiz_id))
        for pos, q in enumerate(questions):
            q.position = pos
            self._s.add(_question_to_orm(q))
        await self._s.commit()
        return questions

    async def update(self, question: Question) -> Question:
        row = await self._s.get(QuestionORM, question.id)
        if row is None:
            return question
        row.position = question.position
        row.category = question.category.value
        row.kind = question.kind.value
        row.prompt = question.prompt
        row.subtitle = question.subtitle
        row.options_json = question.options
        row.correct_option_index = question.correct_option_index
        row.correct_numeric_value = question.correct_numeric_value
        row.numeric_unit = question.numeric_unit
        row.numeric_min = question.numeric_min
        row.numeric_max = question.numeric_max
        row.reveal_detail = question.reveal_detail
        row.spoiler_shield = question.spoiler_shield
        row.track_json = _track_to_dict(question.track)
        row.timer_seconds = question.timer_seconds
        row.subject_nickname = question.subject_nickname
        row.extra_json = _extra_from_domain(question)
        await self._s.commit()
        return question

    async def delete(self, question_id: str) -> None:
        await self._s.execute(delete(QuestionORM).where(QuestionORM.id == question_id))
        await self._s.commit()

    async def reorder(self, quiz_id: str, ordered_ids: list[str]) -> list[Question]:
        res = await self._s.execute(
            select(QuestionORM).where(QuestionORM.quiz_id == quiz_id)
        )
        rows = {r.id: r for r in res.scalars().all()}
        pos = 0
        for qid in ordered_ids:
            if qid in rows:
                rows[qid].position = pos
                pos += 1
        for qid, row in rows.items():
            if qid not in ordered_ids:
                row.position = pos
                pos += 1
        await self._s.commit()
        return await self.list_by_quiz(quiz_id)


class SqlLiveGameRoomRepository:
    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._session_factory = session_factory

    async def upsert(
        self,
        *,
        pin: str,
        quiz_id: str,
        host_id: str,
        state_json: dict[str, Any],
        expires_at: datetime,
    ) -> None:
        now = datetime.now(UTC)
        clean_pin = pin.strip().upper()
        async with self._session_factory() as session:
            row = await session.get(LiveGameRoomORM, clean_pin)
            if row is None:
                session.add(
                    LiveGameRoomORM(
                        pin=clean_pin,
                        quiz_id=quiz_id,
                        host_id=host_id,
                        state_json=state_json,
                        created_at=now,
                        updated_at=now,
                        expires_at=expires_at,
                    )
                )
            else:
                row.quiz_id = quiz_id
                row.host_id = host_id
                row.state_json = state_json
                row.updated_at = now
                row.expires_at = expires_at
            await session.commit()

    async def get(self, pin: str, *, now: datetime | None = None) -> dict[str, Any] | None:
        cutoff = now or datetime.now(UTC)
        clean_pin = pin.strip().upper()
        async with self._session_factory() as session:
            row = await session.get(LiveGameRoomORM, clean_pin)
            if row is None:
                return None
            if _ensure_utc(row.expires_at) <= cutoff:
                await session.execute(
                    delete(LiveGameRoomORM).where(LiveGameRoomORM.pin == clean_pin)
                )
                await session.commit()
                return None
            return dict(row.state_json) if isinstance(row.state_json, dict) else None

    async def list_active(self, *, now: datetime | None = None) -> list[dict[str, Any]]:
        cutoff = now or datetime.now(UTC)
        async with self._session_factory() as session:
            res = await session.execute(
                select(LiveGameRoomORM).where(LiveGameRoomORM.expires_at > cutoff)
            )
            return [
                dict(row.state_json)
                for row in res.scalars().all()
                if isinstance(row.state_json, dict)
            ]

    async def delete(self, pin: str) -> None:
        clean_pin = pin.strip().upper()
        async with self._session_factory() as session:
            await session.execute(
                delete(LiveGameRoomORM).where(LiveGameRoomORM.pin == clean_pin)
            )
            await session.commit()

    async def delete_by_quiz(self, quiz_id: str) -> None:
        async with self._session_factory() as session:
            await session.execute(
                delete(LiveGameRoomORM).where(LiveGameRoomORM.quiz_id == quiz_id)
            )
            await session.commit()

    async def delete_by_host(self, host_id: str) -> None:
        async with self._session_factory() as session:
            await session.execute(
                delete(LiveGameRoomORM).where(LiveGameRoomORM.host_id == host_id)
            )
            await session.commit()

    async def prune_expired(self, *, now: datetime | None = None) -> int:
        cutoff = now or datetime.now(UTC)
        async with self._session_factory() as session:
            res = await session.execute(
                delete(LiveGameRoomORM).where(LiveGameRoomORM.expires_at <= cutoff)
            )
            await session.commit()
            return res.rowcount or 0
