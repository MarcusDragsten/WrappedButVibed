from __future__ import annotations

import asyncio
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from wrapped_quiz.application.quiz_service import QuizService
from wrapped_quiz.domain.data_quality import find_format_hints, find_fuzzy_clusters
from wrapped_quiz.domain.entities import Quiz, TrackRef, WrappedSubmission
from wrapped_quiz.infrastructure.config import Settings
from wrapped_quiz.infrastructure.spotify import SpotifyAPIError
from wrapped_quiz.presentation.app import create_app


class _InMemoryQuizRepo:
    def __init__(self, quiz: Quiz) -> None:
        self._quiz = quiz

    async def get(self, quiz_id: str) -> Quiz | None:
        return self._quiz if quiz_id == self._quiz.id else None


class _InMemorySubmissionRepo:
    def __init__(self, submissions: list[WrappedSubmission]) -> None:
        self._items = {s.id: s for s in submissions}

    async def list_by_quiz(self, quiz_id: str) -> list[WrappedSubmission]:
        return [s for s in self._items.values() if s.quiz_id == quiz_id]

    async def update(self, submission: WrappedSubmission) -> WrappedSubmission:
        self._items[submission.id] = submission
        return submission


class _DummyQuestionRepo:
    pass


def _make_quiz() -> Quiz:
    return Quiz(id="q1", host_id="h1", title="Wrapped 2026", intake_token="tok")


def test_fuzzy_clusters_catch_typos_and_avoid_false_positives() -> None:
    submissions = [
        WrappedSubmission(
            id="s1",
            quiz_id="q1",
            nickname="Alice",
            top_artists=["Kendrick Lamar", "M83", "Fred again.."],
            top_genres=["Synthpop", "Pop"],
            top_songs=["Cruel Summer - Taylor Swift", "Midnight City - M83"],
            top_album="After Hours - The Weeknd",
            listening_place="Neon Subway",
        ),
        WrappedSubmission(
            id="s2",
            quiz_id="q1",
            nickname="Bob",
            top_artists=["Kendrik Lamar", "M84", "fred again.."],
            top_genres=["Synth Pop", "Rap"],
            top_songs=["Blank Space - Taylor Swift", "Midnght City - M83"],
            top_album="After Hourz - The Weeknd",
            listening_place="Neon Subwy",
        ),
        WrappedSubmission(
            id="s3",
            quiz_id="q1",
            nickname="Cara",
            top_artists=["Kendrick Lamar", "SZA"],
            top_genres=["Synthpop"],
            top_songs=["Midnight City - M83"],
        ),
        WrappedSubmission(
            id="s4",
            quiz_id="q1",
            nickname="Dan",
            top_artists=["Sia"],
            top_songs=["Midnight City"],
            intro_track="Day One",
            top_album="Blonde",
        ),
    ]

    clusters = find_fuzzy_clusters(submissions)
    by_field = {c.field: c for c in clusters}

    assert set(by_field.keys()) == {
        "top_artists",
        "top_songs",
        "top_genres",
        "top_album",
        "listening_place",
    }

    # Kendrick Lamar wins canonical over Kendrik Lamar; M83/M84, SZA/Sia, Fred again.. ignored.
    artist_cluster = by_field["top_artists"]
    assert artist_cluster.suggested_canonical == "Kendrick Lamar"
    assert {v.value for v in artist_cluster.variants} == {"Kendrick Lamar", "Kendrik Lamar"}

    # Two different Taylor Swift songs were NOT clustered; Midnight City variants were unified.
    song_cluster = by_field["top_songs"]
    assert song_cluster.suggested_canonical == "Midnight City - M83"
    assert {v.value for v in song_cluster.variants} == {
        "Midnight City - M83",
        "Midnght City - M83",
        "Midnight City",
    }

    # Compound genre typo caught; Pop vs Rap ignored.
    genre_cluster = by_field["top_genres"]
    assert genre_cluster.suggested_canonical == "Synthpop"
    assert {v.value for v in genre_cluster.variants} == {"Synthpop", "Synth Pop"}

    # Format hints flag missing " - Artist" entries.
    hints = find_format_hints(submissions)
    assert {(h.submission_id, h.field) for h in hints} == {
        ("s4", "top_songs"),
        ("s4", "intro_track"),
        ("s4", "top_album"),
    }


@pytest.mark.asyncio
async def test_audit_submissions_spotify_verify_matched_diff_unmatched_and_429() -> None:
    subs = [
        WrappedSubmission(
            id="s1",
            quiz_id="q1",
            nickname="Alice",
            top_songs=["Midnight City"],  # missing artist -> spelling_diff
            intro_track="Espresso - Sabrina Carpenter",  # exact -> matched
            top_album="After Hours",  # missing artist -> spelling_diff
            top_artists=["Kendrik Lamar"],  # typo -> spelling_diff
            audio_twin_gift_song="Nonexistent Track 99999 - Nobody",  # unmatched
        ),
        WrappedSubmission(
            id="s2",
            quiz_id="q1",
            nickname="Bob",
            top_songs=["Midnight City"],  # duplicate lookup should be deduplicated
            top_artists=["M83"],  # exact -> matched
        ),
    ]
    service = QuizService(
        _InMemoryQuizRepo(_make_quiz()),  # type: ignore[arg-type]
        _InMemorySubmissionRepo(subs),  # type: ignore[arg-type]
        _DummyQuestionRepo(),  # type: ignore[arg-type]
    )

    seen_queries: list[str] = []

    async def fake_search(query: str) -> list[TrackRef]:
        seen_queries.append(query)
        q_low = query.lower()
        if "midnight city" in q_low:
            return [
                TrackRef(
                    uri="spotify:track:m83",
                    name="Midnight City",
                    artist="M83",
                    album_name="Hurry Up, We're Dreaming",
                )
            ]
        if "espresso" in q_low:
            return [
                TrackRef(
                    uri="spotify:track:esp",
                    name="Espresso",
                    artist="Sabrina Carpenter",
                    album_name="Short n' Sweet",
                )
            ]
        if "after hours" in q_low:
            return [
                TrackRef(
                    uri="spotify:track:ah",
                    name="Blinding Lights",
                    artist="The Weeknd",
                    album_name="After Hours",
                )
            ]
        if "kendrik lamar" in q_low:
            if query.startswith('artist:"'):
                return []
            return [
                TrackRef(
                    uri="spotify:track:kl",
                    name="HUMBLE.",
                    artist="Kendrick Lamar",
                    album_name="DAMN.",
                )
            ]
        if "m83" in q_low:
            return [
                TrackRef(
                    uri="spotify:track:m83",
                    name="Midnight City",
                    artist="M83",
                )
            ]
        return []

    report = await service.audit_submissions(
        "q1",
        "h1",
        track_searcher=fake_search,
        verify_spotify=True,
    )

    assert report.spotify_connected is True
    assert report.rate_limited is False
    # "Midnight City" appears twice across s1/s2 but should only be searched once.
    assert sum(1 for q in seen_queries if q.lower() == "midnight city") == 1

    by_key = {(c.submission_id, c.field): c for c in report.spotify_checks}
    assert by_key[("s1", "intro_track")].status == "matched"
    assert by_key[("s2", "top_artists")].status == "matched"

    assert by_key[("s1", "top_songs")].status == "spelling_diff"
    assert by_key[("s1", "top_songs")].suggested_value == "Midnight City - M83"

    assert by_key[("s1", "top_album")].status == "spelling_diff"
    assert by_key[("s1", "top_album")].suggested_value == "After Hours - The Weeknd"

    assert by_key[("s1", "top_artists")].status == "spelling_diff"
    assert by_key[("s1", "top_artists")].suggested_value == "Kendrick Lamar"

    assert by_key[("s1", "audio_twin_gift_song")].status == "unmatched"
    assert report.matched_count == 2
    assert report.spelling_diff_count == 4
    assert report.unmatched_count == 1

    # Verify graceful 429 rate-limit handling short-circuits further requests.
    call_count = 0

    async def rate_limited_search(query: str) -> list[TrackRef]:
        nonlocal call_count
        call_count += 1
        raise SpotifyAPIError(429, "Rate limited")

    rl_report = await service.audit_submissions(
        "q1",
        "h1",
        track_searcher=rate_limited_search,
        verify_spotify=True,
    )
    assert rl_report.rate_limited is True
    assert rl_report.unmatched_count == len(rl_report.spotify_checks)
    assert call_count <= 4


@pytest.mark.asyncio
async def test_unify_submission_values_list_and_scalar_fields() -> None:
    subs = [
        WrappedSubmission(
            id="s1",
            quiz_id="q1",
            nickname="Alice",
            top_artists=["Kendrik Lamar", "Kendrick Lamar", "M83"],
            top_songs=["Midnight City"],
            top_genres=["Synth Pop"],
            top_album="After Hourz - The Weeknd",
            intro_track="Day One",
            listening_place="Neon Subwy",
        ),
        WrappedSubmission(
            id="s2",
            quiz_id="q1",
            nickname="Bob",
            top_artists=["Kendrik Lamar", "Queen"],
            top_songs=["Midnight City"],
            top_genres=["Synth Pop"],
            top_album="After Hourz - The Weeknd",
            listening_place="Neon Subway",
        ),
    ]
    service = QuizService(
        _InMemoryQuizRepo(_make_quiz()),  # type: ignore[arg-type]
        _InMemorySubmissionRepo(subs),  # type: ignore[arg-type]
        _DummyQuestionRepo(),  # type: ignore[arg-type]
    )

    # List field unify deduplicates within Alice's list and updates both Alice and Bob.
    count, updated = await service.unify_submission_values(
        "q1",
        "h1",
        field="top_artists",
        from_values=["Kendrik Lamar", "Kendrick Lamar"],
        to_value="Kendrick Lamar",
    )
    assert count == 2
    by_id = {s.id: s for s in updated}
    assert by_id["s1"].top_artists == ["Kendrick Lamar", "M83"]
    assert by_id["s2"].top_artists == ["Kendrick Lamar", "Queen"]

    # Scoped unify (submission_ids) updates only Alice's top_songs, leaving Bob untouched.
    count, updated = await service.unify_submission_values(
        "q1",
        "h1",
        field="top_songs",
        from_values=["Midnight City"],
        to_value="Midnight City - M83",
        submission_ids=["s1"],
    )
    assert count == 1
    by_id = {s.id: s for s in updated}
    assert by_id["s1"].top_songs == ["Midnight City - M83"]
    assert by_id["s2"].top_songs == ["Midnight City"]

    # Scalar fields unify cleanly.
    count, updated = await service.unify_submission_values(
        "q1",
        "h1",
        field="top_album",
        from_values=["After Hourz - The Weeknd"],
        to_value="After Hours - The Weeknd",
    )
    assert count == 2
    assert all(s.top_album == "After Hours - The Weeknd" for s in updated)

    count, updated = await service.unify_submission_values(
        "q1",
        "h1",
        field="listening_place",
        from_values=["Neon Subwy"],
        to_value="Neon Subway",
    )
    assert count == 1
    assert all(s.listening_place == "Neon Subway" for s in updated)

    with pytest.raises(ValueError, match="Unsupported field"):
        await service.unify_submission_values(
            "q1",
            "h1",
            field="minutes_listened",
            from_values=["100"],
            to_value="200",
        )


def test_audit_and_unify_http_endpoints(tmp_path: Path) -> None:
    cfg = Settings(
        database_url=f"sqlite+aiosqlite:///{tmp_path / 'audit.db'}",
        app_secret="test-secret-key-for-unit-tests-only",
        dev_host_passphrase="secret-pass",
        spotify_client_id="",
    )
    app = create_app(settings=cfg)

    with TestClient(app) as client:
        assert (
            client.post(
                "/api/auth/dev-login",
                json={"passphrase": "secret-pass", "display_name": "Host"},
            ).status_code
            == 200
        )
        quiz = client.post("/api/quizzes", json={"title": "Audit Test"}).json()
        quiz_id = quiz["id"]
        token = quiz["intake_token"]

        client.post(
            f"/api/intake/{token}",
            json={"nickname": "Alice", "top_artists": ["Kendrick Lamar"], "top_songs": ["HUMBLE."]},
        )
        client.post(
            f"/api/intake/{token}",
            json={
                "nickname": "Bob",
                "top_artists": ["Kendrik Lamar"],
                "top_songs": ["DNA. - Kendrick Lamar"],
            },
        )

        audit_res = client.post(f"/api/quizzes/{quiz_id}/submissions/audit", json={})
        assert audit_res.status_code == 200
        audit = audit_res.json()
        assert audit["spotify_connected"] is False
        assert len(audit["fuzzy_clusters"]) == 1
        assert audit["fuzzy_clusters"][0]["suggested_canonical"] == "Kendrick Lamar"
        assert len(audit["format_hints"]) == 1

        unify_res = client.post(
            f"/api/quizzes/{quiz_id}/submissions/unify",
            json={
                "field": "top_artists",
                "from_values": ["Kendrik Lamar", "Kendrick Lamar"],
                "to_value": "Kendrick Lamar",
            },
        )
        assert unify_res.status_code == 200
        unify_body = unify_res.json()
        assert unify_body["updated_count"] == 1
        assert all(s["top_artists"] == ["Kendrick Lamar"] for s in unify_body["submissions"])

        audit_after = client.post(f"/api/quizzes/{quiz_id}/submissions/audit", json={}).json()
        assert audit_after["fuzzy_clusters"] == []


@pytest.mark.asyncio
async def test_audit_prefers_exact_album_over_deluxe_reissue_and_falls_back_when_needed() -> None:
    from wrapped_quiz.domain.data_quality import evaluate_spotify_match, match_spotify_candidate

    unaired = TrackRef(
        uri="spotify:track:hoz-unaired",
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
        uri="spotify:track:hoz-standard",
        name="Francesca",
        artist="Hozier",
        album_name="Unreal Unearth",
    )

    # Exact album wins over reissue subtitle and evaluates as matched (no deluxe suggestion)
    matched = match_spotify_candidate("top_album", "Unreal unearth - Hozier", [unaired, standard])
    assert matched == standard
    checked = evaluate_spotify_match(
        submission_id="s1",
        nickname="Alice",
        field="top_album",
        item_index=None,
        raw_value="Unreal unearth - Hozier",
        matched_track=matched,
    )
    assert checked.status == "matched"
    assert checked.suggested_value is None

    # Fuzzy typo fallback also prefers non-deluxe album over edition-tagged album
    fuzzy_matched = match_spotify_candidate(
        "top_album", "Unreal Unearthh - Hozier", [deluxe, standard]
    )
    assert fuzzy_matched == standard

    # When strict album search only returns a reissue subtitle, fallback search finds exact album
    subs = [
        WrappedSubmission(
            id="s1",
            quiz_id="q1",
            nickname="Alice",
            top_album="Unreal unearth - Hozier",
        )
    ]
    service = QuizService(
        _InMemoryQuizRepo(_make_quiz()),  # type: ignore[arg-type]
        _InMemorySubmissionRepo(subs),  # type: ignore[arg-type]
        _DummyQuestionRepo(),  # type: ignore[arg-type]
    )
    queries: list[str] = []

    async def fake_search(query: str) -> list[TrackRef]:
        queries.append(query)
        if query.startswith('album:"'):
            return [unaired]
        return [unaired, standard]

    report = await service.audit_submissions(
        "q1",
        "h1",
        track_searcher=fake_search,
        verify_spotify=True,
    )
    assert len(queries) == 2
    assert len(report.spotify_checks) == 1
    assert report.spotify_checks[0].status == "matched"
    assert report.spotify_checks[0].matched_track == standard


def test_listening_places_live_dataset_matches_only_true_bilingual_pairs() -> None:
    places = [
        "Bakpå en scooter kl. 00.51",
        "The back of a scooter at 12:51am",
        "Last videobutikk på jorden",
        "The last video store on earth",
        "Et åpent jorde uten dekning",
        "En båt mellom noen øyer",
        "En fest på takterrassen",
        "En konsert med bass som rister i marg og bein",
        "En T-baneplattform ved midnatt",
        "Et dansegulv med herlig kaos",
        "Et gatemarked etter mørkets frembrudd",
        "Et loft med noe ukjent som bevegde seg rett bak deg",
        "Passasjersetet",
    ]
    subs = [
        WrappedSubmission(id=f"s{i}", quiz_id="q1", nickname=f"P{i}", listening_place=place)
        for i, place in enumerate(places)
    ]

    clusters = find_fuzzy_clusters(subs)
    assert len(clusters) == 2

    grouped = [{v.value for v in c.variants} for c in clusters]
    assert {"Bakpå en scooter kl. 00.51", "The back of a scooter at 12:51am"} in grouped
    assert {"Last videobutikk på jorden", "The last video store on earth"} in grouped
    assert all(c.reason == "Cross-language match (Norwegian / English)" for c in clusters)


def test_listening_places_all_curated_bilingual_pairs_and_mixed_reason() -> None:
    pairs = [
        ("Et åpent jorde uten dekning", "An open field with no service"),
        ("En båt mellom noen øyer", "A boat between some islands"),
        ("En fest på takterrassen", "A rooftop party"),
        (
            "En konsert med bass som rister i marg og bein",
            "A concert with bass you can feel in your bones",
        ),
        ("En T-baneplattform ved midnatt", "A subway platform at midnight"),
        ("Et dansegulv med herlig kaos", "A dance floor in glorious chaos"),
        ("Et gatemarked etter mørkets frembrudd", "A street market after dark"),
        (
            "Et loft med noe ukjent som bevegde seg rett bak deg",
            "An attic where something moved right behind you",
        ),
        ("Passasjersetet", "The passenger seat"),
    ]
    subs: list[WrappedSubmission] = []
    for idx, (no_val, en_val) in enumerate(pairs):
        subs.append(
            WrappedSubmission(
                id=f"no{idx}", quiz_id="q1", nickname=f"N{idx}", listening_place=no_val
            )
        )
        subs.append(
            WrappedSubmission(
                id=f"en{idx}", quiz_id="q1", nickname=f"E{idx}", listening_place=en_val
            )
        )

    clusters = find_fuzzy_clusters(subs)
    assert len(clusters) == len(pairs)
    grouped = [{v.value for v in c.variants} for c in clusters]
    for no_val, en_val in pairs:
        assert {no_val, en_val} in grouped

    # Mixing a cross-language pair with a same-language variant labels the cluster accordingly.
    mixed_subs = [
        WrappedSubmission(
            id="m1", quiz_id="q1", nickname="A", listening_place="The last video store on earth"
        ),
        WrappedSubmission(
            id="m2", quiz_id="q1", nickname="B", listening_place="Siste videobutikk på jorden"
        ),
        WrappedSubmission(
            id="m3", quiz_id="q1", nickname="C", listening_place="Last videobutikk på jorden"
        ),
    ]
    mixed_clusters = find_fuzzy_clusters(mixed_subs)
    assert len(mixed_clusters) == 1
    assert mixed_clusters[0].reason == "Cross-language match / near-duplicate"


def test_sound_status_bilingual_matching() -> None:
    pairs = [
        ("Single", "Singel"),
        ("Married", "Gift"),
        ("Love Triangle", "Trekantdrama"),
        ("Open Relationship", "Åpent forhold"),
        ("Long-Distance Relationship", "Avstandsforhold"),
        ("It's Complicated", "Det er komplisert"),
    ]
    subs: list[WrappedSubmission] = []
    for idx, (en_val, no_val) in enumerate(pairs):
        subs.append(
            WrappedSubmission(id=f"e{idx}", quiz_id="q1", nickname=f"E{idx}", sound_status=en_val)
        )
        subs.append(
            WrappedSubmission(id=f"n{idx}", quiz_id="q1", nickname=f"N{idx}", sound_status=no_val)
        )

    clusters = find_fuzzy_clusters(subs)
    assert len(clusters) == len(pairs)
    grouped = [{v.value for v in c.variants} for c in clusters]
    for en_val, no_val in pairs:
        assert {en_val, no_val} in grouped
    assert all(c.reason == "Cross-language match (Norwegian / English)" for c in clusters)


def test_top_genres_bilingual_matching_without_cross_genre_collapse() -> None:
    subs = [
        WrappedSubmission(
            id="s1",
            quiz_id="q1",
            nickname="Alice",
            top_genres=["Norsk pop", "Norsk rap", "Klassisk", "Filmmusikk", "Norsk jazz"],
        ),
        WrappedSubmission(
            id="s2",
            quiz_id="q1",
            nickname="Bob",
            top_genres=[
                "Norwegian Pop",
                "Norwegian Rap",
                "Classical",
                "Soundtrack",
                "Norwegian Jazz",
            ],
        ),
    ]

    clusters = find_fuzzy_clusters(subs)
    assert len(clusters) == 5
    grouped = [{v.value for v in c.variants} for c in clusters]
    assert {"Norsk pop", "Norwegian Pop"} in grouped
    assert {"Norsk rap", "Norwegian Rap"} in grouped
    assert {"Klassisk", "Classical"} in grouped
    assert {"Filmmusikk", "Soundtrack"} in grouped
    assert {"Norsk jazz", "Norwegian Jazz"} in grouped
    assert all(c.reason == "Cross-language match (Norwegian / English)" for c in clusters)


def test_audio_twin_location_bilingual_matching_and_false_positive_guards() -> None:
    locations = [
        "København, Danmark",
        "Copenhagen, Denmark",
        "Reykjavik, Island",
        "Reykjavik, Iceland",
        "Tyskland",
        "Germany",
        "Oslo, Norge",
        "Bergen, Norway",
        "Moss, Norway",
        "Voss, Norway",
        "Norway",
    ]
    subs = [
        WrappedSubmission(id=f"s{i}", quiz_id="q1", nickname=f"U{i}", audio_twin_location=loc)
        for i, loc in enumerate(locations, start=1)
    ]

    clusters = find_fuzzy_clusters(subs)
    assert len(clusters) == 3
    grouped = [{v.value for v in c.variants} for c in clusters]
    assert {"København, Danmark", "Copenhagen, Denmark"} in grouped
    assert {"Reykjavik, Island", "Reykjavik, Iceland"} in grouped
    assert {"Tyskland", "Germany"} in grouped
    assert all(c.reason == "Cross-language match (Norwegian / English)" for c in clusters)


def test_layer_b_unseen_bilingual_fallback_and_new_free_text_fields() -> None:
    subs = [
        WrappedSubmission(
            id="s1",
            quiz_id="q1",
            nickname="Alice",
            listening_place="En nattbuss kl. 02.15",
            year_as_book="Sommeren ved sjøen",
            top_podcast="Joe Rogan Experience",
            intro_track="Midnight City - M83",
            audio_twin_gift_song="Cruel Summer - Taylor Swift",
        ),
        WrappedSubmission(
            id="s2",
            quiz_id="q1",
            nickname="Bob",
            listening_place="A night bus at 2:15am",
            year_as_book="The Summer by the Sea",
            top_podcast="Joe Rogan Expereince",
            intro_track="Midnght City - M83",
            audio_twin_gift_song="Blank Space - Taylor Swift",
        ),
        WrappedSubmission(
            id="s3",
            quiz_id="q1",
            nickname="Cara",
            listening_place="A night bus at 11:30pm",
        ),
    ]

    clusters = find_fuzzy_clusters(subs)
    by_field = {c.field: c for c in clusters}
    assert set(by_field.keys()) == {"listening_place", "year_as_book", "top_podcast", "intro_track"}

    # Different clock time (11:30pm) did NOT merge with 02.15 / 2:15am.
    assert {v.value for v in by_field["listening_place"].variants} == {
        "En nattbuss kl. 02.15",
        "A night bus at 2:15am",
    }
    assert by_field["listening_place"].reason == "Cross-language match (Norwegian / English)"

    assert {v.value for v in by_field["year_as_book"].variants} == {
        "Sommeren ved sjøen",
        "The Summer by the Sea",
    }
    assert by_field["year_as_book"].reason == "Cross-language match (Norwegian / English)"

    assert by_field["top_podcast"].reason == "Possible typo / near-duplicate"
    assert by_field["intro_track"].reason == "Possible typo / near-duplicate"
    # audio_twin_gift_song has two different Taylor Swift songs -> NOT clustered.
    assert "audio_twin_gift_song" not in by_field


@pytest.mark.asyncio
async def test_unify_cross_language_cluster_end_to_end() -> None:
    subs = [
        WrappedSubmission(
            id="s1",
            quiz_id="q1",
            nickname="Alice",
            listening_place="Bakpå en scooter kl. 00.51",
        ),
        WrappedSubmission(
            id="s2",
            quiz_id="q1",
            nickname="Bob",
            listening_place="The back of a scooter at 12:51am",
        ),
    ]
    service = QuizService(
        _InMemoryQuizRepo(_make_quiz()),  # type: ignore[arg-type]
        _InMemorySubmissionRepo(subs),  # type: ignore[arg-type]
        _DummyQuestionRepo(),  # type: ignore[arg-type]
    )

    before = await service.audit_submissions("q1", "h1")
    assert len(before.fuzzy_clusters) == 1
    cluster = before.fuzzy_clusters[0]
    assert cluster.reason == "Cross-language match (Norwegian / English)"

    updated_count, refreshed = await service.unify_submission_values(
        "q1",
        "h1",
        field=cluster.field,
        from_values=[v.value for v in cluster.variants],
        to_value="The back of a scooter at 12:51am",
    )
    assert updated_count == 1
    assert all(s.listening_place == "The back of a scooter at 12:51am" for s in refreshed)

    after = await service.audit_submissions("q1", "h1")
    assert after.fuzzy_clusters == []


def test_fuzzy_clusters_20_submissions_fast_and_accurate() -> None:
    places = [
        "Bakpå en scooter kl. 00.51",
        "The back of a scooter at 12:51am",
        "Last videobutikk på jorden",
        "The last video store on earth",
        "Et åpent jorde uten dekning",
        "En båt mellom noen øyer",
        "En fest på takterrassen",
        "En konsert med bass som rister i marg og bein",
        "En T-baneplattform ved midnatt",
        "Et dansegulv med herlig kaos",
        "Et gatemarked etter mørkets frembrudd",
        "Et loft med noe ukjent som bevegde seg rett bak deg",
        "Passasjersetet",
    ]
    subs = [
        WrappedSubmission(
            id=f"s{i}",
            quiz_id="q1",
            nickname=f"Player{i}",
            top_artists=[
                "Kendrik Lamar" if i == 1 else f"Artist {i}",
                "Kendrick Lamar" if i == 0 else f"Band {i}B",
                f"Singer {i}C",
                f"Group {i}D",
                f"Duo {i}E",
            ],
            top_songs=[
                f"Song {i} - Artist {i}",
                f"Track {i}B - Band {i}B",
                f"Tune {i}C - Singer {i}C",
            ],
            top_genres=[
                "Norsk pop" if i == 0 else ("Norwegian Pop" if i == 1 else f"Genre {i}A"),
                f"Subgenre {i}B",
                f"Style {i}C",
                f"Wave {i}D",
                f"Core {i}E",
            ],
            top_album=f"Album {i} - Artist {i}",
            listening_place=places[i % len(places)],
            sound_status="Singel" if i == 0 else ("Single" if i == 1 else "Married"),
            audio_twin_location="København, Danmark"
            if i == 0
            else ("Copenhagen, Denmark" if i == 1 else f"City{i}, Country{i}"),
        )
        for i in range(20)
    ]

    started = time.perf_counter()
    clusters = find_fuzzy_clusters(subs)
    elapsed = time.perf_counter() - started

    assert elapsed < 0.25, f"20-submission fuzzy clustering took {elapsed:.3f}s"
    grouped_by_field: dict[str, list[set[str]]] = {}
    for c in clusters:
        grouped_by_field.setdefault(c.field, []).append({v.value for v in c.variants})

    assert {"Kendrick Lamar", "Kendrik Lamar"} in grouped_by_field["top_artists"]
    assert {"Norsk pop", "Norwegian Pop"} in grouped_by_field["top_genres"]
    assert {"Singel", "Single"} in grouped_by_field["sound_status"]
    assert {"København, Danmark", "Copenhagen, Denmark"} in grouped_by_field[
        "audio_twin_location"
    ]
    assert {"Bakpå en scooter kl. 00.51", "The back of a scooter at 12:51am"} in grouped_by_field[
        "listening_place"
    ]
    assert {"Last videobutikk på jorden", "The last video store on earth"} in grouped_by_field[
        "listening_place"
    ]


@pytest.mark.asyncio
async def test_audit_submissions_batching_auth_short_circuit_and_deadline() -> None:
    subs = [
        WrappedSubmission(
            id="s1",
            quiz_id="q1",
            nickname="Alice",
            top_songs=["Midnight City - M83"],
            top_artists=["Kendrick Lamar"],
        ),
        WrappedSubmission(
            id="s2",
            quiz_id="q1",
            nickname="Bob",
            top_songs=["Espresso - Sabrina Carpenter"],
            top_artists=["Kendrik Lamar"],
        ),
        WrappedSubmission(
            id="s3",
            quiz_id="q1",
            nickname="Cara",
            top_songs=["Blinding Lights - The Weeknd"],
            top_artists=["The Weeknd"],
        ),
    ]
    service = QuizService(
        _InMemoryQuizRepo(_make_quiz()),  # type: ignore[arg-type]
        _InMemorySubmissionRepo(subs),  # type: ignore[arg-type]
        _DummyQuestionRepo(),  # type: ignore[arg-type]
    )

    # 1) submission_ids scopes Spotify verification to only requested submissions.
    seen_queries: list[str] = []

    async def ok_search(query: str) -> list[TrackRef]:
        seen_queries.append(query)
        if "midnight" in query.lower():
            return [TrackRef(uri="spotify:track:m83", name="Midnight City", artist="M83")]
        if "kendrick" in query.lower():
            return [TrackRef(uri="spotify:track:kl", name="HUMBLE.", artist="Kendrick Lamar")]
        return []

    scoped = await service.audit_submissions(
        "q1",
        "h1",
        track_searcher=ok_search,
        verify_spotify=True,
        submission_ids=["s1"],
    )
    assert {c.submission_id for c in scoped.spotify_checks} == {"s1"}
    assert all("espresso" not in q.lower() and "blinding" not in q.lower() for q in seen_queries)
    # Local fuzzy clusters still cover all submissions.
    assert len(scoped.fuzzy_clusters) == 1

    # 2) 401/403 short-circuits immediately without marking rate_limited.
    auth_calls = 0

    async def unauthorized_search(query: str) -> list[TrackRef]:
        nonlocal auth_calls
        auth_calls += 1
        raise SpotifyAPIError(401, "Expired token")

    auth_report = await service.audit_submissions(
        "q1",
        "h1",
        track_searcher=unauthorized_search,
        verify_spotify=True,
    )
    assert auth_report.rate_limited is False
    assert auth_calls == 1

    # 3) Time budget cuts off slow lookups cleanly and keeps partial results.
    async def slow_search(query: str) -> list[TrackRef]:
        if "midnight" in query.lower():
            return [TrackRef(uri="spotify:track:m83", name="Midnight City", artist="M83")]
        await asyncio.sleep(1.0)
        return [TrackRef(uri="spotify:track:slow", name="Slow", artist="Artist")]

    t0 = time.perf_counter()
    partial = await service.audit_submissions(
        "q1",
        "h1",
        track_searcher=slow_search,
        verify_spotify=True,
        deadline_seconds=0.05,
    )
    elapsed = time.perf_counter() - t0
    assert elapsed < 0.5
    assert partial.matched_count >= 1
    assert partial.unmatched_count >= 1


