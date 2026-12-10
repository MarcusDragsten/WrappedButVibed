from __future__ import annotations

import random
from pathlib import Path

import pytest
from sqlalchemy import inspect, text

from wrapped_quiz.application.game_service import GameRoom
from wrapped_quiz.domain.entities import (
    PlayerAnswer,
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
from wrapped_quiz.domain.profile_dossier import (
    build_mystery_profile_rounds,
    target_boss_round_count,
)
from wrapped_quiz.domain.quiz_generator import (
    QuizGenerator,
    SongTarget,
    _match_artist_track,
    _match_track,
)
from wrapped_quiz.domain.scoring import ScoringEngine
from wrapped_quiz.infrastructure.db import Database
from wrapped_quiz.infrastructure.repositories import SqlQuestionRepository, SqlQuizRepository


def _rich_submissions(count: int = 6) -> list[WrappedSubmission]:
    return [
        WrappedSubmission(
            id=f"s{i}",
            quiz_id="q1",
            nickname=f"Player {i}",
            top_songs=[f"Hit {i} #1", f"Deep Cut {i} #2", f"B-Side {i} #3"],
            top_artists=[f"Star {i} #1", f"Indie {i} #2", f"Band {i} #3"],
            top_genres=[f"Genre {i}", "Synthpop"],
            genres_count=15 + i * 3,
            songs_count=400 + i * 50,
            artists_count=120 + i * 20,
            minutes_listened=25000 + i * 7500,
            listening_age=21 + i * 4,
            sound_status="Married" if i % 2 == 0 else "Love Triangle",
            listening_place=f"City {i}",
            year_as_book=f"Chronicles of {i}",
            top_podcast=f"Pod {i}",
            audio_twin_location=f"TwinTown {i}",
            listening_power=700 + i * 40,
            top_artist_global_fan_rank=100 + i * 25,
        )
        for i in range(count)
    ]


@pytest.mark.asyncio
async def test_create_tables_idempotently_migrates_legacy_questions_without_extra_json(
    tmp_path: Path,
) -> None:
    db_file = tmp_path / "legacy_wrapped.db"
    db = Database(f"sqlite+aiosqlite:///{db_file}")

    # Simulate an existing production DB created BEFORE extra_json was introduced
    async with db.engine.begin() as conn:
        await conn.execute(
            text(
                """
                CREATE TABLE quizzes (
                    id VARCHAR(64) PRIMARY KEY,
                    host_id VARCHAR(128) NOT NULL,
                    title VARCHAR(160) NOT NULL,
                    intake_token VARCHAR(64) NOT NULL UNIQUE,
                    submissions_open BOOLEAN NOT NULL DEFAULT 1,
                    scoring_json JSON NOT NULL,
                    created_at DATETIME NOT NULL,
                    updated_at DATETIME NOT NULL
                )
                """
            )
        )
        await conn.execute(
            text(
                """
                CREATE TABLE questions (
                    id VARCHAR(64) PRIMARY KEY,
                    quiz_id VARCHAR(64) NOT NULL,
                    position INTEGER NOT NULL,
                    category VARCHAR(48) NOT NULL,
                    kind VARCHAR(32) NOT NULL,
                    prompt TEXT NOT NULL,
                    subtitle TEXT,
                    options_json JSON NOT NULL,
                    correct_option_index INTEGER,
                    correct_numeric_value FLOAT,
                    numeric_unit VARCHAR(40),
                    numeric_min FLOAT,
                    numeric_max FLOAT,
                    reveal_detail TEXT,
                    spoiler_shield BOOLEAN NOT NULL DEFAULT 1,
                    track_json JSON,
                    timer_seconds INTEGER,
                    subject_nickname VARCHAR(80)
                )
                """
            )
        )
        await conn.execute(
            text(
                """
                INSERT INTO quizzes (
                    id, host_id, title, intake_token, submissions_open,
                    scoring_json, created_at, updated_at
                )
                VALUES (
                    'legacy-quiz', 'host1', 'Legacy Quiz', 'tok123', 1,
                    '{}', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
                )
                """
            )
        )
        await conn.execute(
            text(
                """
                INSERT INTO questions (
                    id, quiz_id, position, category, kind, prompt,
                    options_json, correct_option_index, spoiler_shield
                )
                VALUES (
                    'legacy-q1', 'legacy-quiz', 0, 'top_artist', 'multiple_choice',
                    'Legacy prompt?', '["Alice", "Bob"]', 0, 1
                )
                """
            )
        )

    # Run create_tables twice to confirm additive migration is safe and idempotent
    await db.create_tables()
    await db.create_tables()

    async with db.engine.begin() as conn:
        cols = await conn.run_sync(
            lambda sync_conn: {c["name"] for c in inspect(sync_conn).get_columns("questions")}
        )
    assert "extra_json" in cols

    # Legacy row loads with defaults; new Mystery Profile question round-trips via extra_json
    async with db.session_factory() as session:
        q_repo = SqlQuestionRepository(session)
        existing = await q_repo.list_by_quiz("legacy-quiz")
        assert len(existing) == 1
        assert existing[0].points_multiplier == 1
        assert existing[0].profile_dossier is None

        dossier = ProfileDossier(
            clues=[
                ProfileClue(label="Listening Age", value="28 yrs", stage=1),
                ProfileClue(label="Top Genre", value="Synthpop", stage=2),
                ProfileClue(label="Year as a Book", value="Neon Nights", stage=3),
            ],
            top_artist="M83",
            top_song="Midnight City",
            minutes_listened=42000,
            avatar_initial="A",
        )
        boss_q = Question(
            id="boss-q2",
            quiz_id="legacy-quiz",
            position=1,
            category=RoundCategory.MYSTERY_PROFILE,
            kind=QuestionKind.MULTIPLE_CHOICE,
            prompt="Whose 2026 Wrapped Mystery Profile is this?",
            options=["Alice", "Bob"],
            correct_option_index=0,
            spoiler_shield=True,
            points_multiplier=2,
            profile_dossier=dossier,
            subject_nickname="Alice",
        )
        await q_repo.create(boss_q)
        await session.commit()

        reloaded = await q_repo.get("boss-q2")
        assert reloaded is not None
        assert reloaded.points_multiplier == 2
        assert reloaded.profile_dossier == dossier

        # Quiz repository still intact
        quiz_repo = SqlQuizRepository(session)
        assert await quiz_repo.get("legacy-quiz") is not None

    await db.dispose()


def test_mystery_profile_finale_placement_scaling_and_non_spoiling_audio() -> None:
    subs = _rich_submissions(6)
    gen = QuizGenerator()

    assert target_boss_round_count(4) == 0
    assert target_boss_round_count(6) == 1
    assert target_boss_round_count(8) == 2
    assert target_boss_round_count(12) == 3
    assert target_boss_round_count(16) == 4
    assert target_boss_round_count(20) == 5

    questions, targets = gen.generate_with_song_targets("q1", subs, max_questions=20, seed=42)
    assert len(questions) == 20
    boss_rounds = [q for q in questions if q.category == RoundCategory.MYSTERY_PROFILE]
    assert len(boss_rounds) == 5
    # Placed strictly at the very end of the quiz
    assert questions[-5:] == boss_rounds

    regular_queries = {
        targets[q.id].query.strip().lower()
        for q in questions[:-5]
        if q.id in targets
    }
    boss_queries: set[str] = set()

    for q in boss_rounds:
        assert q.points_multiplier == 2
        assert q.spoiler_shield is True
        assert q.profile_dossier is not None
        assert 3 <= len(q.profile_dossier.clues) <= 5
        assert {c.stage for c in q.profile_dossier.clues} == {1, 2, 3}
        # Every boss round gets a live spoiler-shielded song target not reused from earlier rounds
        assert q.id in targets
        query_norm = targets[q.id].query.strip().lower()
        assert query_norm not in regular_queries
        assert query_norm not in boss_queries
        boss_queries.add(query_norm)
        # Prefers #2-#5 songs/artists over #1 when available
        assert "#1" not in targets[q.id].query


def test_mystery_profile_anti_spoiler_excludes_earlier_revealed_stats() -> None:
    subs = [
        WrappedSubmission(
            id="s1",
            quiz_id="q1",
            nickname="Alice",
            top_songs=["Alice #1", "Alice #2"],
            top_artists=["Artist A1", "Artist A2"],
            top_genres=["Dream Pop"],
            minutes_listened=45000,
            listening_age=27,
            sound_status="Married",
            listening_place="Reykjavik",
            year_as_book="Electric Dreams",
            top_podcast="Design Matters",
            audio_twin_location="Portland",
        ),
        # Bob only has 3 clues total; revealing 1 earlier must exclude Bob from Mystery Profile
        WrappedSubmission(
            id="s2",
            quiz_id="q1",
            nickname="Bob",
            top_songs=["Bob #1", "Bob #2"],
            top_artists=["Artist B1", "Artist B2"],
            top_genres=["Techno"],
            minutes_listened=30000,
            listening_age=41,
        ),
    ]

    regular_questions = [
        Question(
            id="r1",
            quiz_id="q1",
            position=0,
            category=RoundCategory.MINUTES_AND_AGE,
            kind=QuestionKind.MULTIPLE_CHOICE,
            prompt="Whose 2026 Spotify Listening Age was 27?",
            subtitle="Listening Age",
            options=["Alice", "Bob"],
            correct_option_index=0,
            subject_nickname="Alice",
        ),
        Question(
            id="r2",
            quiz_id="q1",
            position=1,
            category=RoundCategory.MINUTES_AND_AGE,
            kind=QuestionKind.NUMERIC_GUESS,
            prompt="How many minutes did Alice listen in 2026?",
            correct_numeric_value=45000,
            numeric_unit="minutes",
            numeric_min=10000,
            numeric_max=80000,
            subject_nickname="Alice",
        ),
        Question(
            id="r3",
            quiz_id="q1",
            position=2,
            category=RoundCategory.VIBE_CARDS,
            kind=QuestionKind.MULTIPLE_CHOICE,
            prompt="Who got the Sound Status 'Married'?",
            subtitle="Sound Status",
            options=["Alice", "Bob"],
            correct_option_index=0,
            subject_nickname="Alice",
        ),
        Question(
            id="r4",
            quiz_id="q1",
            position=3,
            category=RoundCategory.MINUTES_AND_AGE,
            kind=QuestionKind.MULTIPLE_CHOICE,
            prompt="Whose 2026 Spotify Listening Age was 41?",
            subtitle="Listening Age",
            options=["Alice", "Bob"],
            correct_option_index=1,
            subject_nickname="Bob",
        ),
    ]

    boss_qs, _ = build_mystery_profile_rounds(
        quiz_id="q1",
        submissions=subs,
        nicknames=["Alice", "Bob"],
        regular_questions=regular_questions,
        regular_song_targets={},
        max_rounds=2,
        tracks=[],
        rng=random.Random(1),
        match_track_fn=_match_track,
        match_artist_fn=_match_artist_track,
        song_target_cls=SongTarget,
    )

    # Bob had only 2 unrevealed clues left -> skipped; Alice has 4+ unrevealed clues -> selected
    assert [q.subject_nickname for q in boss_qs] == ["Alice"]
    dossier = boss_qs[0].profile_dossier
    assert dossier is not None
    clue_labels = {c.label for c in dossier.clues}
    assert "Listening Age" not in clue_labels
    assert "Minutes Listened" not in clue_labels
    assert "Sound Status" not in clue_labels
    assert dossier.minutes_listened is None
    assert len(dossier.clues) >= 3


def test_scoring_engine_doubles_points_for_boss_rounds() -> None:
    cfg = ScoringConfig(base_points=1000, max_speed_bonus=500, default_timer_seconds=20)

    regular_mc = Question(
        id="mc1",
        quiz_id="q1",
        position=0,
        category=RoundCategory.TOP_ARTIST,
        kind=QuestionKind.MULTIPLE_CHOICE,
        prompt="Normal",
        options=["A", "B"],
        correct_option_index=0,
        points_multiplier=1,
    )
    boss_mc = Question(
        id="mc2",
        quiz_id="q1",
        position=1,
        category=RoundCategory.MYSTERY_PROFILE,
        kind=QuestionKind.MULTIPLE_CHOICE,
        prompt="Boss",
        options=["A", "B"],
        correct_option_index=0,
        points_multiplier=2,
    )

    reg_correct, reg_pts = ScoringEngine.score_answer(
        regular_mc, cfg, option_index=0, numeric_value=None, elapsed_ms=10_000
    )
    boss_correct, boss_pts = ScoringEngine.score_answer(
        boss_mc, cfg, option_index=0, numeric_value=None, elapsed_ms=10_000
    )
    assert reg_correct is True and boss_correct is True
    assert reg_pts == 1250
    assert boss_pts == 2500

    # Numeric boss round doubles both base score and closest bonus
    boss_num = Question(
        id="num2",
        quiz_id="q1",
        position=2,
        category=RoundCategory.MINUTES_AND_AGE,
        kind=QuestionKind.NUMERIC_GUESS,
        prompt="Boss numeric",
        correct_numeric_value=100.0,
        numeric_min=0.0,
        numeric_max=200.0,
        points_multiplier=2,
    )
    is_ok, pts = ScoringEngine.score_answer(
        boss_num, cfg, option_index=None, numeric_value=100.0, elapsed_ms=20_000
    )
    assert is_ok is True
    assert pts == 2000
    ans = PlayerAnswer(
        player_id="p1",
        question_id="num2",
        numeric_value=100.0,
        elapsed_ms=20_000,
        is_correct=True,
        points_awarded=pts,
    )
    ScoringEngine.apply_closest_bonus(boss_num, [ans], cfg)
    assert ans.points_awarded == 2300  # 2000 + 2 * 150 closest bonus


def test_game_room_sanitizes_profile_dossier_before_reveal_and_advances_clues() -> None:
    quiz = Quiz(
        id="q1",
        host_id="h1",
        title="Boss Quiz",
        intake_token="tok",
        scoring=ScoringConfig(timer_enabled=False, speed_bonus_enabled=False, base_points=1000),
    )
    dossier = ProfileDossier(
        clues=[
            ProfileClue(label="Listening Age", value="31 yrs", stage=1),
            ProfileClue(label="Top Genre", value="Indie Rock", stage=2),
            ProfileClue(label="Year as a Book", value="Quiet Thunder", stage=3),
        ],
        top_artist="Radiohead",
        top_song="Weird Fishes",
        minutes_listened=55000,
        avatar_initial="A",
    )
    boss_q = Question(
        id="boss1",
        quiz_id="q1",
        position=0,
        category=RoundCategory.MYSTERY_PROFILE,
        kind=QuestionKind.MULTIPLE_CHOICE,
        prompt="Whose 2026 Wrapped Mystery Profile is this?",
        options=["Alice", "Bob"],
        correct_option_index=0,
        spoiler_shield=True,
        track=TrackRef(uri="spotify:track:t2", name="Jigsaw Falling", artist="Radiohead"),
        points_multiplier=2,
        profile_dossier=dossier,
        subject_nickname="Alice",
    )

    room = GameRoom(pin="BOSS01", quiz=quiz, questions=[boss_q], host_token="host-tok")
    player = room.join_player("Nora")

    # LOBBY -> QUESTION_INTRO -> QUESTION_ACTIVE
    room.advance_phase()
    room.advance_phase()

    active_host = room.build_state_payload(for_host=True)
    active_player = room.build_state_payload(for_host=False, player_id=player.id)

    for payload in (active_host, active_player):
        q_data = payload["question"]
        assert q_data["points_multiplier"] == 2
        assert q_data["unlocked_clue_stage"] == 1
        d_data = q_data["profile_dossier"]
        assert len(d_data["clues"]) == 3
        assert "top_artist" not in d_data
        assert "top_song" not in d_data
        assert "avatar_initial" not in d_data
    assert active_host["question"]["track"]["masked"] is True
    assert active_host["question"]["track"]["name"] is None

    # Manual clue advancement when timer is disabled
    assert room.reveal_next_clue() == 2
    assert room.build_state_payload(for_host=True)["question"]["unlocked_clue_stage"] == 2
    assert room.reveal_next_clue() == 3
    assert room.reveal_next_clue() == 3  # clamped at 3

    # Player submits correct answer -> receives 2x points on reveal
    room.submit_answer(player.id, option_index=0)
    room.advance_phase()  # QUESTION_REVEAL

    reveal_host = room.build_state_payload(for_host=True)
    reveal_player = room.build_state_payload(for_host=False, player_id=player.id)
    rev_dossier = reveal_host["question"]["profile_dossier"]
    assert rev_dossier["top_artist"] == "Radiohead"
    assert rev_dossier["top_song"] == "Weird Fishes"
    assert rev_dossier["avatar_initial"] == "A"
    assert reveal_host["question"]["track"]["masked"] is False
    assert reveal_host["question"]["track"]["name"] == "Jigsaw Falling"
    assert reveal_player["me"]["last_answer"]["points_awarded"] == 2000
    assert reveal_player["me"]["score"] == 2000
