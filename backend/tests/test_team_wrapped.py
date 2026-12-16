from __future__ import annotations

import asyncio
from pathlib import Path

from fastapi.testclient import TestClient

from wrapped_quiz.domain.entities import WrappedSubmission
from wrapped_quiz.domain.team_wrapped import compute_team_wrapped
from wrapped_quiz.infrastructure.config import Settings
from wrapped_quiz.infrastructure.db import HostSessionORM
from wrapped_quiz.presentation.app import create_app
from wrapped_quiz.presentation.deps import SESSION_COOKIE


def _sub(nickname: str, **kwargs) -> WrappedSubmission:
    return WrappedSubmission(id=f"sub-{nickname}", quiz_id="quiz-1", nickname=nickname, **kwargs)


def test_compute_team_wrapped_full_analytics() -> None:
    submissions = [
        _sub(
            "Astrid",
            minutes_listened=60000,
            songs_count=400,  # high minutes, low songs -> Obsessive Repeater
            artists_count=120,
            genres_count=18,
            listening_age=24,
            sound_status="long-distance relationship",
            top_artists=["The Weeknd", "Daft Punk", "M83"],
            top_songs=["Midnight City - M83", "Blinding Lights - The Weeknd"],
            top_genres=["Synthpop", "Electronic"],
            top_album="After Hours - The Weeknd",
            top_song_play_count=310,
            top_artist_global_fan_rank=420,
            top_artist_rank_pct=0.05,
            listening_power=890,
            listening_place="Oslo, Norway",
            audio_twin_location="Reykjavik, Iceland",
            audio_twin_gift_song="Starboy - The Weeknd",
        ),
        _sub(
            "Henrik",
            minutes_listened=55000,
            songs_count=2200,  # high minutes, high songs -> Heavy Explorer
            artists_count=640,
            genres_count=65,
            listening_age=52,
            sound_status="Long-Distance Relationship",
            top_artists=["the weeknd", "M83", "Queen"],
            top_songs=["Midnight City - M83", "Bohemian Rhapsody - Queen"],
            top_genres=["Synthpop", "Classic Rock"],
            top_album="After Hours - The Weeknd",
            top_song_play_count=95,
            top_artist_global_fan_rank=1500,
            top_artist_rank_pct=0.5,
            listening_power=970,
            listening_place="oslo, norway",
            audio_twin_location="Tokyo, Japan",
            audio_twin_gift_song="Don't Stop Me Now - Queen",
        ),
        _sub(
            "Nora",
            minutes_listened=22000,
            songs_count=1800,  # lower minutes, high songs -> Endless Explorer
            artists_count=510,
            genres_count=40,
            listening_age=31,
            sound_status="Open Relationship",
            top_artists=["Phoebe Bridgers", "The Weeknd"],
            top_songs=["Motion Sickness - Phoebe Bridgers"],
            top_genres=["Indie Folk", "Synthpop"],
            top_song_play_count=45,
            listening_place="Bergen, Norway",
        ),
        _sub(
            "Soren",
            minutes_listened=15000,
            songs_count=350,  # lower minutes, low songs -> Casual Tuner
            artists_count=90,
            genres_count=12,
            listening_age=31,
            sound_status="Single",
            top_artists=["Kvelertak", "Gojira"],
            top_songs=["Mjod - Kvelertak"],
            top_genres=["Black n Roll", "Metal"],
            listening_place="Trondheim, Norway",
            audio_twin_location="Helsinki, Finland",
            audio_twin_gift_song=None,
        ),
    ]

    stats = compute_team_wrapped(submissions)

    # Totals
    assert stats.totals.member_count == 4
    assert stats.totals.minutes_member_count == 4
    assert stats.totals.total_minutes == 152000
    assert stats.totals.total_hours == round(152000 / 60)
    assert stats.totals.total_days == round(152000 / 1440, 1)
    assert stats.totals.avg_minutes == 38000
    assert stats.totals.total_songs_discovered == 4750
    assert stats.totals.total_artists_discovered == 1360
    assert stats.totals.total_genres_explored == 135
    assert stats.totals.avg_listening_age == 34.5

    # Minutes ranking
    assert [e.nickname for e in stats.minutes_ranking.entries] == [
        "Astrid",
        "Henrik",
        "Nora",
        "Soren",
    ]
    assert stats.minutes_ranking.entries[0].pct_of_max == 100.0
    assert stats.minutes_ranking.entries[-1].pct_of_max == 25.0
    assert stats.minutes_ranking.team_avg_minutes == 38000

    # Explorer vs Repeater quadrants
    assert stats.explorer_vs_repeater.x_metric == "songs"
    quads = {p.nickname: p.quadrant for p in stats.explorer_vs_repeater.points}
    assert quads == {
        "Astrid": "Obsessive Repeater",
        "Henrik": "Heavy Explorer",
        "Nora": "Endless Explorer",
        "Soren": "Casual Tuner",
    }
    astrid_pt = next(p for p in stats.explorer_vs_repeater.points if p.nickname == "Astrid")
    assert astrid_pt.ratio_min_per_item == 150.0

    # Listening ages
    assert [e.nickname for e in stats.listening_ages.entries] == [
        "Astrid",
        "Nora",
        "Soren",
        "Henrik",
    ]
    assert stats.listening_ages.youngest is not None
    assert stats.listening_ages.youngest.nickname == "Astrid"
    assert stats.listening_ages.oldest is not None
    assert stats.listening_ages.oldest.nickname == "Henrik"
    assert stats.listening_ages.avg_age == 34.5

    # Sound statuses normalized to canonical labels
    assert stats.sound_statuses[0].status == "Long-Distance Relationship"
    assert stats.sound_statuses[0].count == 2
    assert stats.sound_statuses[0].pct == 50.0
    assert stats.sound_statuses[0].nicknames == ["Astrid", "Henrik"]

    # Awards: Musical Soulmates (2 artists*2 + 1 song*3 + 1 genre*1 + 1 album*2 = 10)
    assert stats.awards.musical_soulmates is not None
    assert stats.awards.musical_soulmates.pair == ("Astrid", "Henrik")
    assert stats.awards.musical_soulmates.score == 10
    assert stats.awards.musical_soulmates.shared_songs == ["Midnight City - M83"]
    assert len(stats.awards.musical_soulmates.shared_artists) == 2
    assert stats.awards.musical_soulmates.shared_album == "After Hours - The Weeknd"

    # Awards: Lone Wolf (Soren shares nothing with anyone)
    assert stats.awards.lone_wolf is not None
    assert stats.awards.lone_wolf.nickname == "Soren"
    assert stats.awards.lone_wolf.total_shared_items == 0
    assert "Kvelertak" in stats.awards.lone_wolf.unique_sample

    # Team Top Artists & Genres
    assert stats.awards.team_top_artists[0].name == "The Weeknd"
    assert stats.awards.team_top_artists[0].count == 3
    assert stats.awards.team_top_genres[0].name == "Synthpop"
    assert stats.awards.team_top_genres[0].count == 3

    # Biggest Superfan & Most Obsessed Loop
    assert stats.awards.biggest_superfan is not None
    assert stats.awards.biggest_superfan.by_global_rank is not None
    assert stats.awards.biggest_superfan.by_global_rank.nickname == "Astrid"
    assert stats.awards.biggest_superfan.by_global_rank.global_fan_rank == 420
    assert stats.awards.biggest_superfan.by_listening_power is not None
    assert stats.awards.biggest_superfan.by_listening_power.nickname == "Henrik"
    assert stats.awards.biggest_superfan.by_listening_power.listening_power == 970

    assert stats.awards.most_obsessed_loop is not None
    assert stats.awards.most_obsessed_loop.nickname == "Astrid"
    assert stats.awards.most_obsessed_loop.play_count == 310
    assert stats.awards.most_obsessed_loop.song == "Midnight City - M83"

    # Superlative callouts
    assert stats.awards.most_minutes is not None and stats.awards.most_minutes.nickname == "Astrid"
    assert stats.awards.most_songs is not None and stats.awards.most_songs.nickname == "Henrik"
    assert stats.awards.most_artists is not None and stats.awards.most_artists.nickname == "Henrik"
    assert stats.awards.most_genres is not None and stats.awards.most_genres.nickname == "Henrik"

    # World Tour locations
    assert stats.locations.listening_places[0].location == "Oslo, Norway"
    assert stats.locations.listening_places[0].nicknames == ["Astrid", "Henrik"]
    assert len(stats.locations.audio_twins) == 3
    assert stats.locations.audio_twins[0].location == "Helsinki, Finland"


def test_explorer_falls_back_to_artists_when_songs_count_missing() -> None:
    submissions = [
        _sub("Alex", minutes_listened=40000, artists_count=500, songs_count=1200),
        _sub("Bea", minutes_listened=20000, artists_count=100),
    ]
    stats = compute_team_wrapped(submissions)
    assert stats.explorer_vs_repeater.x_metric == "artists"
    assert len(stats.explorer_vs_repeater.points) == 2


def test_empty_and_sparse_submissions_handled_cleanly() -> None:
    empty = compute_team_wrapped([])
    assert empty.totals.member_count == 0
    assert empty.totals.total_minutes == 0
    assert empty.totals.avg_minutes is None
    assert empty.totals.avg_listening_age is None
    assert empty.minutes_ranking.entries == []
    assert empty.explorer_vs_repeater.points == []
    assert empty.listening_ages.entries == []
    assert empty.sound_statuses == []
    assert empty.awards.musical_soulmates is None
    assert empty.awards.lone_wolf is None
    assert empty.awards.biggest_superfan is None
    assert empty.awards.most_obsessed_loop is None
    assert empty.locations.listening_places == []
    assert empty.locations.audio_twins == []

    # Single sparse submission with 0 minutes and 0 songs (no division by zero)
    sparse = compute_team_wrapped(
        [
            _sub(
                "Solo",
                minutes_listened=0,
                songs_count=0,
                top_artists=["Only Artist", "only artist"],  # dedup per member
            )
        ]
    )
    assert sparse.totals.member_count == 1
    assert sparse.minutes_ranking.entries[0].pct_of_max == 0.0
    assert sparse.explorer_vs_repeater.points[0].ratio_min_per_item is None
    assert sparse.awards.lone_wolf is None
    assert len(sparse.awards.team_top_artists) == 1
    assert sparse.awards.team_top_artists[0].count == 1


def test_team_wrapped_api_and_ws_quiz_id(tmp_path: Path) -> None:
    db_file = tmp_path / "team_wrapped.db"
    cfg = Settings(
        database_url=f"sqlite+aiosqlite:///{db_file}",
        app_secret="test-secret-key-for-unit-tests-only",
        dev_host_passphrase="secret-pass",
        spotify_client_id="",
    )
    app = create_app(settings=cfg)

    with TestClient(app) as client:
        # Unauthenticated request rejected
        assert client.get("/api/quizzes/missing/team-wrapped").status_code == 401

        # Host login & quiz setup
        assert (
            client.post(
                "/api/auth/dev-login",
                json={"passphrase": "secret-pass", "display_name": "Host A"},
            ).status_code
            == 200
        )
        quiz = client.post("/api/quizzes", json={"title": "Team Sync 2026"}).json()
        quiz_id = quiz["id"]
        token = quiz["intake_token"]

        assert client.get("/api/quizzes/does-not-exist/team-wrapped").status_code == 404

        for payload in [
            {
                "nickname": "Mia",
                "minutes_listened": 48000,
                "songs_count": 900,
                "listening_age": 27,
                "top_artists": ["Daft Punk", "Justice"],
                "sound_status": "Married",
                "listening_place": "Paris",
            },
            {
                "nickname": "Leo",
                "minutes_listened": 32000,
                "songs_count": 1500,
                "listening_age": 35,
                "top_artists": ["Daft Punk", "Phoenix"],
                "sound_status": "Single",
                "audio_twin_location": "Lyon",
                "audio_twin_gift_song": "Lisztomania - Phoenix",
            },
        ]:
            assert client.post(f"/api/intake/{token}", json=payload).status_code == 201

        res = client.get(f"/api/quizzes/{quiz_id}/team-wrapped")
        assert res.status_code == 200
        body = res.json()
        assert body["quiz_id"] == quiz_id
        assert body["quiz_title"] == "Team Sync 2026"
        assert body["totals"]["member_count"] == 2
        assert body["totals"]["total_minutes"] == 80000
        assert body["awards"]["musical_soulmates"]["pair"] == ["Mia", "Leo"]
        assert body["awards"]["team_top_artists"][0]["name"] == "Daft Punk"
        assert body["locations"]["listening_places"][0]["location"] == "Paris"
        assert body["locations"]["audio_twins"][0]["location"] == "Lyon"

        # Generate a question & verify WS host state includes quiz_id for Podium link
        gen = client.post(
            f"/api/quizzes/{quiz_id}/questions/generate",
            json={"max_questions": 2, "replace_existing": True, "seed": 1},
        )
        assert gen.status_code == 200
        game = client.post("/api/games", json={"quiz_id": quiz_id}).json()
        with client.websocket_connect(
            f"/ws/host/{game['pin']}?token={game['host_token']}"
        ) as host_ws:
            state = host_ws.receive_json()
            assert state["quiz_id"] == quiz_id

        # Another host cannot access Host A's Team Wrapped
        async def _seed_other_host() -> None:
            async with app.state.db.session_factory() as session:
                session.add(
                    HostSessionORM(
                        id="other-host-session",
                        host_id="spotify:other-host",
                        display_name="Host B",
                        auth_mode="spotify",
                    )
                )
                await session.commit()

        asyncio.run(_seed_other_host())
        client.cookies.set(SESSION_COOKIE, "other-host-session")
        assert client.get(f"/api/quizzes/{quiz_id}/team-wrapped").status_code == 403


def test_member_compatibilities_shared_anthems_and_mixtape_entries() -> None:
    submissions = [
        _sub(
            "Astrid",
            top_artists=["The Weeknd", "Daft Punk", "M83"],
            top_songs=[
                "Blinding Lights - The Weeknd",
                "Midnight City - M83",
                "Instant Crush - Daft Punk",
            ],
            top_genres=["Synthpop", "Electronic"],
            top_album="After Hours (Deluxe Edition) - The Weeknd",
            top_song_play_count=310,
        ),
        _sub(
            "Henrik",
            top_artists=["The Weeknd", "M83", "Queen"],
            top_songs=[
                "Bohemian Rhapsody - Queen",
                "Midnight City — M83",  # matches Astrid's slot #2 with em-dash
            ],
            top_genres=["Synthpop", "Classic Rock"],
            top_album="After Hours - The Weeknd",  # matches Astrid after edition stripping
            top_song_play_count=95,
        ),
        _sub(
            "Nora",
            top_artists=["Phoebe Bridgers", "The Weeknd"],
            top_songs=["Motion Sickness - Phoebe Bridgers"],
            top_genres=["Indie Folk", "Synthpop"],
            top_album="Punisher - Phoebe Bridgers",
        ),
        _sub(
            "Soren",
            top_artists=["Kvelertak", "Gojira"],
            top_songs=["Mjod - Kvelertak"],
            top_genres=["Metal"],
            top_album=None,
        ),
        _sub("Blank"),  # no top_song or top_album -> excluded from mixtape_entries
    ]

    stats = compute_team_wrapped(submissions)

    # Shared Anthems Spotlight: slot #2 Midnight City & edition-stripped After Hours
    assert len(stats.awards.shared_songs) == 1
    assert stats.awards.shared_songs[0].count == 2
    assert set(stats.awards.shared_songs[0].nicknames) == {"Astrid", "Henrik"}

    assert len(stats.awards.shared_albums) == 1
    assert stats.awards.shared_albums[0].count == 2
    assert set(stats.awards.shared_albums[0].nicknames) == {"Astrid", "Henrik"}

    # Mixtape entries omit completely blank members and capture #1 song + album
    assert [m.nickname for m in stats.mixtape_entries] == ["Astrid", "Henrik", "Nora", "Soren"]
    assert stats.mixtape_entries[0].submission_id == "sub-Astrid"
    assert stats.mixtape_entries[0].top_song == "Blinding Lights - The Weeknd"
    assert stats.mixtape_entries[0].top_album == "After Hours (Deluxe Edition) - The Weeknd"
    assert stats.mixtape_entries[0].top_song_play_count == 310

    # Per-member interactive compatibility
    by_nick = {c.nickname: c for c in stats.member_compatibilities}
    assert set(by_nick.keys()) == {"Astrid", "Henrik", "Nora", "Soren", "Blank"}

    astrid = by_nick["Astrid"]
    assert astrid.closest_match is not None
    assert astrid.closest_match.partner == "Henrik"
    assert astrid.closest_match.shared_songs == ["Midnight City - M83"]
    assert astrid.closest_match.shared_album is not None
    assert [m.partner for m in astrid.top_matches] == ["Henrik", "Nora"]
    assert astrid.biggest_opposite is not None
    assert astrid.biggest_opposite.partner == "Soren"
    assert astrid.biggest_opposite.score == 0
    assert "Kvelertak" in astrid.biggest_opposite.partner_sample_artists

    # Soren shares nothing with anyone -> closest_match is None
    assert by_nick["Soren"].closest_match is None
    assert by_nick["Soren"].top_matches == []

    # 2-person team edge case: when they match, biggest_opposite is None (never duplicates twin)
    pair_stats = compute_team_wrapped(submissions[:2])
    pair_by_nick = {c.nickname: c for c in pair_stats.member_compatibilities}
    assert pair_by_nick["Astrid"].closest_match is not None
    assert pair_by_nick["Astrid"].closest_match.partner == "Henrik"
    assert pair_by_nick["Astrid"].biggest_opposite is None


def test_team_mixtape_resolve_and_playlist_export_endpoints(tmp_path: Path) -> None:
    import httpx

    from wrapped_quiz.infrastructure.spotify import SpotifyClient

    playlist_create_status = 201
    added_uris: list[str] = []

    def spotify_handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/v1/search":
            q = request.url.params.get("q", "")
            is_album_query = "album:" in q.lower()
            slug = "midnight" if "midnight" in q.lower() else "other"
            return httpx.Response(
                200,
                json={
                    "tracks": {
                        "items": [
                            {
                                "uri": f"spotify:track:{slug}",
                                "name": q,
                                "artists": [{"name": "M83"}],
                                "album": {
                                    "name": "Hurry Up",
                                    "images": [
                                        {
                                            "url": (
                                                "https://img.example/album.jpg"
                                                if is_album_query
                                                else "https://img.example/song.jpg"
                                            )
                                        }
                                    ],
                                },
                                "external_urls": {
                                    "spotify": f"https://open.spotify.com/track/{slug}"
                                },
                            }
                        ]
                    }
                },
            )
        if request.url.path == "/v1/me/playlists" and request.method == "POST":
            if playlist_create_status == 403:
                return httpx.Response(403, json={"error": {"message": "Insufficient client scope"}})
            return httpx.Response(
                201,
                json={
                    "id": "pl_office_2026",
                    "name": "Office Mixtape 2026",
                    "external_urls": {"spotify": "https://open.spotify.com/playlist/pl_office_2026"},
                },
            )
        if request.url.path == "/v1/playlists/pl_office_2026/items" and request.method == "POST":
            import json as _json

            payload = _json.loads(request.content.decode())
            added_uris.extend(payload.get("uris", []))
            return httpx.Response(201, json={"snapshot_id": "snap_1"})
        return httpx.Response(404, json={"error": "not found"})

    db_file = tmp_path / "mixtape_api.db"
    cfg = Settings(
        database_url=f"sqlite+aiosqlite:///{db_file}",
        app_secret="test-secret-key-for-unit-tests-only",
        dev_host_passphrase="secret-pass",
        spotify_client_id="cid-test",
    )
    app = create_app(settings=cfg)

    with TestClient(app) as client:
        # Inject mock-transport Spotify client on app state
        app.state.spotify = SpotifyClient(
            client_id="cid-test",
            redirect_uri="http://127.0.0.1:8000/api/auth/spotify/callback",
            transport=httpx.MockTransport(spotify_handler),
        )

        # Dev login without Spotify token -> resolve gracefully reports spotify_connected=False
        assert (
            client.post(
                "/api/auth/dev-login",
                json={"passphrase": "secret-pass", "display_name": "Host A"},
            ).status_code
            == 200
        )
        quiz = client.post("/api/quizzes", json={"title": "Office 2026"}).json()
        quiz_id = quiz["id"]
        token = quiz["intake_token"]

        s1 = client.post(
            f"/api/intake/{token}",
            json={
                "nickname": "Astrid",
                "top_songs": ["Midnight City - M83"],
                "top_album": "Hurry Up - M83",
                "top_artists": ["M83"],
            },
        ).json()
        assert (
            client.post(
                f"/api/intake/{token}",
                json={
                    "nickname": "Henrik",
                    "top_songs": ["Starboy - The Weeknd"],
                    "top_artists": ["The Weeknd"],
                },
            ).status_code
            == 201
        )

        offline_res = client.post(
            f"/api/quizzes/{quiz_id}/team-wrapped/mixtape/resolve",
            json={"submission_ids": [s1["id"]]},
        )
        assert offline_res.status_code == 200
        assert offline_res.json()["spotify_connected"] is False

        # Attach a live Spotify token to Host A's session
        from datetime import UTC, datetime, timedelta

        async def _attach_spotify_token() -> None:
            session_id = client.cookies.get(SESSION_COOKIE)
            assert session_id is not None
            async with app.state.db.session_factory() as db_sess:
                row = await db_sess.get(HostSessionORM, session_id)
                assert row is not None
                row.auth_mode = "spotify"
                row.access_token_enc = app.state.cipher.encrypt("access-tok-1")
                row.token_expires_at = datetime.now(UTC) + timedelta(hours=1)
                await db_sess.commit()

        asyncio.run(_attach_spotify_token())

        # Resolve batched mixtape submission
        res = client.post(
            f"/api/quizzes/{quiz_id}/team-wrapped/mixtape/resolve",
            json={"submission_ids": [s1["id"]]},
        )
        assert res.status_code == 200
        body = res.json()
        assert body["spotify_connected"] is True
        assert len(body["items"]) == 1
        assert body["items"][0]["submission_id"] == s1["id"]
        assert body["items"][0]["track"]["uri"] == "spotify:track:midnight"
        assert body["items"][0]["album_image_url"] == "https://img.example/album.jpg"

        # 1-click playlist creation with deduplicated URIs
        pl_res = client.post(
            f"/api/quizzes/{quiz_id}/team-wrapped/playlist",
            json={
                "name": "Office Mixtape 2026",
                "track_uris": [
                    "spotify:track:midnight",
                    "spotify:track:midnight",  # duplicate stripped
                    "spotify:track:other",
                ],
            },
        )
        assert pl_res.status_code == 201
        pl_body = pl_res.json()
        assert pl_body["playlist_id"] == "pl_office_2026"
        assert pl_body["track_count"] == 2
        assert pl_body["external_url"] == "https://open.spotify.com/playlist/pl_office_2026"
        assert added_uris == ["spotify:track:midnight", "spotify:track:other"]

        # 403 insufficient scope returns needs_reconnect=True
        playlist_create_status = 403
        err_res = client.post(
            f"/api/quizzes/{quiz_id}/team-wrapped/playlist",
            json={"track_uris": ["spotify:track:midnight"]},
        )
        assert err_res.status_code == 403
        err_body = err_res.json()
        assert err_body["needs_reconnect"] is True
        assert "Reconnect Spotify" in err_body["detail"]


def test_team_wrapped_share_enable_fetch_revoke_and_isolation(tmp_path: Path) -> None:
    db_file = tmp_path / "team_wrapped_share.db"
    cfg = Settings(
        database_url=f"sqlite+aiosqlite:///{db_file}",
        app_secret="test-secret-key-for-unit-tests-only",
        dev_host_passphrase="secret-pass",
        spotify_client_id="",
    )
    app = create_app(settings=cfg)

    with TestClient(app) as host_client, TestClient(app) as public_client:
        # Unauthenticated share management is rejected
        assert public_client.post("/api/quizzes/q1/team-wrapped/share").status_code == 401
        assert public_client.delete("/api/quizzes/q1/team-wrapped/share").status_code == 401

        assert (
            host_client.post(
                "/api/auth/dev-login",
                json={"passphrase": "secret-pass", "display_name": "Host A"},
            ).status_code
            == 200
        )
        quiz = host_client.post("/api/quizzes", json={"title": "Shareable Wrapped 2026"}).json()
        quiz_id = quiz["id"]
        intake_token = quiz["intake_token"]

        sub = host_client.post(
            f"/api/intake/{intake_token}",
            json={
                "nickname": "Astrid",
                "minutes_listened": 42000,
                "songs_count": 800,
                "top_artists": ["M83"],
                "top_songs": ["Midnight City - M83"],
                "top_album": "Hurry Up, We're Dreaming - M83",
            },
        )
        assert sub.status_code == 201
        sub_id = sub.json()["id"]

        # Seed a saved quiz question with a Spotify track so public view reuses cached artwork
        # without ever touching live Spotify endpoints.
        q_res = host_client.post(
            f"/api/quizzes/{quiz_id}/questions",
            json={
                "prompt": "Whose #1 song is Midnight City?",
                "options": ["Astrid", "Henrik"],
                "correct_option_index": 0,
                "track": {
                    "uri": "spotify:track:6GyFP1nfCDB8lbD2bG0Hq9",
                    "name": "Midnight City",
                    "artist": "M83",
                    "album_name": "Hurry Up, We're Dreaming",
                    "album_image_url": "https://i.scdn.co/image/ab67616d0000b273midnight",
                    "external_url": "https://open.spotify.com/track/6GyFP1nfCDB8lbD2bG0Hq9",
                },
            },
        )
        assert q_res.status_code == 201

        # Sharing is opt-in (disabled by default)
        initial_wrapped = host_client.get(f"/api/quizzes/{quiz_id}/team-wrapped")
        assert initial_wrapped.status_code == 200
        assert initial_wrapped.json()["share_token"] is None

        # Neither quiz_id, intake_token, nor random tokens grant access
        assert public_client.get(f"/api/shared/team-wrapped/{quiz_id}").status_code == 404
        assert public_client.get(f"/api/shared/team-wrapped/{intake_token}").status_code == 404
        assert public_client.get("/api/shared/team-wrapped/not-a-real-token").status_code == 404

        # Enable sharing (idempotent)
        en1 = host_client.post(f"/api/quizzes/{quiz_id}/team-wrapped/share")
        assert en1.status_code == 200
        share_token = en1.json()["share_token"]
        assert en1.json()["enabled"] is True
        assert share_token and len(share_token) >= 20
        assert share_token != intake_token
        assert share_token != quiz_id

        en2 = host_client.post(f"/api/quizzes/{quiz_id}/team-wrapped/share")
        assert en2.status_code == 200
        assert en2.json()["share_token"] == share_token

        # Host view reflects active share_token
        host_wrapped = host_client.get(f"/api/quizzes/{quiz_id}/team-wrapped").json()
        assert host_wrapped["share_token"] == share_token

        # Anonymous public viewer can read Team Wrapped with zero host/quiz secret leakage
        shared = public_client.get(f"/api/shared/team-wrapped/{share_token}")
        assert shared.status_code == 200
        body = shared.json()
        assert body["quiz_title"] == "Shareable Wrapped 2026"
        assert body["totals"]["member_count"] == 1
        assert body["totals"]["total_minutes"] == 42000
        for forbidden_key in ("quiz_id", "share_token", "intake_token", "host_id"):
            assert forbidden_key not in body
        assert quiz_id not in shared.text
        assert intake_token not in shared.text

        # Cached mixtape artwork from saved question is surfaced safely
        assert len(body["resolved_mixtape"]) == 1
        assert body["resolved_mixtape"][0]["submission_id"] == sub_id
        assert body["resolved_mixtape"][0]["track"]["uri"] == "spotify:track:6GyFP1nfCDB8lbD2bG0Hq9"
        assert (
            body["resolved_mixtape"][0]["album_image_url"]
            == "https://i.scdn.co/image/ab67616d0000b273midnight"
        )

        # Public viewer still cannot touch host endpoints
        assert public_client.get(f"/api/quizzes/{quiz_id}/team-wrapped").status_code == 401
        assert public_client.get(f"/api/quizzes/{quiz_id}").status_code == 401

        # Another host cannot enable or disable Host A's share link
        async def _seed_other_host() -> None:
            async with app.state.db.session_factory() as session:
                session.add(
                    HostSessionORM(
                        id="other-host-share-session",
                        host_id="spotify:other-host",
                        display_name="Host B",
                        auth_mode="spotify",
                    )
                )
                await session.commit()

        asyncio.run(_seed_other_host())
        with TestClient(app) as other_host:
            other_host.cookies.set(SESSION_COOKIE, "other-host-share-session")
            share_path = f"/api/quizzes/{quiz_id}/team-wrapped/share"
            assert other_host.post(share_path).status_code == 403
            assert other_host.delete(share_path).status_code == 403

        # Revoking immediately disables the public link without affecting intake submissions
        dis = host_client.delete(f"/api/quizzes/{quiz_id}/team-wrapped/share")
        assert dis.status_code == 200
        assert dis.json() == {"enabled": False, "share_token": None}
        assert public_client.get(f"/api/shared/team-wrapped/{share_token}").status_code == 404
        assert (
            public_client.post(
                f"/api/intake/{intake_token}",
                json={"nickname": "Henrik", "minutes_listened": 12000},
            ).status_code
            == 201
        )

        # Re-enabling rotates to a brand-new token; old token remains 404
        en3 = host_client.post(f"/api/quizzes/{quiz_id}/team-wrapped/share")
        assert en3.status_code == 200
        rotated_token = en3.json()["share_token"]
        assert rotated_token and rotated_token != share_token
        assert public_client.get(f"/api/shared/team-wrapped/{share_token}").status_code == 404
        rotated_res = public_client.get(f"/api/shared/team-wrapped/{rotated_token}")
        assert rotated_res.status_code == 200
        assert rotated_res.json()["totals"]["member_count"] == 2


def test_additive_migration_adds_wrapped_share_token_idempotently(tmp_path: Path) -> None:
    import sqlite3

    from wrapped_quiz.infrastructure.db import Database

    db_file = tmp_path / "legacy_quizzes.db"
    # Seed a legacy quizzes table missing wrapped_share_token
    with sqlite3.connect(db_file) as conn:
        conn.execute(
            """
            CREATE TABLE quizzes (
                id VARCHAR(36) PRIMARY KEY,
                host_id VARCHAR(128) NOT NULL,
                title VARCHAR(200) NOT NULL,
                intake_token VARCHAR(64) NOT NULL UNIQUE,
                intake_open BOOLEAN NOT NULL DEFAULT 1,
                created_at DATETIME NOT NULL
            )
            """
        )
        conn.execute(
            "INSERT INTO quizzes (id, host_id, title, intake_token, intake_open, created_at) "
            "VALUES ('q1', 'h1', 'Legacy 1', 'tok-1', 1, '2026-01-01 00:00:00')"
        )
        conn.execute(
            "INSERT INTO quizzes (id, host_id, title, intake_token, intake_open, created_at) "
            "VALUES ('q2', 'h1', 'Legacy 2', 'tok-2', 1, '2026-01-01 00:00:00')"
        )
        conn.commit()

    async def _run_migrations() -> None:
        db = Database(f"sqlite+aiosqlite:///{db_file}")
        try:
            await db.create_tables()
            await db.create_tables()  # second run must be a no-op
        finally:
            await db.dispose()

    asyncio.run(_run_migrations())

    with sqlite3.connect(db_file) as conn:
        cols = [row[1] for row in conn.execute("PRAGMA table_info(quizzes)").fetchall()]
        assert "wrapped_share_token" in cols
        indexes = [row[1] for row in conn.execute("PRAGMA index_list(quizzes)").fetchall()]
        assert "ix_quizzes_wrapped_share_token" in indexes
        tokens = [
            row[0] for row in conn.execute("SELECT wrapped_share_token FROM quizzes").fetchall()
        ]
        assert tokens == [None, None]

