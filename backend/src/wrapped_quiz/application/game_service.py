from __future__ import annotations

import secrets
import time
import uuid
from dataclasses import dataclass, field
from typing import Any

from wrapped_quiz.domain.entities import (
    GamePhase,
    PlayerAnswer,
    PlayerState,
    Question,
    QuestionKind,
    Quiz,
)
from wrapped_quiz.domain.scoring import ScoringEngine

PIN_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def _generate_pin() -> str:
    return "".join(secrets.choice(PIN_ALPHABET) for _ in range(6))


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
            elapsed_ms = int((time.monotonic() - self.question_started_monotonic) * 1000)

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


class GameManager:
    """In-memory coordinator for live game rooms."""

    # shortcut: single-process in-memory room registry; move to Redis pub/sub if scaling >1 worker
    def __init__(self) -> None:
        self._rooms: dict[str, GameRoom] = {}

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

    def get_room(self, pin: str) -> GameRoom | None:
        return self._rooms.get(pin.strip().upper())

    def close_room(self, pin: str) -> None:
        self._rooms.pop(pin.strip().upper(), None)
