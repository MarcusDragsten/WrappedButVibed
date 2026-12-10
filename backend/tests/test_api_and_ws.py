from __future__ import annotations

import asyncio
from datetime import UTC, datetime, timedelta
from pathlib import Path

from fastapi.testclient import TestClient

from wrapped_quiz.infrastructure.config import Settings
from wrapped_quiz.infrastructure.db import HostSessionORM, OAuthStateORM
from wrapped_quiz.infrastructure.security import TokenCipher
from wrapped_quiz.presentation.app import create_app


def _make_app(tmp_path: Path, *, app_secret: str = "test-secret-key-for-unit-tests-only"):
    db_file = tmp_path / "test_wrapped.db"
    cfg = Settings(
        database_url=f"sqlite+aiosqlite:///{db_file}",
        app_secret=app_secret,
        dev_host_passphrase="secret-pass",
        spotify_client_id="",
    )
    return create_app(settings=cfg)


def test_full_quiz_lifecycle_and_websocket_game_flow(tmp_path: Path) -> None:
    app = _make_app(tmp_path)
    with TestClient(app) as client:
        # 1. Host dev login
        r = client.post(
            "/api/auth/dev-login",
            json={"passphrase": "secret-pass", "display_name": "DJ Marcus"},
        )
        assert r.status_code == 200
        assert r.json()["display_name"] == "DJ Marcus"

        # 2. Create quiz
        r = client.post("/api/quizzes", json={"title": "Office Wrapped 2026"})
        assert r.status_code == 201
        quiz = r.json()
        quiz_id = quiz["id"]
        intake_token = quiz["intake_token"]

        # 3. Contestant submits via public Wrapped 2026 intake link
        r = client.get(f"/api/intake/{intake_token}")
        assert r.status_code == 200
        assert r.json()["submissions_open"] is True
        assert r.json()["sound_status_choices"] == [
            "Single",
            "Married",
            "Love Triangle",
            "Open Relationship",
            "Long-Distance Relationship",
            "It's Complicated",
        ]

        for payload in [
            {
                "nickname": "Astrid",
                "top_songs": ["Midnight City"],
                "top_song_play_count": 180,
                "top_artists": ["M83", "The Weeknd"],
                "top_genres": ["Synthpop"],
                "minutes_listened": 42000,
                "listening_age": 29,
                "sound_status": "Long-Distance Relationship",
                "listening_power": 880,
                "top_artist_rank_pct": 0.5,
            },
            {
                "nickname": "Henrik",
                "top_songs": ["Bohemian Rhapsody"],
                "top_artists": ["Queen", "The Weeknd"],
                "top_genres": ["Classic Rock"],
                "minutes_listened": 68000,
                "listening_age": 54,
                "sound_status": "Single",
                "listening_power": 950,
            },
        ]:
            sr = client.post(f"/api/intake/{intake_token}", json=payload)
            assert sr.status_code == 201

        # 4. Generate questions
        r = client.post(
            f"/api/quizzes/{quiz_id}/questions/generate",
            json={"max_questions": 6, "replace_existing": True, "seed": 7},
        )
        assert r.status_code == 200
        questions = r.json()
        assert len(questions) >= 2

        # Keep 1 multiple-choice question with spoiler_shield + track to test anti-spoiler
        mc_q = next(q for q in questions if q["kind"] == "multiple_choice")
        for q in questions:
            if q["id"] != mc_q["id"]:
                res = client.delete(f"/api/quizzes/{quiz_id}/questions/{q['id']}")
                assert res.status_code == 200

        mc_q["spoiler_shield"] = True
        mc_q["track"] = {
            "uri": "spotify:track:secret",
            "name": "Secret Song",
            "artist": "Secret Artist",
            "start_ms": 30000,
        }
        ur = client.put(f"/api/quizzes/{quiz_id}/questions/{mc_q['id']}", json=mc_q)
        assert ur.status_code == 200

        # 5. Start live game
        gr = client.post("/api/games", json={"quiz_id": quiz_id})
        assert gr.status_code == 201
        pin = gr.json()["pin"]
        host_token = gr.json()["host_token"]

        # 6. Player joins + tests reconnect token recovery
        jr = client.post(f"/api/games/{pin}/join", json={"nickname": "Nora"})
        assert jr.status_code == 200
        reconnect_token = jr.json()["reconnect_token"]

        rejoin = client.post(
            f"/api/games/{pin}/join",
            json={"nickname": "Ignored", "reconnect_token": reconnect_token},
        )
        assert rejoin.status_code == 200
        assert rejoin.json()["nickname"] == "Nora"

        # 7. Run WebSocket game flow: LOBBY -> INTRO -> ACTIVE -> REVEAL -> PODIUM
        with (
            client.websocket_connect(f"/ws/host/{pin}?token={host_token}") as host_ws,
            client.websocket_connect(f"/ws/player/{pin}?token={reconnect_token}") as player_ws,
        ):
            host_lobby = host_ws.receive_json()
            assert host_lobby["phase"] == "LOBBY"
            _ = player_ws.receive_json()  # player initial state
            _ = host_ws.receive_json()  # host gets broadcast on player connect

            # Advance -> QUESTION_INTRO
            host_ws.send_json({"type": "advance"})
            h_intro = host_ws.receive_json()
            p_intro = player_ws.receive_json()
            assert h_intro["phase"] == "QUESTION_INTRO"
            assert p_intro["phase"] == "QUESTION_INTRO"

            # Advance -> QUESTION_ACTIVE (verify anti-spoiler!)
            host_ws.send_json({"type": "advance"})
            h_active = host_ws.receive_json()
            p_active = player_ws.receive_json()
            assert h_active["phase"] == "QUESTION_ACTIVE"
            assert "correct_option_index" not in h_active["question"]
            assert "correct_option_index" not in p_active["question"]
            assert h_active["question"]["track"]["masked"] is True
            assert h_active["question"]["track"]["name"] is None
            assert p_active["question"]["track"] is None

            # Player answers correctly
            correct_idx = mc_q["correct_option_index"]
            player_ws.send_json({"type": "answer", "option_index": correct_idx})
            h_ans = host_ws.receive_json()
            p_ans = player_ws.receive_json()
            assert h_ans["question"]["answered_count"] == 1
            assert p_ans["me"]["has_answered"] is True
            assert p_ans["me"]["last_answer"] is None  # not leaked before reveal

            # Advance -> QUESTION_REVEAL
            host_ws.send_json({"type": "advance"})
            h_rev = host_ws.receive_json()
            p_rev = player_ws.receive_json()
            assert h_rev["phase"] == "QUESTION_REVEAL"
            assert h_rev["question"]["correct_option_index"] == correct_idx
            assert h_rev["question"]["track"]["masked"] is False
            assert h_rev["question"]["track"]["name"] == "Secret Song"
            assert h_rev["question"]["option_counts"][correct_idx] == 1
            assert p_rev["me"]["last_answer"]["is_correct"] is True
            assert p_rev["me"]["score"] >= 1000

            # Advance -> PODIUM (since only 1 question)
            host_ws.send_json({"type": "advance"})
            h_pod = host_ws.receive_json()
            assert h_pod["phase"] == "PODIUM"

        # 8. Privacy purge clears all contestant Wrapped submissions
        pr = client.delete(f"/api/quizzes/{quiz_id}/submissions")
        assert pr.status_code == 200
        assert pr.json()["deleted"] == 2
        assert client.get(f"/api/quizzes/{quiz_id}/submissions").json() == []


def test_rotated_app_secret_logs_out_cleanly_and_clears_stale_session(tmp_path: Path) -> None:
    old_cipher = TokenCipher("old-app-secret")

    # Seed a Spotify session + OAuth state encrypted under the old secret
    app_v1 = _make_app(tmp_path, app_secret="old-app-secret")
    with TestClient(app_v1):
        async def _seed() -> None:
            async with app_v1.state.db.session_factory() as s:
                s.add(
                    HostSessionORM(
                        id="stale-session-id",
                        host_id="spotify:user1",
                        display_name="Spotify Host",
                        auth_mode="spotify",
                        access_token_enc=old_cipher.encrypt("access-tok"),
                        refresh_token_enc=old_cipher.encrypt("refresh-tok"),
                        token_expires_at=datetime.now(UTC) + timedelta(hours=1),
                        created_at=datetime.now(UTC),
                    )
                )
                s.add(
                    OAuthStateORM(
                        state="stale-oauth-state",
                        code_verifier_enc=old_cipher.encrypt("pkce-verifier"),
                        created_at=datetime.now(UTC),
                    )
                )
                await s.commit()

        asyncio.run(_seed())

    # Restart app with a rotated APP_SECRET
    app_v2 = _make_app(tmp_path, app_secret="new-rotated-app-secret")
    with TestClient(app_v2) as client:
        client.cookies.set("wbv_session", "stale-session-id")
        r = client.get("/api/auth/me")
        assert r.status_code == 200
        assert r.json()["authenticated"] is False
        assert r.json()["host"] is None
        # Stale cookie should be cleared in response
        set_cookie = r.headers.get("set-cookie", "")
        assert "wbv_session=" in set_cookie and "Max-Age=0" in set_cookie

        # Stale DB row should have been deleted
        async def _session_exists() -> bool:
            async with app_v2.state.db.session_factory() as s:
                return await s.get(HostSessionORM, "stale-session-id") is not None

        assert asyncio.run(_session_exists()) is False

        # OAuth callback with undecryptable state redirects cleanly instead of 500
        cb = client.get(
            "/api/auth/spotify/callback",
            params={"code": "abc", "state": "stale-oauth-state"},
            follow_redirects=False,
        )
        assert cb.status_code in (302, 307)
        assert "auth_error=invalid_state" in cb.headers["location"]


def test_patch_submission_updates_fields_validates_and_enforces_ownership(tmp_path: Path) -> None:
    app = _make_app(tmp_path)
    with TestClient(app) as client:
        assert (
            client.post(
                "/api/auth/dev-login",
                json={"passphrase": "secret-pass", "display_name": "Host A"},
            ).status_code
            == 200
        )
        quiz_a = client.post("/api/quizzes", json={"title": "Quiz A"}).json()
        quiz_b = client.post("/api/quizzes", json={"title": "Quiz B"}).json()

        created = client.post(
            f"/api/intake/{quiz_a['intake_token']}",
            json={
                "nickname": "Astird",
                "top_songs": ["Midnight City"],
                "top_artists": ["M83"],
                "minutes_listened": 42000,
                "top_podcast": "Old Podcast",
            },
        )
        assert created.status_code == 201
        sub_id = created.json()["id"]

        before = client.get(f"/api/quizzes/{quiz_a['id']}/submissions").json()[0]
        original_submitted_at = before["submitted_at"]

        # Happy-path: update all 21 fields (including clearing top_podcast) and verify preservation
        full_patch = {
            "nickname": "Astrid",
            "top_songs": ["Midnight City - M83", "Espresso - Sabrina Carpenter"],
            "top_song_play_count": 184,
            "top_artists": ["M83", "The Weeknd"],
            "top_genres": ["Synthpop", "Indie Pop"],
            "genres_count": 142,
            "songs_count": 2400,
            "artists_count": 810,
            "minutes_listened": 42500,
            "top_album": "Hurry Up, We're Dreaming",
            "top_podcast": None,
            "intro_track": "Day One - Hans Zimmer",
            "listening_age": 29,
            "sound_status": "Open Relationship",
            "listening_place": "Neon Subway Platform",
            "year_as_book": "Electric Dreams at 2 AM",
            "listening_power": 890,
            "top_artist_rank_pct": 0.5,
            "top_artist_global_fan_rank": 412,
            "audio_twin_location": "Reykjavik, Iceland",
            "audio_twin_gift_song": "Starlight - Muse",
        }
        res = client.patch(
            f"/api/quizzes/{quiz_a['id']}/submissions/{sub_id}",
            json=full_patch,
        )
        assert res.status_code == 200
        body = res.json()
        assert body["id"] == sub_id
        assert body["quiz_id"] == quiz_a["id"]
        assert body["submitted_at"] == original_submitted_at
        for key, expected in full_patch.items():
            assert body[key] == expected

        # Verify persisted on subsequent GET and custom localized sound_status works
        persisted = client.get(f"/api/quizzes/{quiz_a['id']}/submissions").json()[0]
        assert persisted == body

        localized = client.patch(
            f"/api/quizzes/{quiz_a['id']}/submissions/{sub_id}",
            json={"sound_status": "Åpent forhold"},
        )
        assert localized.status_code == 200
        assert localized.json()["sound_status"] == "Åpent forhold"

        # Validation failures: blank nickname (400), no stats left (400), out-of-range (422)
        bad_nick = client.patch(
            f"/api/quizzes/{quiz_a['id']}/submissions/{sub_id}",
            json={"nickname": "   "},
        )
        assert bad_nick.status_code == 400

        clear_all = client.patch(
            f"/api/quizzes/{quiz_a['id']}/submissions/{sub_id}",
            json={
                "top_songs": [],
                "top_artists": [],
                "top_genres": [],
                "genres_count": None,
                "songs_count": None,
                "artists_count": None,
                "minutes_listened": None,
                "top_album": None,
                "top_podcast": None,
                "intro_track": None,
                "listening_age": None,
                "sound_status": None,
                "listening_place": None,
                "year_as_book": None,
                "listening_power": None,
                "top_artist_global_fan_rank": None,
                "audio_twin_location": None,
                "audio_twin_gift_song": None,
            },
        )
        assert clear_all.status_code == 400

        bad_pct = client.patch(
            f"/api/quizzes/{quiz_a['id']}/submissions/{sub_id}",
            json={"top_artist_rank_pct": 150},
        )
        assert bad_pct.status_code == 422

        bad_fan_rank = client.patch(
            f"/api/quizzes/{quiz_a['id']}/submissions/{sub_id}",
            json={"top_artist_global_fan_rank": 0},
        )
        assert bad_fan_rank.status_code == 422

        # Missing submission / wrong quiz -> 404
        assert (
            client.patch(
                f"/api/quizzes/{quiz_a['id']}/submissions/does-not-exist",
                json={"nickname": "Nope"},
            ).status_code
            == 404
        )
        assert (
            client.patch(
                f"/api/quizzes/{quiz_b['id']}/submissions/{sub_id}",
                json={"nickname": "CrossQuiz"},
            ).status_code
            == 404
        )
        assert (
            client.patch(
                f"/api/quizzes/no-such-quiz/submissions/{sub_id}",
                json={"nickname": "NoQuiz"},
            ).status_code
            == 404
        )

        # Other authenticated host -> 403; unauthenticated -> 401
        async def _seed_other_host() -> None:
            async with app.state.db.session_factory() as s:
                s.add(
                    HostSessionORM(
                        id="other-host-session",
                        host_id="spotify:other-host",
                        display_name="Other Host",
                        auth_mode="spotify",
                        created_at=datetime.now(UTC),
                    )
                )
                await s.commit()

        asyncio.run(_seed_other_host())

        other_client = TestClient(app)
        other_client.cookies.set("wbv_session", "other-host-session")
        assert (
            other_client.patch(
                f"/api/quizzes/{quiz_a['id']}/submissions/{sub_id}",
                json={"nickname": "Hijack"},
            ).status_code
            == 403
        )

        anon_client = TestClient(app)
        assert (
            anon_client.patch(
                f"/api/quizzes/{quiz_a['id']}/submissions/{sub_id}",
                json={"nickname": "Anon"},
            ).status_code
            == 401
        )


def test_generate_questions_auto_searches_spotify_when_connected(tmp_path: Path) -> None:
    import httpx

    from wrapped_quiz.infrastructure.spotify import SpotifyClient

    app = _make_app(tmp_path)
    search_calls: list[str] = []

    def spotify_handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/v1/search":
            q = request.url.params["q"]
            search_calls.append(q)
            assert int(request.url.params["limit"]) == 10
            if "Midnight City" in q:
                return httpx.Response(
                    200,
                    json={
                        "tracks": {
                            "items": [
                                {
                                    "uri": "spotify:track:m83",
                                    "name": "Midnight City",
                                    "artists": [{"name": "M83"}],
                                    "album": {"images": []},
                                    "external_urls": {"spotify": "https://open.spotify.com/track/m83"},
                                }
                            ]
                        }
                    },
                )
            return httpx.Response(200, json={"tracks": {"items": []}})
        return httpx.Response(404)

    with TestClient(app) as client:
        app.state.spotify = SpotifyClient(
            client_id="cid",
            redirect_uri="http://127.0.0.1:8000/api/auth/spotify/callback",
            transport=httpx.MockTransport(spotify_handler),
        )
        cipher = app.state.cipher

        async def _seed_spotify_host() -> None:
            async with app.state.db.session_factory() as s:
                s.add(
                    HostSessionORM(
                        id="spotify-host-sess",
                        host_id="spotify:dj",
                        display_name="DJ Spotify",
                        auth_mode="spotify",
                        access_token_enc=cipher.encrypt("valid-access-token"),
                        token_expires_at=datetime.now(UTC) + timedelta(hours=1),
                        created_at=datetime.now(UTC),
                    )
                )
                await s.commit()

        asyncio.run(_seed_spotify_host())
        client.cookies.set("wbv_session", "spotify-host-sess")

        quiz = client.post("/api/quizzes", json={"title": "Auto Match Quiz"}).json()
        for payload in [
            {"nickname": "Astrid", "top_songs": ["Midnight City - M83"]},
            {"nickname": "Henrik", "top_songs": ["Unknown Obscure Track"]},
        ]:
            resp = client.post(f"/api/intake/{quiz['intake_token']}", json=payload)
            assert resp.status_code == 201

        # Default auto_search_spotify=True searches Spotify and masks matched track subtitle
        res = client.post(
            f"/api/quizzes/{quiz['id']}/questions/generate",
            json={"max_questions": 5, "replace_existing": True, "seed": 4},
        )
        assert res.status_code == 200
        qs = res.json()
        m83_q = next(q for q in qs if "Midnight City" in (q["reveal_detail"] or ""))
        assert m83_q["track"]["uri"] == "spotify:track:m83"
        assert m83_q["subtitle"] == "Listen closely — track details are masked until reveal."

        missing_q = next(q for q in qs if "Unknown Obscure Track" in (q["reveal_detail"] or ""))
        assert missing_q["track"] is None
        assert len(search_calls) == 2

        # auto_search_spotify=False skips Spotify search completely and accepts question_mix
        search_calls.clear()
        res_off = client.post(
            f"/api/quizzes/{quiz['id']}/questions/generate",
            json={
                "max_questions": 5,
                "replace_existing": True,
                "seed": 4,
                "auto_search_spotify": False,
                "question_mix": "balanced",
            },
        )
        assert res_off.status_code == 200
        assert search_calls == []
        assert all(q["track"] is None for q in res_off.json())


