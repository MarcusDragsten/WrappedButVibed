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


def test_no_stream_count_or_audio_twin_location_rounds() -> None:
    subs = _rich_submissions()
    playlist = [
        TrackRef(uri="spotify:track:mc", name="Midnight City", artist="M83"),
        TrackRef(uri="spotify:track:br", name="Bohemian Rhapsody", artist="Queen"),
        TrackRef(uri="spotify:track:es", name="Espresso", artist="Sabrina Carpenter"),
        TrackRef(uri="spotify:track:tm", name="Take Me to Church", artist="Hozier"),
    ]

    for mix in (QuestionMix.ALL_MUSIC, QuestionMix.MUSIC_HEAVY, QuestionMix.BALANCED):
        qs = QuizGenerator().generate(
            "q1",
            subs,
            max_questions=40,
            seed=7,
            playlist_tracks=playlist,
            question_mix=mix,
        )
        assert not any(
            q.kind == QuestionKind.NUMERIC_GUESS and q.numeric_unit == "streams" for q in qs
        )
        assert not any("Audio Twin lives in" in q.prompt for q in qs)

    qs_music = QuizGenerator().generate(
        "q1",
        subs,
        max_questions=25,
        seed=7,
        playlist_tracks=playlist,
        question_mix=QuestionMix.ALL_MUSIC,
    )
    top1_song_qs = [q for q in qs_music if q.prompt == "Whose #1 Song of 2026 is playing?"]
    assert {q.subject_nickname for q in top1_song_qs} == {"Alice", "Bob", "Cara", "Dan"}
    # Stream count stays as reveal flavor text
    alice_q = next(q for q in top1_song_qs if q.subject_nickname == "Alice")
    assert alice_q.reveal_detail and "210 streams in 2026" in alice_q.reveal_detail


def test_shared_pair_rounds_for_songs_albums_and_artists_without_rank_showdown() -> None:
    subs = _rich_submissions()
    subs[0] = WrappedSubmission(
        **{
            **subs[0].__dict__,
            "top_songs": ["Midnight City - M83", "Starlight - Muse", "12 to 12 - sombr"],
            "top_album": "I Barely Know Her - sombr",
        }
    )
    subs[1] = WrappedSubmission(
        **{
            **subs[1].__dict__,
            "top_songs": ["Bohemian Rhapsody - Queen", "12 to 12 by sombr", "Yellow - Coldplay"],
            "top_album": "I Barely Know Her (Deluxe) - sombr",
        }
    )
    playlist = [
        TrackRef(uri="spotify:track:12to12", name="12 to 12", artist="sombr"),
        TrackRef(
            uri="spotify:track:sombr-alb",
            name="undressed",
            artist="sombr",
            album_name="I Barely Know Her",
        ),
        TrackRef(uri="spotify:track:shared-band-1", name="Anthem", artist="Shared Band"),
        TrackRef(uri="spotify:track:shared-band-2", name="Encore", artist="Shared Band"),
    ]

    qs, targets = QuizGenerator().generate_with_song_targets(
        "q1",
        subs,
        max_questions=40,
        seed=9,
        playlist_tracks=playlist,
        question_mix=QuestionMix.ALL_MUSIC,
    )

    # Zero rank-showdown rounds
    assert not any("who ranked" in q.prompt.lower() for q in qs)

    # Shared song pair matches across " - " vs " by " separator (aligned with Team Wrapped)
    song_pair = next(
        q
        for q in qs
        if q.category == RoundCategory.TOP_SONG_MYSTERY
        and q.reveal_detail
        and 'Shared track "12 to 12 - sombr"' in q.reveal_detail
    )
    assert song_pair.prompt == "Which TWO teammates both had this track in their 2026 Top 5?"
    assert song_pair.spoiler_shield is True
    assert song_pair.track is not None and song_pair.track.uri == "spotify:track:12to12"
    assert len(song_pair.options) == 4
    assert set(song_pair.options[song_pair.correct_option_index or 0].split(" & ")) == {
        "Alice",
        "Bob",
    }
    song_pair.validate()

    # Shared #1 Album pair matches across "(Deluxe)" edition suffix
    album_pair = next(
        q
        for q in qs
        if q.category == RoundCategory.TOP_ARTIST
        and q.reveal_detail
        and 'Shared #1 Album "I Barely Know Her' in q.reveal_detail
    )
    assert album_pair.prompt == "Listen closely — which TWO teammates shared this #1 Album of 2026?"
    assert album_pair.spoiler_shield is True
    assert album_pair.track is not None and album_pair.track.uri == "spotify:track:sombr-alb"
    assert set(album_pair.options[album_pair.correct_option_index or 0].split(" & ")) == {
        "Alice",
        "Bob",
    }
    album_pair.validate()

    # Shared artist pair still works and attaches a lead track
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

    # No song/album/artist target is duplicated across two regular music rounds
    seen_targets: set[tuple[str, str]] = set()
    for q in qs:
        if q.category == RoundCategory.MYSTERY_PROFILE:
            continue
        t = targets.get(q.id)
        if t is None or t.is_background:
            continue
        key = (t.kind, t.query.lower())
        assert key not in seen_targets, f"Duplicate target {key}"
        seen_targets.add(key)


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


def test_match_artist_track_rejects_features_and_prefers_solo_lead() -> None:
    from wrapped_quiz.domain.quiz_generator import match_artist_track

    feature_only = TrackRef(
        uri="spotify:track:vogue",
        name="VOGUE (feat. Tame Impala & FKA Twigs)",
        artist="Don Toliver, Tame Impala, FKA twigs",
    )
    lead_collab = TrackRef(
        uri="spotify:track:collab",
        name="Turn Up The Sunshine (feat. Diana Ross)",
        artist="Tame Impala, Diana Ross",
    )
    solo_lead = TrackRef(
        uri="spotify:track:solo",
        name="Let It Happen",
        artist="Tame Impala",
    )

    # Rejects track where target artist is only a featured/secondary credit
    assert match_artist_track("Tame Impala", [feature_only]) is None

    # Prefers solo lead ahead of lead-with-collaborator even if collab ranks first
    assert (
        match_artist_track("Tame Impala", [feature_only, lead_collab, solo_lead]) == solo_lead
    )
    assert match_artist_track("Tame Impala", [feature_only, lead_collab]) == lead_collab

    # Comma-containing lead artist names match cleanly while secondary guest is rejected
    tyler_collab = TrackRef(
        uri="spotify:track:tyler",
        name="See You Again",
        artist="Tyler, The Creator, Kali Uchis",
    )
    assert match_artist_track("Tyler, The Creator", [tyler_collab]) == tyler_collab
    assert match_artist_track("Kali Uchis", [tyler_collab]) is None


def test_21_submissions_45_questions_all_music_fair_coverage_and_music_priority() -> None:
    from collections import Counter

    subs = []
    for i in range(21):
        # Members 0 & 1 share #1 Artist ("sombr"), #1 Album, and a Top 5 song
        if i in (0, 1):
            top_artists = ["sombr", f"AltArtist{i}"]
            top_album = (
                "I Barely Know Her - sombr" if i == 0 else "I Barely Know Her (Deluxe) - sombr"
            )
            top_songs = [f"Song{i} - Artist{i}", "12 to 12 - sombr", f"Deep{i} - Artist{i}"]
        else:
            top_artists = [f"Artist{i}", f"AltArtist{i}"]
            top_album = f"Album{i} - Artist{i}"
            top_songs = [f"Song{i} - Artist{i}", f"TrackB{i} - Artist{i}", f"Deep{i} - Artist{i}"]
        subs.append(
            WrappedSubmission(
                id=f"s{i}",
                quiz_id="q21",
                nickname=f"Member{i:02d}",
                top_songs=top_songs,
                top_artists=top_artists,
                top_genres=[f"Genre{i}", "Pop"],
                top_album=top_album,
                intro_track=f"Intro{i} - IntroArtist{i}",
                top_song_play_count=80 + i * 5,
                minutes_listened=25000 + i * 1500,
                listening_age=20 + i,
                sound_status=f"Status{i}",
                listening_place=f"Place{i}",
                year_as_book=f"Book{i}",
                audio_twin_location=f"City{i}, Country",
                songs_count=400 + i * 20,
                artists_count=150 + i * 10,
                genres_count=30 + i,
            )
        )

    qs = QuizGenerator().generate(
        "q21",
        subs,
        max_questions=45,
        seed=42,
        question_mix=QuestionMix.ALL_MUSIC,
    )
    assert len(qs) == 45

    regular = [q for q in qs if q.category != RoundCategory.MYSTERY_PROFILE]
    # Pure music completely fills regular slots before any MINUTES_AND_AGE / VIBE / SUPERLATIVES
    assert all(
        q.category in (RoundCategory.TOP_SONG_MYSTERY, RoundCategory.TOP_ARTIST) for q in regular
    )
    assert not any(q.category == RoundCategory.MINUTES_AND_AGE for q in regular)
    assert not any(
        q.kind == QuestionKind.NUMERIC_GUESS and q.numeric_unit == "streams" for q in qs
    )
    assert not any("Audio Twin lives in" in q.prompt for q in qs)
    assert not any("who ranked" in q.prompt.lower() for q in qs)

    # Every teammate has balanced coverage (2-3 questions, zero teammates stuck at 1)
    counts = Counter(q.subject_nickname for q in qs if q.subject_nickname)
    assert set(counts.keys()) == {s.nickname for s in subs}
    assert min(counts.values()) >= 2
    assert max(counts.values()) <= 3

    # Every teammate with a unique #1 Song got their #1 Song question; every teammate with a
    # unique #1 Artist got their #1 Artist question
    top1_song_nicks = {
        q.subject_nickname for q in regular if q.prompt == "Whose #1 Song of 2026 is playing?"
    }
    top1_artist_nicks = {
        q.subject_nickname
        for q in regular
        if q.category == RoundCategory.TOP_ARTIST
        and q.reveal_detail
        and q.reveal_detail.startswith("#1 Artist:")
    }
    assert top1_song_nicks == {s.nickname for s in subs}
    assert top1_artist_nicks == {f"Member{i:02d}" for i in range(2, 21)}

    # With 50 questions (45 regular slots), shared Top 5 song & shared #1 Album both surface!
    qs50 = QuizGenerator().generate(
        "q21", subs, max_questions=50, seed=42, question_mix=QuestionMix.ALL_MUSIC
    )
    details50 = [q.reveal_detail or "" for q in qs50]
    assert any('Shared track "12 to 12 - sombr"' in d for d in details50)
    assert any('Shared #1 Album "I Barely Know Her' in d for d in details50)


def test_defaults_and_all_music_excludes_superlatives_genres() -> None:
    from wrapped_quiz.domain.entities import ScoringConfig
    from wrapped_quiz.presentation.schemas import GenerateQuestionsSchema, ScoringConfigSchema

    # Default timer is 30s and default question mix is ALL_MUSIC
    assert ScoringConfig().default_timer_seconds == 30
    assert ScoringConfigSchema().default_timer_seconds == 30
    assert GenerateQuestionsSchema().question_mix == QuestionMix.ALL_MUSIC

    # Even when requesting more questions than pure music available, ALL_MUSIC excludes
    # SUPERLATIVES_GENRES (e.g. "Who listened to the MOST different songs in 2026?")
    subs = _rich_submissions()
    qs_default = QuizGenerator().generate("q1", subs, max_questions=60, seed=5)
    assert not any(q.category == RoundCategory.SUPERLATIVES_GENRES for q in qs_default)

    # MUSIC_HEAVY and BALANCED still include SUPERLATIVES_GENRES
    qs_balanced = QuizGenerator().generate(
        "q1", subs, max_questions=40, seed=5, question_mix=QuestionMix.BALANCED
    )
    assert any(q.category == RoundCategory.SUPERLATIVES_GENRES for q in qs_balanced)


