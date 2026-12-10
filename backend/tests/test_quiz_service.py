from __future__ import annotations

import pytest

from wrapped_quiz.application.quiz_service import QuizService
from wrapped_quiz.domain.entities import (
    Question,
    QuestionKind,
    QuestionMix,
    Quiz,
    RoundCategory,
    TrackRef,
    WrappedSubmission,
)
from wrapped_quiz.infrastructure.spotify import SpotifyAPIError


class _QuizRepo:
    def __init__(self, quiz: Quiz) -> None:
        self.quiz = quiz

    async def get(self, quiz_id: str) -> Quiz | None:
        return self.quiz if quiz_id == self.quiz.id else None


class _SubmissionRepo:
    def __init__(self, subs: list[WrappedSubmission]) -> None:
        self.subs = subs

    async def list_by_quiz(self, quiz_id: str) -> list[WrappedSubmission]:
        return list(self.subs)


class _QuestionRepo:
    def __init__(self) -> None:
        self.saved: list[Question] = []

    async def replace_all(self, quiz_id: str, questions: list[Question]) -> list[Question]:
        self.saved = list(questions)
        return list(questions)


def _service(subs: list[WrappedSubmission]) -> QuizService:
    quiz = Quiz(id="qz1", host_id="host1", title="Test Quiz", intake_token="tok")
    return QuizService(
        quizzes=_QuizRepo(quiz),  # type: ignore[arg-type]
        submissions=_SubmissionRepo(subs),  # type: ignore[arg-type]
        questions=_QuestionRepo(),  # type: ignore[arg-type]
    )


@pytest.mark.asyncio
async def test_auto_match_runs_main_first_and_background_second_without_uri_reuse() -> None:
    subs = [
        WrappedSubmission(
            id="s1",
            quiz_id="qz1",
            nickname="Alice",
            top_songs=["Midnight City - M83", "Alice Mood - IndieOne"],
            top_artists=["M83", "IndieOne"],
            top_album="Hurry Up, We're Dreaming - M83",
            audio_twin_gift_song="Starlight - Muse",
            minutes_listened=45000,
            listening_age=28,
        ),
        WrappedSubmission(
            id="s2",
            quiz_id="qz1",
            nickname="Bob",
            top_songs=["Bohemian Rhapsody - Queen", "Bob Mood - IndieTwo"],
            top_artists=["Queen", "IndieTwo"],
            top_album="A Night at the Opera - Queen",
            minutes_listened=28000,
            listening_age=52,
        ),
    ]
    service = _service(subs)
    searched: list[str] = []

    catalog: dict[str, list[TrackRef]] = {
        "Midnight City - M83": [
            TrackRef(
                uri="spotify:track:m83-mc",
                name="Midnight City",
                artist="M83",
                album_name="Hurry Up, We're Dreaming",
            ),
        ],
        "Bohemian Rhapsody - Queen": [
            TrackRef(
                uri="spotify:track:q-br",
                name="Bohemian Rhapsody",
                artist="Queen",
                album_name="A Night at the Opera",
            ),
        ],
        "Starlight - Muse": [
            TrackRef(uri="spotify:track:muse-star", name="Starlight", artist="Muse"),
        ],
        'album:"Hurry Up, We\'re Dreaming" artist:"M83"': [
            TrackRef(
                uri="spotify:track:m83-wait",
                name="Wait",
                artist="M83",
                album_name="Hurry Up, We're Dreaming",
            ),
        ],
        'album:"A Night at the Opera" artist:"Queen"': [
            TrackRef(
                uri="spotify:track:q-love",
                name="Love Of My Life",
                artist="Queen",
                album_name="A Night at the Opera",
            ),
        ],
        'artist:"M83"': [
            TrackRef(uri="spotify:track:m83-reunion", name="Reunion", artist="M83"),
        ],
        'artist:"Queen"': [
            TrackRef(uri="spotify:track:q-wwry", name="We Will Rock You", artist="Queen"),
        ],
        "Alice Mood - IndieOne": [
            TrackRef(uri="spotify:track:bg-alice", name="Alice Mood", artist="IndieOne"),
        ],
        "Bob Mood - IndieTwo": [
            TrackRef(uri="spotify:track:bg-bob", name="Bob Mood", artist="IndieTwo"),
        ],
    }

    async def fake_search(query: str) -> list[TrackRef]:
        searched.append(query)
        return catalog.get(query, [])

    qs = await service.generate_questions(
        "qz1",
        "host1",
        max_questions=8,
        seed=7,
        track_searcher=fake_search,
        question_mix=QuestionMix.BALANCED,
    )

    # Every matched track in the entire quiz must have spoiler_shield=True and unique URI
    matched_qs = [q for q in qs if q.track is not None]
    assert matched_qs
    assert all(q.spoiler_shield is True for q in matched_qs)
    uris = [q.track.uri for q in matched_qs if q.track is not None]
    assert len(uris) == len(set(uris))

    # Background stat/vibe questions preserve their helpful subtitles while playing masked audio
    bg_matched = [
        q
        for q in matched_qs
        if q.category
        not in (RoundCategory.TOP_SONG_MYSTERY, RoundCategory.TOP_ARTIST)
    ]
    assert bg_matched
    for q in bg_matched:
        if q.kind == QuestionKind.NUMERIC_GUESS:
            assert q.subtitle in (
                "Closest guess wins big points",
                "Dial in your closest age guess",
            )

    # Main music searches happen before background soundtrack searches
    bg_indices = [
        searched.index(q)
        for q in ("Alice Mood - IndieOne", "Bob Mood - IndieTwo")
        if q in searched
    ]
    main_indices = [
        searched.index(q)
        for q in ("Midnight City - M83", "Bohemian Rhapsody - Queen", 'artist:"M83"')
        if q in searched
    ]
    if bg_indices and main_indices:
        assert max(main_indices) < min(bg_indices)


@pytest.mark.asyncio
async def test_auto_match_skips_background_pass_when_rate_limited() -> None:
    subs = [
        WrappedSubmission(
            id="s1",
            quiz_id="qz1",
            nickname="Alice",
            top_songs=["Midnight City - M83", "Alice Mood - IndieOne"],
            top_artists=["M83", "IndieOne"],
            minutes_listened=45000,
        ),
        WrappedSubmission(
            id="s2",
            quiz_id="qz1",
            nickname="Bob",
            top_songs=["Bohemian Rhapsody - Queen", "Bob Mood - IndieTwo"],
            top_artists=["Queen", "IndieTwo"],
            minutes_listened=28000,
        ),
    ]
    service = _service(subs)
    searched: list[str] = []

    async def rate_limited_search(query: str) -> list[TrackRef]:
        searched.append(query)
        raise SpotifyAPIError(429, "Too Many Requests")

    qs = await service.generate_questions(
        "qz1",
        "host1",
        max_questions=10,
        seed=3,
        track_searcher=rate_limited_search,
        question_mix=QuestionMix.BALANCED,
    )

    assert qs
    assert "Alice Mood - IndieOne" not in searched
    assert "Bob Mood - IndieTwo" not in searched
    # Unmatched #1 Artist keeps its readable text fallback prompt
    artist_qs = [q for q in qs if q.category == RoundCategory.TOP_ARTIST]
    assert all(q.track is None and '"' in q.prompt for q in artist_qs)
