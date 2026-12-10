from __future__ import annotations

from wrapped_quiz.domain.entities import (
    QuestionKind,
    QuestionMix,
    RoundCategory,
    TrackRef,
    WrappedSubmission,
)
from wrapped_quiz.domain.quiz_generator import QuizGenerator


def _rich_submissions() -> list[WrappedSubmission]:
    return [
        WrappedSubmission(
            id="s1",
            quiz_id="q1",
            nickname="Alice",
            top_songs=["Midnight City - M83", "Wait - M83", "Shared Hit - Daft Punk"],
            top_song_play_count=210,
            top_artists=["M83", "Tame Impala", "Shared Band"],
            top_album="Hurry Up, We're Dreaming - M83",
            audio_twin_location="Reykjavik",
            audio_twin_gift_song="Starlight - Muse",
            minutes_listened=45000,
            listening_age=28,
            sound_status="Synth Explorer",
        ),
        WrappedSubmission(
            id="s2",
            quiz_id="q1",
            nickname="Bob",
            top_songs=[
                "Bohemian Rhapsody - Queen",
                "Shared Hit - Daft Punk",
                "Killer Queen - Queen",
            ],
            top_song_play_count=120,
            top_artists=["Queen", "Shared Band", "Pink Floyd"],
            top_album="A Night at the Opera - Queen",
            audio_twin_location="Oslo",
            audio_twin_gift_song="Time - Pink Floyd",
            minutes_listened=31000,
            listening_age=54,
            sound_status="Classic Rocker",
        ),
        WrappedSubmission(
            id="s3",
            quiz_id="q1",
            nickname="Cara",
            top_songs=["Espresso - Sabrina Carpenter", "Feather - Sabrina Carpenter"],
            top_song_play_count=340,
            top_artists=["Sabrina Carpenter", "Dua Lipa"],
            top_album="Short n' Sweet - Sabrina Carpenter",
            minutes_listened=62000,
            listening_age=22,
            sound_status="Pop Maximalist",
        ),
        WrappedSubmission(
            id="s4",
            quiz_id="q1",
            nickname="Dan",
            top_songs=["Take Me to Church - Hozier", "Work Song - Hozier"],
            top_song_play_count=95,
            top_artists=["Hozier", "Bon Iver"],
            top_album="Wasteland, Baby! - Hozier",
            minutes_listened=19000,
            listening_age=39,
            sound_status="Indie Folk",
        ),
    ]


def test_spoiler_shield_masks_prompts_when_matched_and_falls_back_when_unmatched() -> None:
    subs = [
        WrappedSubmission(
            id="s1",
            quiz_id="q1",
            nickname="Alice",
            top_songs=["Midnight City - M83"],
            top_artists=["M83", "Tame Impala"],
            top_album="Hurry Up, We're Dreaming - M83",
            audio_twin_gift_song="Starlight - Muse",
        ),
        WrappedSubmission(
            id="s2",
            quiz_id="q1",
            nickname="Bob",
            top_songs=["Bohemian Rhapsody - Queen"],
            top_artists=["Queen", "Pink Floyd"],
            top_album="A Night at the Opera - Queen",
            audio_twin_gift_song="Time - Pink Floyd",
        ),
    ]
    playlist = [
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
            album_name="Hurry Up, We're Dreaming",
        ),
        TrackRef(
            uri="spotify:track:m83-reunion",
            name="Reunion",
            artist="M83",
            album_name="Other Album",
        ),
        TrackRef(
            uri="spotify:track:ti-less",
            name="The Less I Know The Better",
            artist="Tame Impala",
        ),
        TrackRef(
            uri="spotify:track:muse-star",
            name="Starlight",
            artist="Muse",
        ),
    ]

    matched_qs = QuizGenerator().generate(
        "q1",
        subs,
        max_questions=20,
        seed=5,
        playlist_tracks=playlist,
        question_mix=QuestionMix.ALL_MUSIC,
    )
    unmatched_qs = QuizGenerator().generate(
        "q1",
        subs,
        max_questions=20,
        seed=5,
        playlist_tracks=[],
        question_mix=QuestionMix.ALL_MUSIC,
    )

    def _find(qs, fragment: str):
        return next(q for q in qs if q.reveal_detail and fragment in q.reveal_detail)

    # Matched: spoiler_shield=True and prompt/subtitle masked for #1 Artist, Top 5 Artist,
    # Top Album, and Audio Twin Gift Song
    m_artist1 = _find(matched_qs, "#1 Artist: M83")
    assert m_artist1.track is not None and m_artist1.spoiler_shield is True
    assert m_artist1.prompt == "Listen closely — whose #1 Artist of 2026 is playing?"
    assert m_artist1.subtitle == "Artist & track masked until reveal."

    m_artist5 = _find(matched_qs, "Top 5 Artist: Tame Impala")
    assert m_artist5.track is not None and m_artist5.spoiler_shield is True
    assert m_artist5.prompt == "Whose Top 5 Artists of 2026 included the artist playing now?"
    assert m_artist5.subtitle == "Artist & track masked until reveal."

    m_album = _find(matched_qs, "Top Album: Hurry Up, We're Dreaming")
    assert m_album.track is not None and m_album.spoiler_shield is True
    assert m_album.prompt == "Listen closely — this track is from whose #1 Album of 2026?"
    assert m_album.subtitle == "Album & track masked until reveal."

    m_gift = _find(matched_qs, "Audio Twin gift: Starlight - Muse")
    assert m_gift.category == RoundCategory.TOP_SONG_MYSTERY
    assert m_gift.track is not None and m_gift.spoiler_shield is True
    assert m_gift.prompt == "Whose 2026 Audio Twin gifted them this mystery track?"
    assert m_gift.subtitle == "Track masked until reveal."

    # Unmatched: original text fallback prompts remain intact and playable offline
    u_artist1 = _find(unmatched_qs, "#1 Artist: M83")
    assert u_artist1.track is None
    assert u_artist1.prompt == 'Who had "M83" as their #1 Artist of 2026?'

    u_artist5 = _find(unmatched_qs, "Top 5 Artist: Tame Impala")
    assert u_artist5.track is None
    assert u_artist5.prompt == 'Who had "Tame Impala" in their Top 5 Artists of 2026?'

    u_album = _find(unmatched_qs, "Top Album: Hurry Up, We're Dreaming")
    assert u_album.track is None
    assert u_album.prompt == 'Whose #1 Album of 2026 was "Hurry Up, We\'re Dreaming" by M83?'

    u_gift = _find(unmatched_qs, "Audio Twin gift: Starlight - Muse")
    assert u_gift.track is None
    assert u_gift.prompt == 'Whose 2026 Audio Twin gifted them "Starlight - Muse"?'


def test_how_many_streams_round_and_anti_spoiler_exclusion() -> None:
    subs = _rich_submissions()
    playlist = [
        TrackRef(uri="spotify:track:mc", name="Midnight City", artist="M83"),
        TrackRef(uri="spotify:track:br", name="Bohemian Rhapsody", artist="Queen"),
        TrackRef(uri="spotify:track:es", name="Espresso", artist="Sabrina Carpenter"),
        TrackRef(uri="spotify:track:tm", name="Take Me to Church", artist="Hozier"),
    ]

    saw_stream_q = False
    for seed in range(1, 15):
        qs = QuizGenerator().generate(
            "q1",
            subs,
            max_questions=25,
            seed=seed,
            playlist_tracks=playlist,
            question_mix=QuestionMix.ALL_MUSIC,
        )
        stream_owners = {
            q.subject_nickname
            for q in qs
            if q.kind == QuestionKind.NUMERIC_GUESS and q.numeric_unit == "streams"
        }
        top1_mystery_owners = {
            q.subject_nickname for q in qs if q.prompt == "Whose #1 Song of 2026 is playing?"
        }
        # Anti-spoiler rule: never both #1 Song mystery AND #1 Song stream count for same person
        assert stream_owners.isdisjoint(top1_mystery_owners)
        if stream_owners:
            saw_stream_q = True
            stream_q = next(
                q
                for q in qs
                if q.kind == QuestionKind.NUMERIC_GUESS and q.numeric_unit == "streams"
            )
            assert stream_q.category == RoundCategory.TOP_SONG_MYSTERY
            assert stream_q.spoiler_shield is True
            assert stream_q.track is not None
            assert stream_q.prompt == (
                f"How many times did {stream_q.subject_nickname} stream this #1 song in 2026?"
            )
            assert (
                stream_q.subtitle
                == "Listen while you dial in your guess — track reveals after voting."
            )
            assert stream_q.numeric_min is not None and stream_q.numeric_max is not None
            val = stream_q.correct_numeric_value or 0
            assert stream_q.numeric_min <= val <= stream_q.numeric_max
            stream_q.validate()

    assert saw_stream_q

    # Without a matched track, fallback prompt names the song cleanly
    qs_unmatched = QuizGenerator().generate(
        "q1", subs, max_questions=25, seed=1, playlist_tracks=[], question_mix=QuestionMix.ALL_MUSIC
    )
    unmatched_stream = next(
        q
        for q in qs_unmatched
        if q.kind == QuestionKind.NUMERIC_GUESS and q.numeric_unit == "streams"
    )
    assert unmatched_stream.track is None
    assert '"' in unmatched_stream.prompt
    assert unmatched_stream.spoiler_shield is True


def test_shared_pair_and_rank_showdown_rounds_for_songs_and_artists() -> None:
    subs = _rich_submissions()
    playlist = [
        TrackRef(uri="spotify:track:shared-song", name="Shared Hit", artist="Daft Punk"),
        TrackRef(uri="spotify:track:shared-band-1", name="Anthem", artist="Shared Band"),
        TrackRef(uri="spotify:track:shared-band-2", name="Encore", artist="Shared Band"),
    ]

    qs = QuizGenerator().generate(
        "q1",
        subs,
        max_questions=40,
        seed=9,
        playlist_tracks=playlist,
        question_mix=QuestionMix.ALL_MUSIC,
    )

    # Shared song pair (Alice #3 & Bob #2) -> 4 options, matched & masked
    song_pair = next(
        q
        for q in qs
        if q.category == RoundCategory.TOP_SONG_MYSTERY
        and q.reveal_detail
        and 'Shared track "Shared Hit - Daft Punk"' in q.reveal_detail
    )
    assert song_pair.prompt == "Which TWO teammates both had this track in their 2026 Top 5?"
    assert song_pair.spoiler_shield is True
    assert song_pair.track is not None and song_pair.track.uri == "spotify:track:shared-song"
    assert len(song_pair.options) == 4
    correct_pair = song_pair.options[song_pair.correct_option_index or 0]
    assert set(correct_pair.split(" & ")) == {"Alice", "Bob"}
    for idx, opt in enumerate(song_pair.options):
        if idx != song_pair.correct_option_index:
            assert set(opt.split(" & ")) != {"Alice", "Bob"}
    song_pair.validate()

    # Shared song rank showdown (Bob #2 beats Alice #3) -> 2 options, matched & masked
    song_rank = next(
        q
        for q in qs
        if q.category == RoundCategory.TOP_SONG_MYSTERY
        and q.reveal_detail
        and "Bob had Shared Hit - Daft Punk at #2 vs Alice at #3." in q.reveal_detail
    )
    assert len(song_rank.options) == 2
    assert set(song_rank.options) == {"Alice", "Bob"}
    assert song_rank.options[song_rank.correct_option_index or 0] == "Bob"
    assert "this track" in song_rank.prompt
    assert "Shared Hit" not in song_rank.prompt
    assert song_rank.spoiler_shield is True
    song_rank.validate()

    # Shared artist pair & rank showdown (Bob #2 beats Alice #3 on Shared Band)
    artist_pair = next(
        q
        for q in qs
        if q.category == RoundCategory.TOP_ARTIST
        and q.reveal_detail
        and 'Shared artist "Shared Band"' in q.reveal_detail
    )
    assert artist_pair.prompt == "Which TWO teammates both had this artist in their 2026 Top 5?"
    assert artist_pair.spoiler_shield is True
    assert artist_pair.track is not None
    assert artist_pair.track.uri in ("spotify:track:shared-band-1", "spotify:track:shared-band-2")
    assert len(artist_pair.options) == 4

    artist_rank = next(
        q
        for q in qs
        if q.category == RoundCategory.TOP_ARTIST
        and q.reveal_detail
        and "Bob had Shared Band at #2 vs Alice at #3." in q.reveal_detail
    )
    assert len(artist_rank.options) == 2
    assert artist_rank.options[artist_rank.correct_option_index or 0] == "Bob"
    assert "this artist" in artist_rank.prompt
    assert "Shared Band" not in artist_rank.prompt


def test_background_soundtracks_assigned_without_spoiling_mystery_tracks() -> None:
    subs = [
        WrappedSubmission(
            id="s1",
            quiz_id="q1",
            nickname="Alice",
            top_songs=["Mystery One - BandA", "Alice Deep Cut - IndieOne"],
            top_artists=["BandA", "IndieOne"],
            minutes_listened=45000,
            listening_age=28,
            sound_status="Synth Explorer",
        ),
        WrappedSubmission(
            id="s2",
            quiz_id="q1",
            nickname="Bob",
            top_songs=["Mystery Two - BandB", "Bob Deep Cut - IndieTwo"],
            top_artists=["BandB", "IndieTwo"],
            minutes_listened=31000,
            listening_age=54,
            sound_status="Classic Rocker",
        ),
    ]
    playlist = [
        TrackRef(uri="spotify:track:m1", name="Mystery One", artist="BandA"),
        TrackRef(uri="spotify:track:m2", name="Mystery Two", artist="BandB"),
        TrackRef(uri="spotify:track:bg1", name="Alice Deep Cut", artist="IndieOne"),
        TrackRef(uri="spotify:track:bg2", name="Bob Deep Cut", artist="IndieTwo"),
    ]

    qs, targets = QuizGenerator().generate_with_song_targets(
        "q1",
        subs,
        max_questions=10,
        seed=4,
        playlist_tracks=playlist,
        question_mix=QuestionMix.BALANCED,
    )

    main_uris = {
        q.track.uri
        for q in qs
        if q.track is not None and q.id in targets and not targets[q.id].is_background
    }
    bg_qs = [q for q in qs if q.id in targets and targets[q.id].is_background]
    assert bg_qs, "Expected stat/vibe questions to receive background soundtracks"

    for q in bg_qs:
        assert targets[q.id].masked_subtitle is None
        assert targets[q.id].masked_prompt is None
        if q.track is not None:
            assert q.spoiler_shield is True
            assert q.track.uri not in main_uris

    # Subject-named minutes question prefers that subject's own unused #2 song & keeps subtitle
    named_minutes = [
        q
        for q in bg_qs
        if q.kind == QuestionKind.NUMERIC_GUESS and q.numeric_unit == "minutes"
    ]
    for q in named_minutes:
        assert q.subtitle == "Closest guess wins big points"
        if q.subject_nickname == "Alice" and q.track is not None:
            assert q.track.uri == "spotify:track:bg1"
        elif q.subject_nickname == "Bob" and q.track is not None:
            assert q.track.uri == "spotify:track:bg2"

    # Hidden-subject vibe/age question must NOT pick the hidden subject's own track
    hidden_qs = [
        q
        for q in bg_qs
        if q.subject_nickname and q.subject_nickname.lower() not in q.prompt.lower()
    ]
    for q in hidden_qs:
        if q.track is not None:
            if q.subject_nickname == "Alice":
                assert q.track.uri != "spotify:track:bg1"
            elif q.subject_nickname == "Bob":
                assert q.track.uri != "spotify:track:bg2"
