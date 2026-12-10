from __future__ import annotations

from dataclasses import dataclass

from wrapped_quiz.domain.entities import (
    PlayerAnswer,
    PlayerState,
    Question,
    QuestionKind,
    ScoringConfig,
)


@dataclass(frozen=True)
class LeaderboardEntry:
    player_id: str
    nickname: str
    score: int
    rank: int
    previous_rank: int | None
    rank_delta: int
    streak: int
    connected: bool


class ScoringEngine:
    @staticmethod
    def score_answer(
        question: Question,
        config: ScoringConfig,
        option_index: int | None,
        numeric_value: float | None,
        elapsed_ms: int,
    ) -> tuple[bool, int]:
        timer_sec = question.timer_seconds or config.default_timer_seconds
        clamped_elapsed = max(0, elapsed_ms)
        multiplier = max(1, question.points_multiplier)

        if question.kind == QuestionKind.MULTIPLE_CHOICE:
            if option_index is None or option_index != question.correct_option_index:
                return False, 0
            points = config.base_points
            if config.speed_bonus_enabled and config.timer_enabled and timer_sec > 0:
                ratio = max(0.0, 1.0 - (clamped_elapsed / (timer_sec * 1000.0)))
                points += round(config.max_speed_bonus * ratio)
            return True, points * multiplier

        # NUMERIC_GUESS closest-guess scoring
        if numeric_value is None or question.correct_numeric_value is None:
            return False, 0

        truth = question.correct_numeric_value
        denom = max(abs(truth), 1.0)
        rel_error = abs(numeric_value - truth) / denom
        tol = config.numeric_tolerance_pct

        if rel_error > tol * 2.0:
            return False, 0

        if rel_error <= tol:
            proximity = 1.0 - (rel_error / tol) * 0.65
            points = round(config.base_points * proximity)
            if config.speed_bonus_enabled and config.timer_enabled and timer_sec > 0:
                ratio = max(0.0, 1.0 - (clamped_elapsed / (timer_sec * 1000.0)))
                points += round(config.max_speed_bonus * 0.5 * ratio)
            return True, max(1, points) * multiplier

        # Within 1x..2x tolerance: partial credit, counted as close guess
        far_ratio = 1.0 - ((rel_error - tol) / tol)
        points = round(config.base_points * 0.30 * max(0.0, far_ratio)) * multiplier
        return points > 0, points

    @staticmethod
    def apply_closest_bonus(
        question: Question,
        answers: list[PlayerAnswer],
        config: ScoringConfig,
    ) -> None:
        """Ensure the closest numeric guesser in the room gets at least partial recognition."""
        if (
            question.kind != QuestionKind.NUMERIC_GUESS
            or question.correct_numeric_value is None
            or not answers
        ):
            return

        valid = [a for a in answers if a.numeric_value is not None]
        if not valid:
            return

        truth = question.correct_numeric_value
        min_diff = min(abs((a.numeric_value or 0.0) - truth) for a in valid)
        closest_bonus = round(config.base_points * 0.15) * max(1, question.points_multiplier)
        for ans in valid:
            if abs((ans.numeric_value or 0.0) - truth) == min_diff:
                ans.points_awarded += closest_bonus
                ans.is_correct = True

    @staticmethod
    def compute_leaderboard(players: list[PlayerState]) -> list[LeaderboardEntry]:
        ordered = sorted(players, key=lambda p: (-p.score, p.nickname.lower()))
        entries: list[LeaderboardEntry] = []
        current_rank = 0
        last_score: int | None = None
        for idx, p in enumerate(ordered, start=1):
            if last_score is None or p.score < last_score:
                current_rank = idx
                last_score = p.score
            delta = (p.previous_rank - current_rank) if p.previous_rank is not None else 0
            entries.append(
                LeaderboardEntry(
                    player_id=p.id,
                    nickname=p.nickname,
                    score=p.score,
                    rank=current_rank,
                    previous_rank=p.previous_rank,
                    rank_delta=delta,
                    streak=p.streak,
                    connected=p.connected,
                )
            )
        return entries
