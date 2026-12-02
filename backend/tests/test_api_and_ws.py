from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from wrapped_quiz.infrastructure.config import Settings
from wrapped_quiz.presentation.app import create_app


def _make_app(tmp_path: Path):
    db_file = tmp_path / "test_wrapped.db"
    cfg = Settings(
        database_url=f"sqlite+aiosqlite:///{db_file}",
        app_secret="test-secret-key-for-unit-tests-only",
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

        for payload in [
            {
                "nickname": "Astrid",
                "top_songs": ["Midnight City"],
                "top_song_play_count": 180,
                "top_artists": ["M83", "The Weeknd"],
                "top_genres": ["Synthpop"],
                "minutes_listened": 42000,
                "listening_age": 29,
                "sound_status": "Long Distance Relationship",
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
