from __future__ import annotations

import ast
import asyncio
from pathlib import Path

import pytest

from wrapped_quiz.application.quiz_service import QuizService
from wrapped_quiz.domain.entities import (
    PlayerAnswer,
    PlayerState,
    Question,
    QuestionKind,
    QuestionMix,
    RoundCategory,
    ScoringConfig,
    TrackRef,
    WrappedSubmission,
)
from wrapped_quiz.domain.quiz_generator import (
    QuizGenerator,
    _match_artist_track,
    _match_track,
    match_album_track,
    parse_album_input,
)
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
    questions, targets = QuizGenerator().generate_with_song_targets(
        quiz_id="q1",
        submissions=subs,
        max_questions=15,
        seed=42,
        question_mix=QuestionMix.MUSIC_HEAVY,
    )

    async def fake_search(_query: str) -> list[TrackRef]:
        return tracks

    asyncio.run(QuizService(None, None, None)._auto_match_tracks(questions, targets, fake_search))  # type: ignore[arg-type]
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
    # Falls back to exact track title when artist is omitted or not in the candidate list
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
        questions = QuizGenerator().generate(
            "q1", subs, max_questions=count, seed=99, question_mix=QuestionMix.MUSIC_HEAVY
        )
        assert len(questions) == count
        covered = {q.subject_nickname for q in questions if q.subject_nickname}
        assert covered == all_nicks
        assert len({q.category for q in questions}) == 6
        assert [q.position for q in questions] == list(range(count))
        assert all(q.category == RoundCategory.MYSTERY_PROFILE for q in questions[-5:])
        assert all(q.points_multiplier == 2 for q in questions[-5:])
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


def test_question_mix_ratios_and_full_member_coverage() -> None:
    subs = [
        WrappedSubmission(
            id=f"s{i}",
            quiz_id="q1",
            nickname=f"Member {i:02d}",
            top_songs=[f"Song {i}A", f"Song {i}B", f"Song {i}C"],
            top_artists=[f"Artist {i}A", f"Artist {i}B", "Shared Pop Star"],
            top_genres=[f"Genre {i}", "Indie Pop"],
            minutes_listened=20000 + i * 2000,
            listening_age=20 + i,
            sound_status=f"Status {i}",
            listening_place=f"Place {i}",
            listening_power=600 + i * 25,
        )
        for i in range(10)
    ]
    all_nicks = {s.nickname for s in subs}
    music_cats = {RoundCategory.TOP_SONG_MYSTERY, RoundCategory.TOP_ARTIST}

    counts_by_mix: dict[QuestionMix, int] = {}
    for mix in (QuestionMix.BALANCED, QuestionMix.MUSIC_HEAVY, QuestionMix.ALL_MUSIC):
        qs = QuizGenerator().generate("q1", subs, max_questions=20, seed=11, question_mix=mix)
        assert len(qs) == 20
        assert {q.subject_nickname for q in qs if q.subject_nickname} == all_nicks
        # Last 5 questions are finale 2x Mystery Profile Boss Rounds; remaining 15 follow the mix
        assert all(q.category == RoundCategory.MYSTERY_PROFILE for q in qs[-5:])
        counts_by_mix[mix] = sum(1 for q in qs if q.category in music_cats)

    assert counts_by_mix[QuestionMix.BALANCED] == 6
    assert counts_by_mix[QuestionMix.MUSIC_HEAVY] >= 10
    assert counts_by_mix[QuestionMix.ALL_MUSIC] >= 13
    assert (
        counts_by_mix[QuestionMix.BALANCED]
        < counts_by_mix[QuestionMix.MUSIC_HEAVY]
        < counts_by_mix[QuestionMix.ALL_MUSIC]
    )


def test_primary_top1_songs_and_artists_prioritized_over_secondary() -> None:
    subs = [
        WrappedSubmission(
            id=f"s{i}",
            quiz_id="q1",
            nickname=f"Member {i}",
            top_songs=[f"Top1 Song {i}", f"Top2 Song {i}"],
            top_artists=[f"Top1 Artist {i}", f"Top2 Artist {i}"],
        )
        for i in range(4)
    ]

    # With 8 questions in ALL_MUSIC, all #1 songs and #1 artists should be chosen before #2s
    qs_small = QuizGenerator().generate(
        "q1", subs, max_questions=8, seed=3, question_mix=QuestionMix.ALL_MUSIC
    )
    song_qs = [q for q in qs_small if q.category == RoundCategory.TOP_SONG_MYSTERY]
    artist_qs = [q for q in qs_small if q.category == RoundCategory.TOP_ARTIST]
    top1_songs_picked = sum(1 for q in song_qs if "#1 Song" in q.prompt)
    top2_songs_picked = sum(1 for q in song_qs if "Top 5 Songs" in q.prompt)
    top1_artists_picked = sum(1 for q in artist_qs if "#1 Artist" in q.prompt)
    top2_artists_picked = sum(1 for q in artist_qs if "Top 5 Artists" in q.prompt)
    if top2_songs_picked > 0:
        assert top1_songs_picked == 4
    if top2_artists_picked > 0:
        assert top1_artists_picked == 4

    # Larger deck draws secondary #2 songs and #2 artists once #1s are exhausted
    qs_large = QuizGenerator().generate(
        "q1", subs, max_questions=16, seed=3, question_mix=QuestionMix.ALL_MUSIC
    )
    assert len(qs_large) == 16
    assert sum(1 for q in qs_large if "Top 5 Songs" in q.prompt) == 4
    assert sum(1 for q in qs_large if "Top 5 Artists" in q.prompt) == 4


def test_match_artist_track_accent_punctuation_and_exclusions() -> None:
    bey = TrackRef(uri="spotify:track:bey", name="Halo", artist="Beyonce")
    daft = TrackRef(uri="spotify:track:daft", name="Get Lucky", artist="Daft Punk, Pharrell")
    tyler = TrackRef(
        uri="spotify:track:tyler", name="See You Again", artist="Tyler, The Creator, Kali Uchis"
    )
    latifah = TrackRef(uri="spotify:track:latifah", name="U.N.I.T.Y.", artist="Queen Latifah")
    queen1 = TrackRef(uri="spotify:track:q1", name="Bohemian Rhapsody", artist="Queen")
    queen2 = TrackRef(uri="spotify:track:q2", name="We Will Rock You", artist="Queen")
    tracks = [latifah, queen1, queen2, bey, daft, tyler]

    assert _match_artist_track("Beyoncé", tracks) == bey
    assert _match_artist_track("Daft Punk", tracks) == daft
    assert _match_artist_track("Tyler, The Creator", tracks) == tyler
    assert _match_artist_track("Queen", tracks) == queen1
    assert _match_artist_track("Queen", tracks, exclude_uris={queen1.uri}) == queen2
    assert _match_artist_track("Queen", [latifah]) is None


def test_auto_matching_attaches_unused_artist_track_without_spoiling_mystery_song() -> None:
    subs = _sample_submissions()
    m83_mystery = TrackRef(uri="spotify:track:m83-mc", name="Midnight City", artist="M83")
    m83_other = TrackRef(uri="spotify:track:m83-wait", name="Wait", artist="M83")

    qs, targets = QuizGenerator().generate_with_song_targets(
        "q1",
        subs,
        max_questions=15,
        seed=42,
        question_mix=QuestionMix.MUSIC_HEAVY,
    )

    async def fake_search(_query: str) -> list[TrackRef]:
        return [m83_mystery, m83_other]

    asyncio.run(QuizService(None, None, None)._auto_match_tracks(qs, targets, fake_search))  # type: ignore[arg-type]
    m83_song_q = next(q for q in qs if q.reveal_detail and "Midnight City" in q.reveal_detail)
    m83_artist_q = next(
        q
        for q in qs
        if q.category == RoundCategory.TOP_ARTIST
        and q.reveal_detail
        and "#1 Artist: M83" in q.reveal_detail
    )
    assert m83_song_q.track == m83_mystery
    assert m83_song_q.spoiler_shield is True
    assert m83_artist_q.track == m83_other
    assert m83_artist_q.spoiler_shield is True
    assert m83_artist_q.prompt == "Listen closely — whose #1 Artist of 2026 is playing?"
    assert m83_artist_q.subtitle == "Artist & track masked until reveal."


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


def test_listening_age_questions_omit_2_0_label() -> None:
    subs = _sample_submissions()
    qs = QuizGenerator().generate(
        "q1", subs, max_questions=30, seed=42, question_mix=QuestionMix.BALANCED
    )
    age_qs = [q for q in qs if "Listening Age" in q.prompt or "Listening Age" in (q.subtitle or "")]
    assert age_qs, "Expected Listening Age questions to be generated"
    for q in qs:
        for text in (q.prompt, q.subtitle or "", q.reveal_detail or ""):
            assert "2.0" not in text


def test_parse_album_input_and_match_album_track() -> None:
    assert parse_album_input("Hurry Up, We're Dreaming - M83") == (
        "Hurry Up, We're Dreaming",
        "M83",
    )
    assert parse_album_input("Random Access Memories – Daft Punk") == (
        "Random Access Memories",
        "Daft Punk",
    )
    assert parse_album_input("Rumours — Fleetwood Mac") == ("Rumours", "Fleetwood Mac")
    assert parse_album_input("Blonde by Frank Ocean") == ("Blonde", "Frank Ocean")
    assert parse_album_input("After Hours") == ("After Hours", None)

    wrong_artist = TrackRef(
        uri="spotify:track:wrong",
        name="Intro",
        artist="Other Band",
        album_name="Hurry Up, We're Dreaming",
    )
    mystery_top = TrackRef(
        uri="spotify:track:m83-mc",
        name="Midnight City",
        artist="M83",
        album_name="Hurry Up, We're Dreaming (Deluxe Edition)",
    )
    second_hit = TrackRef(
        uri="spotify:track:m83-wait",
        name="Wait",
        artist="M83",
        album_name="Hurry Up, We're Dreaming (Remastered 2021)",
    )
    third_hit = TrackRef(
        uri="spotify:track:m83-reunion",
        name="Reunion",
        artist="M83",
        album_name="Hurry Up, We're Dreaming",
    )
    tracks = [wrong_artist, mystery_top, second_hit, third_hit]

    # Prefers exact album title over Deluxe / Remastered editions while filtering by artist
    assert match_album_track("Hurry Up, We're Dreaming - M83", tracks) == third_hit
    # Never picks a mystery_uris track, even with allow_excluded_fallback=True
    assert (
        match_album_track(
            "Hurry Up, We're Dreaming - M83",
            tracks,
            exclude_uris={mystery_top.uri, second_hit.uri},
            mystery_uris={mystery_top.uri},
        )
        == third_hit
    )
    # Without allow_excluded_fallback, avoids both exclude_uris and mystery_uris
    assert (
        match_album_track(
            "Hurry Up, We're Dreaming - M83",
            [wrong_artist, mystery_top],
            exclude_uris={mystery_top.uri},
            mystery_uris={mystery_top.uri},
            allow_excluded_fallback=False,
        )
        is None
    )
    # With allow_excluded_fallback, prefers excluded non-mystery track over mystery track
    assert (
        match_album_track(
            "Hurry Up, We're Dreaming - M83",
            [wrong_artist, mystery_top, second_hit],
            exclude_uris={mystery_top.uri, second_hit.uri},
            mystery_uris={mystery_top.uri},
            allow_excluded_fallback=True,
        )
        == second_hit
    )


def test_match_album_track_prefers_exact_over_deluxe_and_reissue_subtitle() -> None:
    unaired = TrackRef(
        uri="spotify:track:hoz-too-sweet",
        name="Too Sweet",
        artist="Hozier",
        album_name="Unreal Unearth: Unaired",
    )
    deluxe = TrackRef(
        uri="spotify:track:hoz-deluxe",
        name="Eat Your Young",
        artist="Hozier",
        album_name="Unreal Unearth (Deluxe Edition)",
    )
    standard = TrackRef(
        uri="spotify:track:hoz-francesca",
        name="Francesca",
        artist="Hozier",
        album_name="Unreal Unearth",
    )
    standard_second = TrackRef(
        uri="spotify:track:hoz-deselby",
        name="De Selby (Part 2)",
        artist="Hozier",
        album_name="Unreal Unearth",
    )

    # Exact album beats reissue subtitle and deluxe even when ranked later in Spotify results
    assert (
        match_album_track(
            "Unreal unearth - Hozier",
            [unaired, deluxe, standard, standard_second],
        )
        == standard
    )
    # Edition-stripped base match beats subtitle/phrase match when no exact album is present
    assert match_album_track("Unreal unearth - Hozier", [unaired, deluxe]) == deluxe
    # Falls back to reissue subtitle when no exact or edition-stripped match exists
    assert match_album_track("Unreal unearth - Hozier", [unaired]) == unaired

    # Exact after stripping leading "The " still beats deluxe/reissue
    dark_deluxe = TrackRef(
        uri="spotify:track:pf-deluxe",
        name="Time",
        artist="Pink Floyd",
        album_name="The Dark Side of the Moon (50th Anniversary Remastered)",
    )
    dark_exact = TrackRef(
        uri="spotify:track:pf-exact",
        name="Money",
        artist="Pink Floyd",
        album_name="The Dark Side of the Moon",
    )
    assert (
        match_album_track("Dark Side of the Moon - Pink Floyd", [dark_deluxe, dark_exact])
        == dark_exact
    )


def test_top_album_promoted_to_music_pool_and_matches_without_spoiling() -> None:
    subs = [
        WrappedSubmission(
            id="s1",
            quiz_id="q1",
            nickname="Astrid",
            top_songs=["Midnight City - M83"],
            top_artists=["M83"],
            top_album="Hurry Up, We're Dreaming - M83",
        ),
        WrappedSubmission(
            id="s2",
            quiz_id="q1",
            nickname="Henrik",
            top_songs=["Bohemian Rhapsody - Queen"],
            top_artists=["Queen"],
            top_album="A Night at the Opera",
        ),
    ]
    tracks = [
        TrackRef(
            uri="spotify:track:m83-mc",
            name="Midnight City",
            artist="M83",
            album_name="Hurry Up, We're Dreaming",
        ),
        TrackRef(
            uri="spotify:track:m83-wait",
            name="Wait",
            artist="M83",
            album_name="Hurry Up, We're Dreaming (Deluxe)",
        ),
        TrackRef(
            uri="spotify:track:m83-steve",
            name="Steve McQueen",
            artist="M83",
            album_name="Hurry Up, We're Dreaming",
        ),
        TrackRef(
            uri="spotify:track:q-br",
            name="Bohemian Rhapsody",
            artist="Queen",
            album_name="A Night at the Opera",
        ),
        TrackRef(
            uri="spotify:track:q-love",
            name="Love Of My Life",
            artist="Queen",
            album_name="A Night at the Opera (Deluxe Remastered Version)",
        ),
    ]

    qs, targets = QuizGenerator().generate_with_song_targets(
        "q1",
        subs,
        max_questions=10,
        seed=42,
        question_mix=QuestionMix.ALL_MUSIC,
    )

    async def fake_search(_query: str) -> list[TrackRef]:
        return tracks

    asyncio.run(QuizService(None, None, None)._auto_match_tracks(qs, targets, fake_search))  # type: ignore[arg-type]
    album_qs = [q for q in qs if q.reveal_detail and "Top Album:" in q.reveal_detail]
    assert len(album_qs) == 2
    assert all(q.category == RoundCategory.TOP_ARTIST for q in album_qs)

    astrid_album = next(q for q in album_qs if q.subject_nickname == "Astrid")
    assert astrid_album.prompt == "Listen closely — this track is from whose #1 Album of 2026?"
    assert astrid_album.subtitle == "Album & track masked until reveal."
    assert targets[astrid_album.id].kind == "album"
    # Avoids Mystery Song ("Midnight City"), prefers exact album track ("Steve McQueen") over Deluxe
    assert astrid_album.track is not None and astrid_album.track.uri == "spotify:track:m83-steve"
    assert astrid_album.spoiler_shield is True

    henrik_album = next(q for q in album_qs if q.subject_nickname == "Henrik")
    assert henrik_album.prompt == "Listen closely — this track is from whose #1 Album of 2026?"
    assert henrik_album.subtitle == "Album & track masked until reveal."
    assert targets[henrik_album.id].kind == "album"
    assert henrik_album.track is not None and henrik_album.track.uri == "spotify:track:q-love"
    assert henrik_album.spoiler_shield is True


def test_three_tier_priority_top1_ahead_of_intro_album_and_top5() -> None:
    subs = [
        WrappedSubmission(
            id=f"s{i}",
            quiz_id="q1",
            nickname=f"Member {i}",
            top_songs=[f"Top1 Song {i}", f"Top2 Song {i}"],
            intro_track=f"Intro Song {i}",
            top_artists=[f"Top1 Artist {i}", f"Top2 Artist {i}"],
            top_album=f"Album {i} - Top1 Artist {i}",
        )
        for i in range(4)
    ]

    # Across all mixes and sizes: tier 0 (#1) > tier 1 (Intro / Top Album) > tier 2 (#2-#5)
    for mix in (QuestionMix.BALANCED, QuestionMix.MUSIC_HEAVY, QuestionMix.ALL_MUSIC):
        for size in (6, 8, 12, 16, 20):
            qs = QuizGenerator().generate("q1", subs, max_questions=size, seed=7, question_mix=mix)
            song_qs = [q for q in qs if q.category == RoundCategory.TOP_SONG_MYSTERY]
            artist_qs = [q for q in qs if q.category == RoundCategory.TOP_ARTIST]

            top1_songs = sum(1 for q in song_qs if "#1 Song" in q.prompt)
            intro_songs = sum(1 for q in song_qs if "Intro Track" in q.prompt)
            top5_songs = sum(1 for q in song_qs if "Top 5 Songs" in q.prompt)
            if intro_songs > 0:
                assert top1_songs == 4
            if top5_songs > 0:
                assert top1_songs == 4 and intro_songs == 4

            top1_artists = sum(1 for q in artist_qs if "#1 Artist" in q.prompt)
            top_albums = sum(1 for q in artist_qs if "#1 Album" in q.prompt)
            top5_artists = sum(1 for q in artist_qs if "Top 5 Artists" in q.prompt)
            if top_albums > 0:
                assert top1_artists == 4
            if top5_artists > 0:
                assert top1_artists == 4 and top_albums == 4

    # Full deck (24): draws all 3 tiers across both buckets
    qs_all = QuizGenerator().generate(
        "q1", subs, max_questions=24, seed=7, question_mix=QuestionMix.ALL_MUSIC
    )
    assert len(qs_all) == 24
    assert sum(1 for q in qs_all if "#1 Song" in q.prompt) == 4
    assert sum(1 for q in qs_all if "Intro Track" in q.prompt) == 4
    assert sum(1 for q in qs_all if "Top 5 Songs" in q.prompt) == 4
    assert sum(1 for q in qs_all if "#1 Artist" in q.prompt) == 4
    assert sum(1 for q in qs_all if "#1 Album" in q.prompt) == 4
    assert sum(1 for q in qs_all if "Top 5 Artists" in q.prompt) == 4


def test_new_count_and_global_fan_rank_validation() -> None:
    # Each of the 4 new fields alone satisfies the "at least one stat" check
    for kwargs in (
        {"genres_count": 42},
        {"songs_count": 1200},
        {"artists_count": 350},
        {"top_artist_global_fan_rank": 412},
    ):
        WrappedSubmission(id="s1", quiz_id="q1", nickname="Astrid", **kwargs).validate()

    for bad_kwargs, match in (
        ({"genres_count": -1}, "genres_count"),
        ({"genres_count": 10001}, "genres_count"),
        ({"songs_count": 500001}, "songs_count"),
        ({"artists_count": -5}, "artists_count"),
        ({"top_artist_global_fan_rank": 0}, "top_artist_global_fan_rank"),
        ({"top_artist_global_fan_rank": 500000001}, "top_artist_global_fan_rank"),
    ):
        with pytest.raises(ValueError, match=match):
            WrappedSubmission(id="s1", quiz_id="q1", nickname="Astrid", **bad_kwargs).validate()


def test_quiz_generator_incorporates_counts_and_global_fan_rank() -> None:
    subs = [
        WrappedSubmission(
            id="s1",
            quiz_id="q1",
            nickname="Astrid",
            top_artists=["M83"],
            genres_count=142,
            songs_count=2400,
            artists_count=810,
            listening_power=890,
            top_artist_rank_pct=0.5,
            top_artist_global_fan_rank=412,
        ),
        WrappedSubmission(
            id="s2",
            quiz_id="q1",
            nickname="Henrik",
            top_artists=["Queen"],
            genres_count=18,
            songs_count=900,
            artists_count=210,
            listening_power=595,
            top_artist_rank_pct=2.0,
            top_artist_global_fan_rank=2628758,
        ),
        WrappedSubmission(
            id="s3",
            quiz_id="q1",
            nickname="Nora",
            top_artists=["Sabrina Carpenter"],
            genres_count=64,
            songs_count=1500,
            artists_count=430,
            top_artist_global_fan_rank=15400,
        ),
    ]

    qs, targets = QuizGenerator().generate_with_song_targets(
        "q1", subs, max_questions=60, seed=11, question_mix=QuestionMix.BALANCED
    )

    # #1 Artist reveal_detail includes Global Fan #
    m83_q = next(q for q in qs if 'Who had "M83" as their #1 Artist' in q.prompt)
    assert "Global Fan #412" in (m83_q.reveal_detail or "")
    assert "Listening Power 890/1000" in (m83_q.reveal_detail or "")

    # Superlatives for genres_count (most & fewest), songs_count, artists_count, and Global Fan Rank
    most_genres = next(q for q in qs if q.prompt == "Who explored the MOST genres in 2026?")
    assert most_genres.options[most_genres.correct_option_index or 0] == "Astrid"
    assert "142" in (most_genres.reveal_detail or "")

    fewest_genres = next(
        q for q in qs if q.prompt == "Who stayed the most loyal with the FEWEST genres in 2026?"
    )
    assert fewest_genres.options[fewest_genres.correct_option_index or 0] == "Henrik"
    assert "18" in (fewest_genres.reveal_detail or "")

    most_songs = next(
        q for q in qs if q.prompt == "Who listened to the MOST different songs in 2026?"
    )
    assert most_songs.options[most_songs.correct_option_index or 0] == "Astrid"

    most_artists = next(
        q for q in qs if q.prompt == "Who listened to the MOST different artists in 2026?"
    )
    assert most_artists.options[most_artists.correct_option_index or 0] == "Astrid"

    best_fan_rank = next(
        q for q in qs if "highest Global Fan Rank" in q.prompt
    )
    assert best_fan_rank.options[best_fan_rank.correct_option_index or 0] == "Astrid"
    assert "#412" in (best_fan_rank.reveal_detail or "")
    assert best_fan_rank.track is None
    assert best_fan_rank.id not in targets

    # Individual Global Fan # MC question (does not leak artist in prompt or attach audio)
    fan_mc = next(
        q for q in qs if q.prompt == "Who ranked Global Fan #412 in the world for their #1 artist?"
    )
    assert fan_mc.options[fan_mc.correct_option_index or 0] == "Astrid"
    assert "M83" not in fan_mc.prompt
    assert fan_mc.track is None
    assert fan_mc.id not in targets

    # Numeric guess questions for all 3 counts
    numeric_units = {
        q.numeric_unit for q in qs if q.kind == QuestionKind.NUMERIC_GUESS
    }
    assert {"genres", "songs", "artists"}.issubset(numeric_units)


def test_fallback_covers_members_with_only_new_count_or_fan_rank_fields() -> None:
    subs = [
        WrappedSubmission(id="s1", quiz_id="q1", nickname="A", genres_count=55),
        WrappedSubmission(id="s2", quiz_id="q1", nickname="B", songs_count=1200),
        WrappedSubmission(id="s3", quiz_id="q1", nickname="C", artists_count=300),
        # Tie on top_artist_global_fan_rank forces fallback for D and E
        WrappedSubmission(id="s4", quiz_id="q1", nickname="D", top_artist_global_fan_rank=500),
        WrappedSubmission(id="s5", quiz_id="q1", nickname="E", top_artist_global_fan_rank=500),
    ]
    qs = QuizGenerator().generate("q1", subs, max_questions=5, seed=3)
    assert {q.subject_nickname for q in qs} == {"A", "B", "C", "D", "E"}
    for q in qs:
        q.validate()


