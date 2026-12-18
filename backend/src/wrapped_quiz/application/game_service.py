from __future__ import annotations

import asyncio
import logging
import secrets
import time
import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any

from wrapped_quiz.domain.entities import (
    GamePhase,
    PlayerAnswer,
    PlayerState,
    ProfileClue,
    ProfileDossier,
    Question,
    QuestionKind,
    Quiz,
    RoundCategory,
    ScoringConfig,
    TrackRef,
)
from wrapped_quiz.domain.ports import LiveGameRoomRepository
from wrapped_quiz.domain.scoring import ScoringEngine

logger = logging.getLogger(__name__)

PIN_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
ROOM_TTL = timedelta(hours=24)


def _generate_pin() -> str:
    return "".join(secrets.choice(PIN_ALPHABET) for _ in range(6))


def _parse_datetime(raw: Any) -> datetime:
    if isinstance(raw, str):
        dt = datetime.fromisoformat(raw)
        return dt if dt.tzinfo is not None else dt.replace(tzinfo=UTC)
    return datetime.now(UTC)


def _quiz_to_snapshot(quiz: Quiz) -> dict[str, Any]:
    sc = quiz.scoring
    return {
        "id": quiz.id,
        "host_id": quiz.host_id,
        "title": quiz.title,
        "intake_token": quiz.intake_token,
        "wrapped_share_token": quiz.wrapped_share_token,
        "submissions_open": quiz.submissions_open,
        "scoring": {
            "speed_bonus_enabled": sc.speed_bonus_enabled,
            "timer_enabled": sc.timer_enabled,
            "default_timer_seconds": sc.default_timer_seconds,
            "base_points": sc.base_points,
            "max_speed_bonus": sc.max_speed_bonus,
            "numeric_tolerance_pct": sc.numeric_tolerance_pct,
        },
        "created_at": quiz.created_at.isoformat(),
        "updated_at": quiz.updated_at.isoformat(),
    }


def _quiz_from_snapshot(data: dict[str, Any]) -> Quiz:
    sc = data.get("scoring") or {}
    return Quiz(
        id=str(data["id"]),
        host_id=str(data["host_id"]),
        title=str(data["title"]),
        intake_token=str(data["intake_token"]),
        wrapped_share_token=data.get("wrapped_share_token"),
        submissions_open=bool(data.get("submissions_open", True)),
        scoring=ScoringConfig(
            speed_bonus_enabled=bool(sc.get("speed_bonus_enabled", True)),
            timer_enabled=bool(sc.get("timer_enabled", True)),
            default_timer_seconds=int(sc.get("default_timer_seconds", 30)),
            base_points=int(sc.get("base_points", 1000)),
            max_speed_bonus=int(sc.get("max_speed_bonus", 500)),
            numeric_tolerance_pct=float(sc.get("numeric_tolerance_pct", 0.25)),
        ),
        created_at=_parse_datetime(data.get("created_at")),
        updated_at=_parse_datetime(data.get("updated_at")),
    )


def _question_to_snapshot(q: Question) -> dict[str, Any]:
    track_data = (
        {
            "uri": q.track.uri,
            "name": q.track.name,
            "artist": q.track.artist,
            "album_image_url": q.track.album_image_url,
            "start_ms": q.track.start_ms,
            "external_url": q.track.external_url,
            "album_name": q.track.album_name,
        }
        if q.track is not None
        else None
    )
    dossier_data = (
        {
            "clues": [
                {"label": c.label, "value": c.value, "stage": c.stage}
                for c in q.profile_dossier.clues
            ],
            "top_artist": q.profile_dossier.top_artist,
            "top_song": q.profile_dossier.top_song,
            "minutes_listened": q.profile_dossier.minutes_listened,
            "avatar_initial": q.profile_dossier.avatar_initial,
        }
        if q.profile_dossier is not None
        else None
    )
    return {
        "id": q.id,
        "quiz_id": q.quiz_id,
        "position": q.position,
        "category": q.category.value,
        "kind": q.kind.value,
        "prompt": q.prompt,
        "options": list(q.options),
        "correct_option_index": q.correct_option_index,
        "correct_numeric_value": q.correct_numeric_value,
        "numeric_unit": q.numeric_unit,
        "numeric_min": q.numeric_min,
        "numeric_max": q.numeric_max,
        "subtitle": q.subtitle,
        "reveal_detail": q.reveal_detail,
        "spoiler_shield": q.spoiler_shield,
        "track": track_data,
        "timer_seconds": q.timer_seconds,
        "subject_nickname": q.subject_nickname,
        "points_multiplier": q.points_multiplier,
        "profile_dossier": dossier_data,
    }


def _question_from_snapshot(data: dict[str, Any]) -> Question:
    raw_track = data.get("track")
    track = (
        TrackRef(
            uri=str(raw_track["uri"]),
            name=str(raw_track["name"]),
            artist=str(raw_track["artist"]),
            album_image_url=raw_track.get("album_image_url"),
            start_ms=int(raw_track.get("start_ms", 0)),
            external_url=raw_track.get("external_url"),
            album_name=raw_track.get("album_name"),
        )
        if isinstance(raw_track, dict)
        else None
    )
    raw_dossier = data.get("profile_dossier")
    dossier = (
        ProfileDossier(
            clues=[
                ProfileClue(
                    label=str(c["label"]),
                    value=str(c["value"]),
                    stage=int(c["stage"]),
                )
                for c in (raw_dossier.get("clues") or [])
            ],
            top_artist=raw_dossier.get("top_artist"),
            top_song=raw_dossier.get("top_song"),
            minutes_listened=raw_dossier.get("minutes_listened"),
            avatar_initial=raw_dossier.get("avatar_initial"),
        )
        if isinstance(raw_dossier, dict)
        else None
    )
    return Question(
        id=str(data["id"]),
        quiz_id=str(data["quiz_id"]),
        position=int(data.get("position", 0)),
        category=RoundCategory(data["category"]),
        kind=QuestionKind(data["kind"]),
        prompt=str(data["prompt"]),
        options=[str(opt) for opt in (data.get("options") or [])],
        correct_option_index=data.get("correct_option_index"),
        correct_numeric_value=data.get("correct_numeric_value"),
        numeric_unit=data.get("numeric_unit"),
        numeric_min=data.get("numeric_min"),
        numeric_max=data.get("numeric_max"),
        subtitle=data.get("subtitle"),
        reveal_detail=data.get("reveal_detail"),
        spoiler_shield=bool(data.get("spoiler_shield", False)),
        track=track,
        timer_seconds=data.get("timer_seconds"),
        subject_nickname=data.get("subject_nickname"),
        points_multiplier=int(data.get("points_multiplier", 1)),
        profile_dossier=dossier,
    )


def _serialize_track(question: Question, *, revealed: bool) -> dict[str, Any] | None:
    if question.track is None:
        return None
    if question.spoiler_shield and not revealed:
        # Host SDK needs URI + start_ms to play audio, while keeping title/artist/art hidden
        return {
            "uri": question.track.uri,
            "start_ms": question.track.start_ms,
            "masked": True,
            "name": None,
            "artist": None,
            "album_image_url": None,
            "external_url": question.track.external_url,
        }
    return {
        "uri": question.track.uri,
        "start_ms": question.track.start_ms,
        "masked": False,
        "name": question.track.name,
        "artist": question.track.artist,
        "album_image_url": question.track.album_image_url,
        "external_url": question.track.external_url,
    }


def _serialize_profile_dossier(question: Question, *, revealed: bool) -> dict[str, Any] | None:
    dossier = question.profile_dossier
    if dossier is None:
        return None
    data: dict[str, Any] = {
        "clues": [
            {"label": c.label, "value": c.value, "stage": c.stage} for c in dossier.clues
        ],
        "minutes_listened": dossier.minutes_listened,
    }
    if revealed:
        data["top_artist"] = dossier.top_artist
        data["top_song"] = dossier.top_song
        data["avatar_initial"] = dossier.avatar_initial
    return data


@dataclass
class GameRoom:
    pin: str
    quiz: Quiz
    questions: list[Question]
    host_token: str
    phase: GamePhase = GamePhase.LOBBY
    current_index: int = -1
    question_started_monotonic: float | None = None
    question_started_epoch_ms: int | None = None
    manual_clue_stage: int = 1
    players: dict[str, PlayerState] = field(default_factory=dict)
    answers_by_question: dict[str, dict[str, PlayerAnswer]] = field(default_factory=dict)

    @property
    def current_question(self) -> Question | None:
        if 0 <= self.current_index < len(self.questions):
            return self.questions[self.current_index]
        return None

    def join_player(
        self, nickname: str, reconnect_token: str | None = None
    ) -> PlayerState:
        if reconnect_token:
            for existing in self.players.values():
                if secrets.compare_digest(existing.reconnect_token, reconnect_token):
                    existing.connected = True
                    return existing

        if self.phase == GamePhase.PODIUM:
            raise ValueError("This game has already finished.")

        clean = nickname.strip()
        if not clean or len(clean) > 24:
            raise ValueError("Nickname must be 1 to 24 characters.")

        lower_names = {p.nickname.lower() for p in self.players.values()}
        if clean.lower() in lower_names:
            raise ValueError("That nickname is already taken in this room.")

        player = PlayerState(
            id=str(uuid.uuid4()),
            nickname=clean,
            reconnect_token=secrets.token_urlsafe(24),
            connected=True,
        )
        self.players[player.id] = player
        return player

    def set_connected(self, player_id: str, connected: bool) -> None:
        if player_id in self.players:
            self.players[player_id].connected = connected

    def advance_phase(self) -> GamePhase:
        if not self.questions:
            raise ValueError("Quiz has no questions.")

        if self.phase == GamePhase.LOBBY:
            self.current_index = 0
            self.phase = GamePhase.QUESTION_INTRO
            return self.phase

        if self.phase == GamePhase.QUESTION_INTRO:
            self._start_active_question()
            return self.phase

        if self.phase == GamePhase.QUESTION_ACTIVE:
            self._finalize_question()
            self.phase = GamePhase.QUESTION_REVEAL
            return self.phase

        if self.phase == GamePhase.QUESTION_REVEAL:
            if self.current_index >= len(self.questions) - 1:
                self.phase = GamePhase.PODIUM
            else:
                self.phase = GamePhase.LEADERBOARD
            return self.phase

        if self.phase == GamePhase.LEADERBOARD:
            self.current_index += 1
            if self.current_index >= len(self.questions):
                self.phase = GamePhase.PODIUM
            else:
                self.phase = GamePhase.QUESTION_INTRO
            return self.phase

        return self.phase

    def _start_active_question(self) -> None:
        q = self.current_question
        if q is None:
            raise ValueError("No active question.")
        self.phase = GamePhase.QUESTION_ACTIVE
        self.question_started_monotonic = time.monotonic()
        self.question_started_epoch_ms = int(time.time() * 1000)
        self.manual_clue_stage = 1
        self.answers_by_question.setdefault(q.id, {})

    def reveal_next_clue(self) -> int:
        if self.phase != GamePhase.QUESTION_ACTIVE:
            raise ValueError("Clues can only be revealed during an active question.")
        q = self.current_question
        if q is None or q.profile_dossier is None:
            raise ValueError("Current question has no progressive clues.")
        if self.manual_clue_stage < 3:
            self.manual_clue_stage += 1
        return self.manual_clue_stage

    def submit_answer(
        self,
        player_id: str,
        option_index: int | None = None,
        numeric_value: float | None = None,
    ) -> PlayerAnswer:
        if self.phase != GamePhase.QUESTION_ACTIVE:
            raise ValueError("Answers are only accepted during an active question.")
        if player_id not in self.players:
            raise ValueError("Unknown player.")
        q = self.current_question
        if q is None:
            raise ValueError("No active question.")

        q_answers = self.answers_by_question.setdefault(q.id, {})
        if player_id in q_answers:
            raise ValueError("Answer already locked in for this question.")

        if q.kind == QuestionKind.MULTIPLE_CHOICE:
            if option_index is None or not (0 <= option_index < len(q.options)):
                raise ValueError("Invalid answer option.")
        else:
            if numeric_value is None:
                raise ValueError("Numeric guess is required.")

        elapsed_ms = 0
        if self.question_started_monotonic is not None:
            elapsed_ms = max(0, int((time.monotonic() - self.question_started_monotonic) * 1000))
        elif self.question_started_epoch_ms is not None:
            elapsed_ms = max(0, int(time.time() * 1000) - self.question_started_epoch_ms)

        timer_sec = q.timer_seconds or self.quiz.scoring.default_timer_seconds
        if self.quiz.scoring.timer_enabled and elapsed_ms > (timer_sec * 1000 + 1500):
            raise ValueError("Time is up for this question.")

        is_correct, points = ScoringEngine.score_answer(
            question=q,
            config=self.quiz.scoring,
            option_index=option_index,
            numeric_value=numeric_value,
            elapsed_ms=elapsed_ms,
        )
        answer = PlayerAnswer(
            player_id=player_id,
            question_id=q.id,
            option_index=option_index,
            numeric_value=numeric_value,
            elapsed_ms=elapsed_ms,
            points_awarded=points,
            is_correct=is_correct,
        )
        q_answers[player_id] = answer
        return answer

    def _finalize_question(self) -> None:
        q = self.current_question
        if q is None:
            return
        # Snapshot previous ranks before adding points
        prev_board = ScoringEngine.compute_leaderboard(list(self.players.values()))
        for entry in prev_board:
            self.players[entry.player_id].previous_rank = entry.rank

        q_answers = self.answers_by_question.get(q.id, {})
        if q.kind == QuestionKind.NUMERIC_GUESS:
            ScoringEngine.apply_closest_bonus(q, list(q_answers.values()), self.quiz.scoring)

        for player in self.players.values():
            ans = q_answers.get(player.id)
            if ans and ans.is_correct:
                player.score += ans.points_awarded
                player.streak += 1
            else:
                player.streak = 0

    def build_state_payload(
        self, *, for_host: bool, player_id: str | None = None
    ) -> dict[str, Any]:
        q = self.current_question
        revealed = self.phase in (
            GamePhase.QUESTION_REVEAL,
            GamePhase.LEADERBOARD,
            GamePhase.PODIUM,
        )
        board = ScoringEngine.compute_leaderboard(list(self.players.values()))

        question_payload: dict[str, Any] | None = None
        if q is not None and self.phase != GamePhase.LOBBY:
            timer_sec = q.timer_seconds or self.quiz.scoring.default_timer_seconds
            q_answers = self.answers_by_question.get(q.id, {})
            question_payload = {
                "id": q.id,
                "index": self.current_index,
                "total": len(self.questions),
                "category": q.category.value,
                "kind": q.kind.value,
                "prompt": q.prompt,
                "subtitle": q.subtitle,
                "options": q.options,
                "numeric_unit": q.numeric_unit,
                "numeric_min": q.numeric_min,
                "numeric_max": q.numeric_max,
                "spoiler_shield": q.spoiler_shield,
                "points_multiplier": q.points_multiplier,
                "profile_dossier": _serialize_profile_dossier(q, revealed=revealed),
                "unlocked_clue_stage": (
                    (3 if revealed else self.manual_clue_stage)
                    if q.profile_dossier is not None
                    else None
                ),
                "timer_enabled": self.quiz.scoring.timer_enabled,
                "timer_seconds": timer_sec,
                "started_at_ms": self.question_started_epoch_ms,
                "answered_count": len(q_answers),
                # Anti-spoiler: track only sent to host (masked while active) or to all after reveal
                "track": _serialize_track(q, revealed=revealed)
                if (for_host or revealed)
                else None,
            }
            if revealed:
                question_payload["correct_option_index"] = q.correct_option_index
                question_payload["correct_numeric_value"] = q.correct_numeric_value
                question_payload["reveal_detail"] = q.reveal_detail
                if q.kind == QuestionKind.MULTIPLE_CHOICE:
                    counts = [0] * len(q.options)
                    for ans in q_answers.values():
                        if ans.option_index is not None and 0 <= ans.option_index < len(counts):
                            counts[ans.option_index] += 1
                    question_payload["option_counts"] = counts
                else:
                    guesses = [
                        {
                            "nickname": self.players[a.player_id].nickname,
                            "value": a.numeric_value,
                            "points": a.points_awarded,
                        }
                        for a in q_answers.values()
                        if a.player_id in self.players and a.numeric_value is not None
                    ]
                    truth = q.correct_numeric_value or 0.0
                    guesses.sort(key=lambda g: abs((g["value"] or 0.0) - truth))
                    question_payload["numeric_guesses"] = guesses[:8]

        payload: dict[str, Any] = {
            "type": "state",
            "pin": self.pin,
            "quiz_id": self.quiz.id,
            "quiz_title": self.quiz.title,
            "phase": self.phase.value,
            "question_index": self.current_index,
            "total_questions": len(self.questions),
            "player_count": len(self.players),
            "players": [
                {
                    "id": p.id,
                    "nickname": p.nickname,
                    "score": p.score,
                    "connected": p.connected,
                }
                for p in self.players.values()
            ],
            "question": question_payload,
            "leaderboard": [
                {
                    "player_id": e.player_id,
                    "nickname": e.nickname,
                    "score": e.score,
                    "rank": e.rank,
                    "previous_rank": e.previous_rank,
                    "rank_delta": e.rank_delta,
                    "streak": e.streak,
                    "connected": e.connected,
                }
                for e in board
            ],
        }

        if player_id and player_id in self.players:
            me = self.players[player_id]
            my_entry = next((e for e in board if e.player_id == player_id), None)
            my_answer = (
                self.answers_by_question.get(q.id, {}).get(player_id) if q else None
            )
            payload["me"] = {
                "id": me.id,
                "nickname": me.nickname,
                "score": me.score,
                "rank": my_entry.rank if my_entry else None,
                "rank_delta": my_entry.rank_delta if my_entry else 0,
                "streak": me.streak,
                "has_answered": my_answer is not None,
                "last_answer": (
                    {
                        "option_index": my_answer.option_index,
                        "numeric_value": my_answer.numeric_value,
                        "is_correct": my_answer.is_correct,
                        "points_awarded": my_answer.points_awarded,
                    }
                    if (my_answer is not None and revealed)
                    else None
                ),
            }
        return payload

    def to_snapshot(self) -> dict[str, Any]:
        return {
            "pin": self.pin,
            "host_token": self.host_token,
            "phase": self.phase.value,
            "current_index": self.current_index,
            "question_started_epoch_ms": self.question_started_epoch_ms,
            "manual_clue_stage": self.manual_clue_stage,
            "quiz": _quiz_to_snapshot(self.quiz),
            "questions": [_question_to_snapshot(q) for q in self.questions],
            "players": [
                {
                    "id": p.id,
                    "nickname": p.nickname,
                    "reconnect_token": p.reconnect_token,
                    "score": p.score,
                    "previous_rank": p.previous_rank,
                    "streak": p.streak,
                }
                for p in self.players.values()
            ],
            "answers_by_question": {
                qid: {
                    pid: {
                        "player_id": ans.player_id,
                        "question_id": ans.question_id,
                        "option_index": ans.option_index,
                        "numeric_value": ans.numeric_value,
                        "elapsed_ms": ans.elapsed_ms,
                        "points_awarded": ans.points_awarded,
                        "is_correct": ans.is_correct,
                    }
                    for pid, ans in q_answers.items()
                }
                for qid, q_answers in self.answers_by_question.items()
            },
        }

    @classmethod
    def from_snapshot(cls, data: dict[str, Any]) -> GameRoom:
        players: dict[str, PlayerState] = {}
        for raw_p in data.get("players") or []:
            p = PlayerState(
                id=str(raw_p["id"]),
                nickname=str(raw_p["nickname"]),
                reconnect_token=str(raw_p["reconnect_token"]),
                score=int(raw_p.get("score", 0)),
                previous_rank=raw_p.get("previous_rank"),
                streak=int(raw_p.get("streak", 0)),
                connected=False,
            )
            players[p.id] = p

        answers_by_question: dict[str, dict[str, PlayerAnswer]] = {}
        for qid, raw_q_answers in (data.get("answers_by_question") or {}).items():
            q_map: dict[str, PlayerAnswer] = {}
            for pid, raw_ans in (raw_q_answers or {}).items():
                q_map[str(pid)] = PlayerAnswer(
                    player_id=str(raw_ans["player_id"]),
                    question_id=str(raw_ans["question_id"]),
                    option_index=raw_ans.get("option_index"),
                    numeric_value=raw_ans.get("numeric_value"),
                    elapsed_ms=int(raw_ans.get("elapsed_ms", 0)),
                    points_awarded=int(raw_ans.get("points_awarded", 0)),
                    is_correct=bool(raw_ans.get("is_correct", False)),
                )
            answers_by_question[str(qid)] = q_map

        epoch_ms = data.get("question_started_epoch_ms")
        return cls(
            pin=str(data["pin"]).strip().upper(),
            quiz=_quiz_from_snapshot(data["quiz"]),
            questions=[_question_from_snapshot(q) for q in (data.get("questions") or [])],
            host_token=str(data["host_token"]),
            phase=GamePhase(data.get("phase", GamePhase.LOBBY.value)),
            current_index=int(data.get("current_index", -1)),
            question_started_monotonic=None,
            question_started_epoch_ms=int(epoch_ms) if epoch_ms is not None else None,
            manual_clue_stage=int(data.get("manual_clue_stage", 1)),
            players=players,
            answers_by_question=answers_by_question,
        )


class GameManager:
    """Coordinator for live game rooms with optional database persistence."""

    # shortcut: single-process cache backed by DB snapshots; add Redis pub/sub for >1 worker
    def __init__(
        self,
        repository: LiveGameRoomRepository | None = None,
        *,
        room_ttl: timedelta = ROOM_TTL,
    ) -> None:
        self._rooms: dict[str, GameRoom] = {}
        self._locks: dict[str, asyncio.Lock] = {}
        self._repo = repository
        self._room_ttl = room_ttl

    def _lock_for(self, pin: str) -> asyncio.Lock:
        key = pin.strip().upper()
        lock = self._locks.get(key)
        if lock is None:
            lock = asyncio.Lock()
            self._locks[key] = lock
        return lock

    def create_room(self, quiz: Quiz, questions: list[Question]) -> GameRoom:
        if not questions:
            raise ValueError("Add or generate at least one question before hosting.")
        pin = _generate_pin()
        while pin in self._rooms:
            pin = _generate_pin()
        room = GameRoom(
            pin=pin,
            quiz=quiz,
            questions=list(questions),
            host_token=secrets.token_urlsafe(24),
        )
        self._rooms[pin] = room
        return room

    async def create_and_save_room(self, quiz: Quiz, questions: list[Question]) -> GameRoom:
        if not questions:
            raise ValueError("Add or generate at least one question before hosting.")
        pin = _generate_pin()
        while pin in self._rooms or (
            self._repo is not None and await self._repo.get(pin) is not None
        ):
            pin = _generate_pin()
        room = GameRoom(
            pin=pin,
            quiz=quiz,
            questions=list(questions),
            host_token=secrets.token_urlsafe(24),
        )
        self._rooms[pin] = room
        await self.save_room(room)
        return room

    def get_room(self, pin: str) -> GameRoom | None:
        return self._rooms.get(pin.strip().upper())

    async def load_room(self, pin: str) -> GameRoom | None:
        key = pin.strip().upper()
        room = self._rooms.get(key)
        if room is not None or self._repo is None:
            return room
        async with self._lock_for(key):
            room = self._rooms.get(key)
            if room is not None:
                return room
            snapshot = await self._repo.get(key)
            if snapshot is None:
                return None
            try:
                room = GameRoom.from_snapshot(snapshot)
            except (KeyError, TypeError, ValueError):
                logger.warning("Ignoring corrupt persisted game room snapshot for PIN %s", key)
                return None
            self._rooms[room.pin] = room
            return room

    async def warm_load(self) -> int:
        if self._repo is None:
            return 0
        await self._repo.prune_expired()
        snapshots = await self._repo.list_active()
        loaded = 0
        for snapshot in snapshots:
            try:
                room = GameRoom.from_snapshot(snapshot)
            except (KeyError, TypeError, ValueError):
                logger.warning("Skipping corrupt persisted game room snapshot during startup")
                continue
            if room.pin not in self._rooms:
                self._rooms[room.pin] = room
                loaded += 1
        return loaded

    async def save_room(self, room: GameRoom) -> None:
        if self._repo is None:
            return
        key = room.pin.strip().upper()
        async with self._lock_for(key):
            if self._rooms.get(key) is not room:
                return
            snapshot = room.to_snapshot()
            expires_at = datetime.now(UTC) + self._room_ttl
            await self._repo.upsert(
                pin=room.pin,
                quiz_id=room.quiz.id,
                host_id=room.quiz.host_id,
                state_json=snapshot,
                expires_at=expires_at,
            )

    def close_room(self, pin: str) -> None:
        self._rooms.pop(pin.strip().upper(), None)

    async def delete_room(self, pin: str) -> None:
        key = pin.strip().upper()
        lock = self._lock_for(key)
        async with lock:
            self._rooms.pop(key, None)
            if self._repo is not None:
                await self._repo.delete(key)
        if key not in self._rooms and not lock.locked():
            self._locks.pop(key, None)

    async def delete_rooms_for_quiz(self, quiz_id: str) -> None:
        pins = [pin for pin, room in list(self._rooms.items()) if room.quiz.id == quiz_id]
        for pin in pins:
            lock = self._lock_for(pin)
            async with lock:
                room = self._rooms.get(pin)
                if room is not None and room.quiz.id == quiz_id:
                    self._rooms.pop(pin, None)
            if pin not in self._rooms and not lock.locked():
                self._locks.pop(pin, None)
        if self._repo is not None:
            await self._repo.delete_by_quiz(quiz_id)

    async def delete_rooms_for_host(self, host_id: str) -> None:
        pins = [pin for pin, room in list(self._rooms.items()) if room.quiz.host_id == host_id]
        for pin in pins:
            lock = self._lock_for(pin)
            async with lock:
                room = self._rooms.get(pin)
                if room is not None and room.quiz.host_id == host_id:
                    self._rooms.pop(pin, None)
            if pin not in self._rooms and not lock.locked():
                self._locks.pop(pin, None)
        if self._repo is not None:
            await self._repo.delete_by_host(host_id)
