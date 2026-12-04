from __future__ import annotations

import ast
from pathlib import Path

import pytest

from wrapped_quiz.domain.entities import (
    PlayerAnswer,
    PlayerState,
    Question,
    QuestionKind,
    RoundCategory,
    ScoringConfig,
    TrackRef,
    WrappedSubmission,
)
from wrapped_quiz.domain.quiz_generator import QuizGenerator, _match_track
from wrapped_quiz.domain.scoring import ScoringEngine


def _sample_submissions() -> list[WrappedSubmission]:
    return [
        WrappedSubmission(
            id="s1",
            quiz_id="q1",
            nickname="Astrid",
            top_songs=["Midnight City", "Blinding Lights"],
            top_song_play_count=184,
            top_artists=["M83", "The Weeknd", "Daft Punk"],
            top_genres=["Synthpop", "Indie Pop"],
            minutes_listened=42500,
            intro_track="Day One",
            listening_age=29,
            sound_status="Long-Distance Relationship",
            listening_place="Neon Subway Platform",
            year_as_book="Electric Dreams at 2 AM",
            listening_power=890,
            top_artist_rank_pct=0.5,
            audio_twin_location="Reykjavik, Iceland",
            audio_twin_gift_song="Starlight",
        ),
        WrappedSubmission(
            id="s2",
            quiz_id="q1",
            nickname="Henrik",
            top_songs=["Bohemian Rhapsody", "Killer Queen"],
            top_song_play_count=92,
            top_artists=["Queen", "The Weeknd", "Fleetwood Mac"],
            top_genres=["Classic Rock", "Indie Pop"],
            minutes_listened=68200,
            intro_track="Don't Stop Me Now",
            listening_age=54,
            sound_status="Single",
            listening_place="Rainy Vinyl Basement",
            year_as_book="Guitars Over Coffee",
            listening_power=945,
            top_artist_rank_pct=0.1,
            audio_twin_location="Manchester, UK",
            audio_twin_gift_song="Dreams",
        ),
        WrappedSubmission(
            id="s3",
            quiz_id="q1",
            nickname="Nora",
            top_songs=["Espresso", "Please Please Please"],
            top_song_play_count=240,
            top_artists=["Sabrina Carpenter", "The Weeknd", "Dua Lipa"],
            top_genres=["Dance Pop", "Bedroom Pop"],
            minutes_listened=31400,
            intro_track="Feather",
            listening_age=21,
            sound_status="Love Triangle",
            listening_place="Sunlit Rooftop Cafe",
            year_as_book="Iced Latte Summer",
            listening_power=780,
            top_artist_rank_pct=1.0,
            audio_twin_location="Melbourne, Australia",
            audio_twin_gift_song="Levitating",
        ),
    ]


def test_domain_has_zero_framework_imports() -> None:
    domain_dir = Path(__file__).resolve().parents[1] / "src" / "wrapped_quiz" / "domain"
    forbidden = {"fastapi", "sqlalchemy", "httpx", "openpyxl", "pydantic", "starlette"}
    for py_file in domain_dir.glob("*.py"):
        tree = ast.parse(py_file.read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                for alias in node.names:
                    assert alias.name.split(".")[0] not in forbidden
            elif isinstance(node, ast.ImportFrom) and node.module:
                assert node.module.split(".")[0] not in forbidden


def test_quiz_generator_covers_all_five_categories_and_matches_tracks() -> None:
    subs = _sample_submissions()
    tracks = [
        TrackRef(
            uri="spotify:track:m83",
            name="Midnight City",
            artist="M83",
            album_image_url="https://example.com/m83.jpg",
        ),
        TrackRef(
            uri="spotify:track:esp",
            name="Espresso",
            artist="Sabrina Carpenter",
        ),
    ]
    questions = QuizGenerator().generate(
        quiz_id="q1",
        submissions=subs,
        max_questions=15,
        seed=42,
        playlist_tracks=tracks,
    )
    assert len(questions) == 15
    categories = {q.category for q in questions}
    assert categories == set(RoundCategory)

    song_qs = [q for q in questions if q.category == RoundCategory.TOP_SONG_MYSTERY]
    assert any(q.track is not None and q.spoiler_shield for q in song_qs)

    for q in questions:
        q.validate()
        if q.kind == QuestionKind.MULTIPLE_CHOICE:
            assert len(set(q.options)) == len(q.options)


def test_match_track_disambiguates_title_and_artist() -> None:
    lionel = TrackRef(uri="spotify:track:lionel", name="Hello", artist="Lionel Richie")
    adele = TrackRef(uri="spotify:track:adele", name="Hello", artist="Adele")
    halestorm = TrackRef(uri="spotify:track:hale", name="Get Lucky", artist="Halestorm")
    daft = TrackRef(
        uri="spotify:track:daft",
        name="Get Lucky (Radio Edit)",
        artist="Daft Punk, Pharrell Williams",
    )
    beatles = TrackRef(uri="spotify:track:beatles", name="Hello Goodbye", artist="The Beatles")
    tracks = [beatles, lionel, adele, halestorm, daft]

    assert _match_track("Hello - Adele", tracks) == adele
    assert _match_track("Adele - Hello", tracks) == adele
    assert _match_track("Hello by Adele", tracks) == adele
    assert _match_track("Get Lucky - Daft Punk", tracks) == daft
    # Falls back to exact track title when artist is omitted or not in the playlist
    assert _match_track("Hello", tracks) == lionel
    assert _match_track("Hello - Unknown Cover", tracks) == lionel

    # Search fallback matches relevant variations and rejects unrelated results
    unrelated = [TrackRef(uri="spotify:track:rand", name="Completely Different", artist="Nobody")]
    assert (
        _match_track("Get Lucky (feat. Pharrell) - Daft Punk", [daft], fallback_top_result=True)
        == daft
    )
    assert _match_track("zzzzqqqqxxxx", unrelated, fallback_top_result=True) is None


def test_quiz_generator_requires_at_least_two_submissions() -> None:
    with pytest.raises(ValueError, match="at least 2"):
        QuizGenerator().generate("q1", _sample_submissions()[:1])


def test_quiz_generator_covers_all_25_team_members() -> None:
    subs = [
        WrappedSubmission(
            id=f"s{i}",
            quiz_id="q1",
            nickname=f"Member {i:02d}",
            top_songs=[f"Song {i}", f"Alt Song {i}"],
            top_artists=[f"Artist {i}", "Shared Pop Star"],
            top_genres=[f"Genre {i}", "Indie Pop"],
            minutes_listened=20000 + i * 1500,
            listening_age=20 + i,
            sound_status=f"Status {i}" if i % 3 == 0 else None,
            listening_power=500 + i * 15,
        )
        for i in range(25)
    ]
    all_nicks = {s.nickname for s in subs}

    for count in (25, 30):
        questions = QuizGenerator().generate("q1", subs, max_questions=count, seed=99)
        assert len(questions) == count
        covered = {q.subject_nickname for q in questions if q.subject_nickname}
        assert covered == all_nicks
        assert len({q.category for q in questions}) == 5
        assert [q.position for q in questions] == list(range(count))
        for q in questions:
            q.validate()


def test_quiz_generator_fallback_covers_colliding_top_song_and_artist() -> None:
    subs = [
        WrappedSubmission(
            id="s1",
            quiz_id="q1",
            nickname="Alice",
            top_songs=["Espresso", "Alice B-Side"],
            top_artists=["Sabrina Carpenter"],
        ),
        WrappedSubmission(
            id="s2",
            quiz_id="q1",
            nickname="Bob",
            top_songs=["Espresso"],
            top_artists=["Sabrina Carpenter"],
            top_album="Short n Sweet Deluxe",
        ),
        WrappedSubmission(
            id="s3",
            quiz_id="q1",
            nickname="Charlie",
            top_songs=["Espresso"],
            top_artists=["Sabrina Carpenter"],
            top_podcast="Tech Talk Daily",
        ),
        WrappedSubmission(
            id="s4",
            quiz_id="q1",
            nickname="Dana",
            top_songs=["Espresso"],
            top_artists=["Sabrina Carpenter"],
            top_genres=["Hyperpop"],
        ),
        # Eve has exact same #1 song and #1 artist and no extra fields -> reverse MC fallback
        WrappedSubmission(
            id="s5",
            quiz_id="q1",
            nickname="Eve",
            top_songs=["Espresso"],
            top_artists=["Sabrina Carpenter"],
        ),
        WrappedSubmission(
            id="s6",
            quiz_id="q1",
            nickname="Frank",
            top_songs=["Midnight City"],
            top_artists=["M83"],
        ),
    ]
    questions = QuizGenerator().generate("q1", subs, max_questions=6, seed=7)
    assert len(questions) == 6
    covered = {q.subject_nickname for q in questions if q.subject_nickname}
    assert covered == {"Alice", "Bob", "Charlie", "Dana", "Eve", "Frank"}
    for q in questions:
        q.validate()


def test_scoring_multiple_choice_speed_bonus_and_toggle() -> None:
    q = Question(
        id="q1",
        quiz_id="qz",
        position=0,
        category=RoundCategory.TOP_ARTIST,
        kind=QuestionKind.MULTIPLE_CHOICE,
        prompt="Who?",
        options=["A", "B"],
        correct_option_index=1,
        timer_seconds=20,
    )
    cfg = ScoringConfig(speed_bonus_enabled=True, base_points=1000, max_speed_bonus=500)
    ok_fast, pts_fast = ScoringEngine.score_answer(q, cfg, 1, None, elapsed_ms=2000)
    ok_slow, pts_slow = ScoringEngine.score_answer(q, cfg, 1, None, elapsed_ms=18000)
    ok_wrong, pts_wrong = ScoringEngine.score_answer(q, cfg, 0, None, elapsed_ms=1000)

    assert ok_fast and ok_slow and not ok_wrong
    assert pts_fast > pts_slow >= 1000
    assert pts_wrong == 0

    no_bonus = ScoringConfig(speed_bonus_enabled=False, base_points=1000, max_speed_bonus=500)
    _, pts_flat = ScoringEngine.score_answer(q, no_bonus, 1, None, elapsed_ms=1000)
    assert pts_flat == 1000


def test_scoring_numeric_guess_and_closest_bonus() -> None:
    q = Question(
        id="qn",
        quiz_id="qz",
        position=0,
        category=RoundCategory.MINUTES_AND_AGE,
        kind=QuestionKind.NUMERIC_GUESS,
        prompt="Minutes?",
        correct_numeric_value=50000.0,
    )
    cfg = ScoringConfig(speed_bonus_enabled=False, base_points=1000, numeric_tolerance_pct=0.25)
    ok_exact, pts_exact = ScoringEngine.score_answer(q, cfg, None, 50000.0, 5000)
    ok_close, pts_close = ScoringEngine.score_answer(q, cfg, None, 45000.0, 5000)
    ok_far, pts_far = ScoringEngine.score_answer(q, cfg, None, 1000.0, 5000)

    assert ok_exact and pts_exact == 1000
    assert ok_close and 0 < pts_close < pts_exact
    assert not ok_far and pts_far == 0

    answers = [
        PlayerAnswer(player_id="p1", question_id="qn", numeric_value=1000.0),
        PlayerAnswer(
            player_id="p2",
            question_id="qn",
            numeric_value=48000.0,
            points_awarded=900,
            is_correct=True,
        ),
    ]
    ScoringEngine.apply_closest_bonus(q, answers, cfg)
    assert answers[1].points_awarded == 1050
    assert answers[0].points_awarded == 0


def test_leaderboard_rank_deltas_and_ties() -> None:
    players = [
        PlayerState(id="p1", nickname="Astrid", reconnect_token="t1", score=2000, previous_rank=2),
        PlayerState(id="p2", nickname="Henrik", reconnect_token="t2", score=2000, previous_rank=1),
        PlayerState(id="p3", nickname="Nora", reconnect_token="t3", score=1200, previous_rank=3),
    ]
    board = ScoringEngine.compute_leaderboard(players)
    assert [e.rank for e in board] == [1, 1, 3]
    assert board[0].rank_delta == 1  # Astrid moved up from 2 to 1
    assert board[1].rank_delta == 0
