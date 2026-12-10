from __future__ import annotations

import httpx
import pytest

from wrapped_quiz.application.quiz_service import QuizService
from wrapped_quiz.domain.entities import (
    Question,
    QuestionMix,
    Quiz,
    RoundCategory,
    TrackRef,
    WrappedSubmission,
)
from wrapped_quiz.infrastructure.spotify import SpotifyAPIError, SpotifyClient, generate_pkce_pair


class _FakeQuizRepo:
    def __init__(self, quiz: Quiz) -> None:
        self._quiz = quiz

    async def get(self, quiz_id: str) -> Quiz | None:
        return self._quiz if quiz_id == self._quiz.id else None


class _FakeSubmissionRepo:
    def __init__(self, submissions: list[WrappedSubmission]) -> None:
        self._submissions = submissions

    async def list_by_quiz(self, quiz_id: str) -> list[WrappedSubmission]:
        return list(self._submissions)


class _FakeQuestionRepo:
    def __init__(self) -> None:
        self.saved: list[Question] = []

    async def replace_all(self, quiz_id: str, questions: list[Question]) -> list[Question]:
        self.saved = list(questions)
        return list(questions)

    async def list_by_quiz(self, quiz_id: str) -> list[Question]:
        return list(self.saved)

    async def create(self, question: Question) -> Question:
        self.saved.append(question)
        return question


@pytest.mark.asyncio
async def test_spotify_2026_endpoints_and_search_limit_clamping() -> None:
    seen_requests: list[tuple[str, str]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen_requests.append((request.method, str(request.url)))
        if request.url.path == "/v1/me/playlists":
            return httpx.Response(
                200,
                json={
                    "items": [
                        {
                            "id": "pl_2026",
                            "name": "Wrapped Party 2026",
                            "owner": {"display_name": "Marcus"},
                            "collaborative": False,
                            "items": {"total": 2},
                            "images": [{"url": "https://img.example/pl.jpg"}],
                        }
                    ]
                },
            )
        if request.url.path == "/v1/playlists/pl_2026/items":
            return httpx.Response(
                200,
                json={
                    "items": [
                        {
                            "item": {
                                "type": "track",
                                "uri": "spotify:track:abc",
                                "name": "Midnight City",
                                "artists": [{"name": "M83"}],
                                "album": {
                                    "name": "Hurry Up, We're Dreaming",
                                    "images": [{"url": "https://img.example/a.jpg"}],
                                },
                                "external_urls": {"spotify": "https://open.spotify.com/track/abc"},
                            }
                        }
                    ],
                    "next": None,
                },
            )
        if request.url.path == "/v1/search":
            assert int(request.url.params["limit"]) <= 10
            return httpx.Response(
                200,
                json={
                    "tracks": {
                        "items": [
                            {
                                "uri": "spotify:track:xyz",
                                "name": "Espresso",
                                "artists": [{"name": "Sabrina Carpenter"}],
                                "album": {"images": []},
                                "external_urls": {"spotify": "https://open.spotify.com/track/xyz"},
                            }
                        ]
                    }
                },
            )
        return httpx.Response(404, json={"error": "not found"})

    client = SpotifyClient(
        client_id="cid",
        redirect_uri="http://127.0.0.1:8000/api/auth/spotify/callback",
        transport=httpx.MockTransport(handler),
    )

    verifier, challenge = generate_pkce_pair()
    auth_url = client.build_authorize_url("state123", challenge)
    assert "code_challenge_method=S256" in auth_url
    assert "streaming" in auth_url
    assert "playlist-modify-private" in auth_url
    assert len(verifier) >= 43

    playlists = await client.list_user_playlists("tok")
    assert len(playlists) == 1
    assert playlists[0]["id"] == "pl_2026"

    items = await client.get_playlist_items("tok", "pl_2026")
    assert len(items) == 1
    assert items[0].name == "Midnight City"
    assert items[0].album_name == "Hurry Up, We're Dreaming"
    assert any("/v1/playlists/pl_2026/items" in url for _, url in seen_requests)
    assert not any("/tracks" in url for _, url in seen_requests)

    # Requesting limit=50 must be clamped to <= 10 per 2026 Search API
    found = await client.search_tracks("tok", "Espresso", limit=50)
    assert len(found) == 1
    assert found[0].artist == "Sabrina Carpenter"
    await client.aclose()


@pytest.mark.asyncio
async def test_spotify_client_reuses_http_client_caches_search_and_closes() -> None:
    calls = 0
    fail_once = True

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal calls, fail_once
        calls += 1
        q = request.url.params.get("q", "")
        if q == "Flaky Song" and fail_once:
            fail_once = False
            return httpx.Response(500, json={"error": "temporary"})
        return httpx.Response(
            200,
            json={
                "tracks": {
                    "items": [
                        {
                            "uri": f"spotify:track:{calls}",
                            "name": q,
                            "artists": [{"name": "Artist"}],
                            "album": {"images": []},
                        }
                    ]
                }
            },
        )

    client = SpotifyClient(
        client_id="cid",
        redirect_uri="http://127.0.0.1:8000/callback",
        transport=httpx.MockTransport(handler),
    )

    first = await client.search_tracks("tok", "Midnight City", limit=5)
    http_instance = client._client
    assert http_instance is not None
    assert not http_instance.is_closed

    # Same query with different case/whitespace hits TTL cache and reuses client.
    second = await client.search_tracks("tok", "  midnight city  ", limit=5)
    assert second == first
    assert calls == 1
    assert client._client is http_instance

    # Errors are not cached; subsequent retry succeeds using the same pooled client.
    with pytest.raises(SpotifyAPIError) as exc_info:
        await client.search_tracks("tok", "Flaky Song", limit=5)
    assert exc_info.value.status_code == 500
    recovered = await client.search_tracks("tok", "Flaky Song", limit=5)
    assert len(recovered) == 1
    assert calls == 3
    assert client._client is http_instance

    # aclose() closes the persistent client cleanly; later calls recreate it lazily.
    await client.aclose()
    assert http_instance.is_closed
    assert client._client is None
    await client.search_tracks("tok", "Another Track", limit=5)
    assert client._client is not None and client._client is not http_instance
    await client.aclose()


@pytest.mark.asyncio
async def test_spotify_create_playlist_and_chunked_add_tracks_with_legacy_fallback() -> None:
    import json

    requests_log: list[tuple[str, str, int]] = []
    use_legacy = False

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/v1/me/playlists" and request.method == "POST":
            if use_legacy:
                return httpx.Response(405, json={"error": "method not allowed"})
            return httpx.Response(
                201,
                json={
                    "id": "pl_new_2026",
                    "name": "Mixtape",
                    "external_urls": {"spotify": "https://open.spotify.com/playlist/pl_new_2026"},
                },
            )
        if request.url.path == "/v1/me" and request.method == "GET":
            return httpx.Response(200, json={"id": "user_42", "display_name": "Host"})
        if request.url.path == "/v1/users/user_42/playlists" and request.method == "POST":
            return httpx.Response(
                201,
                json={
                    "id": "pl_legacy_42",
                    "name": "Mixtape Legacy",
                    "external_urls": {"spotify": "https://open.spotify.com/playlist/pl_legacy_42"},
                },
            )
        if request.url.path == "/v1/playlists/pl_new_2026/items" and request.method == "POST":
            uris = json.loads(request.content.decode())["uris"]
            requests_log.append((request.method, request.url.path, len(uris)))
            return httpx.Response(201, json={"snapshot_id": "s"})
        if request.url.path == "/v1/playlists/pl_legacy_42/items" and request.method == "POST":
            return httpx.Response(404, json={"error": "not found"})
        if request.url.path == "/v1/playlists/pl_legacy_42/tracks" and request.method == "POST":
            uris = json.loads(request.content.decode())["uris"]
            requests_log.append((request.method, request.url.path, len(uris)))
            return httpx.Response(201, json={"snapshot_id": "s"})
        return httpx.Response(404, json={"error": "unexpected"})

    client = SpotifyClient(
        client_id="cid",
        redirect_uri="http://127.0.0.1:8000/callback",
        transport=httpx.MockTransport(handler),
    )

    # 2026 endpoint path + 125 URIs chunked into 100 + 25
    pl = await client.create_playlist("tok", name="Mixtape", description="Team", public=False)
    assert pl["id"] == "pl_new_2026"
    await client.add_tracks_to_playlist(
        "tok", "pl_new_2026", [f"spotify:track:{i}" for i in range(125)]
    )
    assert requests_log == [
        ("POST", "/v1/playlists/pl_new_2026/items", 100),
        ("POST", "/v1/playlists/pl_new_2026/items", 25),
    ]

    # Legacy fallback path when /me/playlists or /items returns 404/405
    requests_log.clear()
    use_legacy = True
    pl_legacy = await client.create_playlist("tok", name="Mixtape Legacy", public=False)
    assert pl_legacy["id"] == "pl_legacy_42"
    await client.add_tracks_to_playlist("tok", "pl_legacy_42", ["spotify:track:1"])
    assert requests_log == [("POST", "/v1/playlists/pl_legacy_42/tracks", 1)]
    await client.aclose()


def _make_service(submissions: list[WrappedSubmission]) -> QuizService:
    quiz = Quiz(id="qz1", host_id="host1", title="Test Quiz", intake_token="tok")
    return QuizService(
        quizzes=_FakeQuizRepo(quiz),  # type: ignore[arg-type]
        submissions=_FakeSubmissionRepo(submissions),  # type: ignore[arg-type]
        questions=_FakeQuestionRepo(),  # type: ignore[arg-type]
    )


@pytest.mark.asyncio
async def test_auto_match_attaches_tracks_masks_subtitle_and_respects_playlist_priority() -> None:
    subs = [
        WrappedSubmission(
            id="s1",
            quiz_id="qz1",
            nickname="Astrid",
            top_songs=["Midnight City - M83"],
            top_song_play_count=184,
            intro_track="Day One - Hans Zimmer",
            audio_twin_location="Reykjavik, Iceland",
            audio_twin_gift_song="Starlight - Muse",
        ),
        WrappedSubmission(
            id="s2",
            quiz_id="qz1",
            nickname="Henrik",
            top_songs=["Bohemian Rhapsody - Queen"],
            top_artists=["Queen"],
            intro_track="Don't Stop Me Now - Queen",
        ),
    ]
    service = _make_service(subs)

    playlist_track = TrackRef(
        uri="spotify:track:playlist-m83",
        name="Midnight City",
        artist="M83",
    )
    catalog: dict[str, list[TrackRef]] = {
        "Bohemian Rhapsody - Queen": [
            TrackRef(uri="spotify:track:cover", name="Bohemian Rhapsody", artist="Cover Band"),
            TrackRef(
                uri="spotify:track:queen",
                name="Bohemian Rhapsody - Remastered 2011",
                artist="Queen",
            ),
        ],
        "Day One - Hans Zimmer": [
            TrackRef(uri="spotify:track:dayone", name="Day One", artist="Hans Zimmer")
        ],
        "Don't Stop Me Now - Queen": [
            TrackRef(uri="spotify:track:dsmn", name="Don't Stop Me Now", artist="Queen")
        ],
        "Starlight - Muse": [
            TrackRef(uri="spotify:track:starlight", name="Starlight", artist="Muse")
        ],
    }
    searched_queries: list[str] = []

    async def fake_search(query: str) -> list[TrackRef]:
        searched_queries.append(query)
        return catalog.get(query, [])

    qs = await service.generate_questions(
        "qz1",
        "host1",
        max_questions=20,
        playlist_tracks=[playlist_track],
        seed=42,
        track_searcher=fake_search,
    )

    # Playlist match must take priority and never trigger a redundant search
    assert "Midnight City - M83" not in searched_queries
    m83_q = next(q for q in qs if q.reveal_detail and "Midnight City - M83" in q.reveal_detail)
    assert m83_q.track == playlist_track

    # Unmatched #1 Song gets matched via search, picks exact artist over cover, and masks subtitle
    bohemian_q = next(
        q for q in qs if q.reveal_detail and "Bohemian Rhapsody - Queen" in q.reveal_detail
    )
    assert bohemian_q.track is not None
    assert bohemian_q.track.uri == "spotify:track:queen"
    assert bohemian_q.subtitle == "Listen closely — track details are masked until reveal."
    assert "Bohemian Rhapsody - Queen" in (bohemian_q.reveal_detail or "")

    # Intro Track gets matched and masked
    intro_qs = [q for q in qs if "Intro Track" in q.prompt]
    assert intro_qs
    for iq in intro_qs:
        assert iq.track is not None
        assert iq.subtitle == "Track masked until reveal."

    # Audio Twin gift song round is promoted to music-backed and spoiler-shielded when matched
    gift_q = next(q for q in qs if q.reveal_detail and "Audio Twin gift:" in q.reveal_detail)
    assert gift_q.track is not None
    assert gift_q.track.uri == "spotify:track:starlight"
    assert gift_q.spoiler_shield is True
    assert gift_q.prompt == "Whose 2026 Audio Twin gifted them this mystery track?"
    assert gift_q.subtitle == "Track masked until reveal."

    # Artist question without a matching catalog result stays unmatched with text fallback
    artist_qs = [q for q in qs if q.category == RoundCategory.TOP_ARTIST]
    assert artist_qs
    assert all(q.track is None for q in artist_qs)


@pytest.mark.asyncio
async def test_auto_match_handles_errors_and_rate_limits_gracefully() -> None:
    subs = [
        WrappedSubmission(
            id="s1",
            quiz_id="qz1",
            nickname="Astrid",
            top_songs=["Midnight City - M83"],
            top_artists=["M83"],
        ),
        WrappedSubmission(
            id="s2",
            quiz_id="qz1",
            nickname="Henrik",
            top_songs=["Bohemian Rhapsody - Queen"],
            top_artists=["Queen"],
        ),
    ]
    service = _make_service(subs)

    async def failing_search(query: str) -> list[TrackRef]:
        if "Midnight" in query:
            raise SpotifyAPIError(429, "Too Many Requests")
        raise RuntimeError("network timeout")

    qs = await service.generate_questions(
        "qz1",
        "host1",
        max_questions=10,
        seed=1,
        track_searcher=failing_search,
    )
    assert len(qs) >= 2
    song_qs = [q for q in qs if q.category == RoundCategory.TOP_SONG_MYSTERY]
    assert song_qs
    for sq in song_qs:
        assert sq.track is None
        assert sq.subtitle and sq.subtitle.startswith("Mystery #1 Track:")


@pytest.mark.asyncio
async def test_auto_match_skips_reverse_mc_song_questions() -> None:
    # Eve's #1 song collides with Alice/Bob/Charlie/Dana and she has no extra stats -> reverse MC
    subs = [
        WrappedSubmission(
            id="s1",
            quiz_id="qz1",
            nickname="Alice",
            top_songs=["Espresso"],
            top_artists=["Sabrina Carpenter"],
        ),
        WrappedSubmission(
            id="s2",
            quiz_id="qz1",
            nickname="Frank",
            top_songs=["Midnight City"],
            top_artists=["M83"],
        ),
        WrappedSubmission(
            id="s3",
            quiz_id="qz1",
            nickname="Eve",
            top_songs=["Espresso"],
            top_artists=["Sabrina Carpenter"],
        ),
    ]
    service = _make_service(subs)
    searched: list[str] = []

    async def fake_search(query: str) -> list[TrackRef]:
        searched.append(query)
        return [TrackRef(uri="spotify:track:any", name=query, artist="Artist")]

    qs = await service.generate_questions(
        "qz1",
        "host1",
        max_questions=10,
        seed=7,
        track_searcher=fake_search,
    )

    reverse_mc = [q for q in qs if q.subtitle == "Pick the right #1 track"]
    assert reverse_mc
    for q in reverse_mc:
        assert q.track is None
    assert "Espresso" not in searched


@pytest.mark.asyncio
async def test_auto_match_attaches_artist_top_track_and_avoids_mystery_song_collision() -> None:
    subs = [
        WrappedSubmission(
            id="s1",
            quiz_id="qz1",
            nickname="Astrid",
            top_songs=["Midnight City - M83"],
            top_artists=["M83", "Beyoncé"],
        ),
        WrappedSubmission(
            id="s2",
            quiz_id="qz1",
            nickname="Henrik",
            top_songs=["Bohemian Rhapsody - Queen"],
            top_artists=["Queen"],
        ),
    ]
    service = _make_service(subs)
    searched: list[str] = []

    catalog: dict[str, list[TrackRef]] = {
        "Midnight City - M83": [
            TrackRef(uri="spotify:track:m83-mc", name="Midnight City", artist="M83"),
        ],
        "Bohemian Rhapsody - Queen": [
            TrackRef(uri="spotify:track:q-br", name="Bohemian Rhapsody", artist="Queen"),
        ],
        'artist:"M83"': [
            TrackRef(uri="spotify:track:m83-mc", name="Midnight City", artist="M83"),
            TrackRef(uri="spotify:track:m83-wait", name="Wait", artist="M83"),
        ],
        'artist:"Beyoncé"': [],
        "Beyoncé": [
            TrackRef(uri="spotify:track:cover", name="Halo", artist="Acoustic Cover Band"),
            TrackRef(uri="spotify:track:bey-halo", name="Halo", artist="Beyonce"),
        ],
        'artist:"Queen"': [
            TrackRef(uri="spotify:track:latifah", name="U.N.I.T.Y.", artist="Queen Latifah"),
            TrackRef(uri="spotify:track:q-br", name="Bohemian Rhapsody", artist="Queen"),
            TrackRef(uri="spotify:track:q-wwry", name="We Will Rock You", artist="Queen"),
        ],
    }

    async def fake_search(query: str) -> list[TrackRef]:
        searched.append(query)
        return catalog.get(query, [])

    qs = await service.generate_questions(
        "qz1",
        "host1",
        max_questions=10,
        seed=5,
        track_searcher=fake_search,
        question_mix=QuestionMix.ALL_MUSIC,
    )

    m83_song = next(q for q in qs if q.reveal_detail and "Midnight City" in q.reveal_detail)
    m83_artist = next(
        q
        for q in qs
        if q.category == RoundCategory.TOP_ARTIST
        and q.reveal_detail
        and "#1 Artist: M83" in q.reveal_detail
    )
    bey_artist = next(
        q
        for q in qs
        if q.category == RoundCategory.TOP_ARTIST
        and q.reveal_detail
        and "Top 5 Artist: Beyoncé" in q.reveal_detail
    )
    queen_artist = next(
        q
        for q in qs
        if q.category == RoundCategory.TOP_ARTIST
        and q.reveal_detail
        and "#1 Artist: Queen" in q.reveal_detail
    )

    assert m83_song.track is not None and m83_song.track.uri == "spotify:track:m83-mc"
    assert m83_artist.track is not None and m83_artist.track.uri == "spotify:track:m83-wait"
    assert m83_artist.spoiler_shield is True
    assert m83_artist.prompt == "Listen closely — whose #1 Artist of 2026 is playing?"
    assert m83_artist.subtitle == "Artist & track masked until reveal."

    assert bey_artist.track is not None and bey_artist.track.uri == "spotify:track:bey-halo"
    assert bey_artist.spoiler_shield is True
    assert bey_artist.prompt == "Whose Top 5 Artists of 2026 included the artist playing now?"
    assert bey_artist.subtitle == "Artist & track masked until reveal."

    assert queen_artist.track is not None and queen_artist.track.uri == "spotify:track:q-wwry"
    assert queen_artist.spoiler_shield is True
    assert 'artist:"M83"' in searched
    assert 'artist:"Beyoncé"' in searched and "Beyoncé" in searched


@pytest.mark.asyncio
async def test_auto_match_skips_spoiling_reverse_mc_and_most_shared_artist_questions() -> None:
    # Alice and Eve share the same #1 artist and have no unique stats -> reverse-MC artist Q
    # + group "Most shared artist" superlative question; neither should get a track.
    subs = [
        WrappedSubmission(
            id="s1",
            quiz_id="qz1",
            nickname="Alice",
            top_artists=["The Weeknd"],
        ),
        WrappedSubmission(
            id="s2",
            quiz_id="qz1",
            nickname="Eve",
            top_artists=["The Weeknd"],
        ),
        WrappedSubmission(
            id="s3",
            quiz_id="qz1",
            nickname="Frank",
            top_artists=["M83"],
        ),
    ]
    service = _make_service(subs)
    searched: list[str] = []

    async def fake_search(query: str) -> list[TrackRef]:
        searched.append(query)
        return [
            TrackRef(uri="spotify:track:wknd", name="Blinding Lights", artist="The Weeknd"),
            TrackRef(uri="spotify:track:m83", name="Midnight City", artist="M83"),
        ]

    qs = await service.generate_questions(
        "qz1",
        "host1",
        max_questions=10,
        seed=7,
        track_searcher=fake_search,
        question_mix=QuestionMix.BALANCED,
    )

    reverse_artist_qs = [
        q for q in qs if q.prompt.startswith("Who was ") and "#1 Artist" in q.prompt
    ]
    shared_artist_qs = [q for q in qs if "MOST Wrapped Top 5" in q.prompt]
    assert reverse_artist_qs
    assert shared_artist_qs
    for q in [*reverse_artist_qs, *shared_artist_qs]:
        assert q.track is None
    assert all("Weeknd" not in q for q in searched)


@pytest.mark.asyncio
async def test_auto_match_album_tracks_strict_fallback_and_priority() -> None:
    subs = [
        WrappedSubmission(
            id="s1",
            quiz_id="qz1",
            nickname="Astrid",
            top_songs=["Midnight City - M83"],
            top_artists=["M83"],
            top_album="Hurry Up, We're Dreaming - M83",
        ),
        WrappedSubmission(
            id="s2",
            quiz_id="qz1",
            nickname="Henrik",
            top_songs=["Get Lucky - Daft Punk"],
            top_artists=["Daft Punk"],
            top_album="Random Access Memories",
        ),
    ]
    service = _make_service(subs)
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
        "Get Lucky - Daft Punk": [
            TrackRef(
                uri="spotify:track:dp-gl",
                name="Get Lucky",
                artist="Daft Punk",
                album_name="Random Access Memories",
            ),
        ],
        'album:"Hurry Up, We\'re Dreaming" artist:"M83"': [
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
        ],
        # Strict album-only search returns empty -> unquoted fallback finds top non-mystery track
        'album:"Random Access Memories"': [],
        "Random Access Memories": [
            TrackRef(
                uri="spotify:track:dp-gl",
                name="Get Lucky",
                artist="Daft Punk",
                album_name="Random Access Memories",
            ),
            TrackRef(
                uri="spotify:track:dp-ic",
                name="Instant Crush",
                artist="Daft Punk, Julian Casablancas",
                album_name="Random Access Memories (10th Anniversary Edition)",
            ),
        ],
        'artist:"M83"': [
            TrackRef(uri="spotify:track:m83-mc", name="Midnight City", artist="M83"),
            TrackRef(uri="spotify:track:m83-wait", name="Wait", artist="M83"),
            TrackRef(uri="spotify:track:m83-reunion", name="Reunion", artist="M83"),
        ],
        'artist:"Daft Punk"': [
            TrackRef(uri="spotify:track:dp-gl", name="Get Lucky", artist="Daft Punk"),
            TrackRef(uri="spotify:track:dp-ic", name="Instant Crush", artist="Daft Punk"),
            TrackRef(uri="spotify:track:dp-om", name="One More Time", artist="Daft Punk"),
        ],
    }

    async def fake_search(query: str) -> list[TrackRef]:
        searched.append(query)
        return catalog.get(query, [])

    qs = await service.generate_questions(
        "qz1",
        "host1",
        max_questions=10,
        seed=5,
        track_searcher=fake_search,
        question_mix=QuestionMix.ALL_MUSIC,
    )

    m83_album = next(
        q
        for q in qs
        if q.reveal_detail and "Top Album: Hurry Up, We're Dreaming" in q.reveal_detail
    )
    dp_album = next(
        q for q in qs if q.reveal_detail and "Top Album: Random Access Memories" in q.reveal_detail
    )
    m83_artist = next(
        q for q in qs if q.reveal_detail and "#1 Artist: M83" in q.reveal_detail
    )
    dp_artist = next(
        q for q in qs if q.reveal_detail and "#1 Artist: Daft Punk" in q.reveal_detail
    )

    # Album questions pick the album's top non-mystery song and mask prompt/track
    assert m83_album.track is not None and m83_album.track.uri == "spotify:track:m83-wait"
    assert m83_album.spoiler_shield is True
    assert m83_album.prompt == "Listen closely — this track is from whose #1 Album of 2026?"
    assert m83_album.subtitle == "Album & track masked until reveal."
    assert dp_album.track is not None and dp_album.track.uri == "spotify:track:dp-ic"
    assert dp_album.spoiler_shield is True

    # Artist questions run after album targets and avoid duplicating either Mystery or Album tracks
    assert m83_artist.track is not None and m83_artist.track.uri == "spotify:track:m83-reunion"
    assert m83_artist.spoiler_shield is True
    assert dp_artist.track is not None and dp_artist.track.uri == "spotify:track:dp-om"
    assert dp_artist.spoiler_shield is True

    assert 'album:"Hurry Up, We\'re Dreaming" artist:"M83"' in searched
    assert 'album:"Random Access Memories"' in searched
    assert "Random Access Memories" in searched
    # Song targets searched before album targets, which are searched before artist targets
    assert searched.index("Midnight City - M83") < searched.index(
        'album:"Hurry Up, We\'re Dreaming" artist:"M83"'
    )
    assert searched.index('album:"Hurry Up, We\'re Dreaming" artist:"M83"') < searched.index(
        'artist:"M83"'
    )
