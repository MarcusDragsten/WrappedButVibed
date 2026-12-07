from __future__ import annotations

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
