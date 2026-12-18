from __future__ import annotations

import asyncio
import json
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from wrapped_quiz.application.game_service import GameManager, GameRoom
from wrapped_quiz.domain.entities import (
    GamePhase,
    ProfileClue,
    ProfileDossier,
    Question,
    QuestionKind,
    Quiz,
    RoundCategory,
    ScoringConfig,
    TrackRef,
)
from wrapped_quiz.infrastructure.config import Settings
from wrapped_quiz.infrastructure.db import Database, LiveGameRoomORM
from wrapped_quiz.infrastructure.repositories import SqlLiveGameRoomRepository
from wrapped_quiz.presentation.app import create_app


def _make_app(tmp_path: Path):
    db_file = tmp_path / "persisted_rooms.db"
    cfg = Settings(
        database_url=f"sqlite+aiosqlite:///{db_file}",
        app_secret="test-secret-key-for-persistence-tests",
        dev_host_passphrase="secret-pass",
        spotify_client_id="",
    )
    return create_app(settings=cfg)


def _sample_quiz_and_questions() -> tuple[Quiz, list[Question]]:
    now = datetime(2026, 12, 18, 12, 0, tzinfo=UTC)
    quiz = Quiz(
        id="quiz-persist-1",
        host_id="dev:local-host",
        title="Persistence Party 2026",
        intake_token="intake-tok-1",
        wrapped_share_token="share-tok-1",
        submissions_open=False,
        scoring=ScoringConfig(
            speed_bonus_enabled=True,
            timer_enabled=True,
            default_timer_seconds=25,
            base_points=1200,
            max_speed_bonus=600,
            numeric_tolerance_pct=0.2,
        ),
        created_at=now,
        updated_at=now,
    )
    q1 = Question(
        id="q-boss-1",
        quiz_id=quiz.id,
        position=0,
        category=RoundCategory.MYSTERY_PROFILE,
        kind=QuestionKind.MULTIPLE_CHOICE,
        prompt="Whose 2026 Wrapped dossier is this?",
        subtitle="Clues unlock progressively",
        options=["Astrid", "Henrik", "Nora"],
        correct_option_index=0,
        reveal_detail="Astrid streamed M83 180 times.",
        spoiler_shield=True,
        track=TrackRef(
            uri="spotify:track:m83",
            name="Midnight City",
            artist="M83",
            album_image_url="https://example.com/art.jpg",
            start_ms=15000,
            external_url="https://open.spotify.com/track/m83",
            album_name="Hurry Up, We're Dreaming",
        ),
        timer_seconds=30,
        subject_nickname="Astrid",
        points_multiplier=2,
        profile_dossier=ProfileDossier(
            clues=[
                ProfileClue(label="Listening Age", value="29", stage=1),
                ProfileClue(label="Top Genre", value="Synthpop", stage=2),
                ProfileClue(label="Top Song", value="Midnight City", stage=3),
            ],
            top_artist="M83",
            top_song="Midnight City",
            minutes_listened=42000,
            avatar_initial="A",
        ),
    )
    q2 = Question(
        id="q-num-2",
        quiz_id=quiz.id,
        position=1,
        category=RoundCategory.MINUTES_AND_AGE,
        kind=QuestionKind.NUMERIC_GUESS,
        prompt="How many minutes did Henrik listen in 2026?",
        correct_numeric_value=68000.0,
        numeric_unit="minutes",
        numeric_min=10000.0,
        numeric_max=120000.0,
        reveal_detail="68,000 minutes!",
        timer_seconds=30,
        subject_nickname="Henrik",
    )
    return quiz, [q1, q2]


def test_game_room_snapshot_round_trip_and_clock_safe_restore() -> None:
    quiz, questions = _sample_quiz_and_questions()
    room = GameRoom(pin="AB12CD", quiz=quiz, questions=questions, host_token="host-secret-tok")

    alice = room.join_player("Alice")
    bob = room.join_player("Bob")
    assert alice.connected is True
    assert bob.connected is True

    # Play Q1 (multiple choice with Spoiler Shield + ProfileDossier + manual clue stage)
    room.advance_phase()  # QUESTION_INTRO
    room.advance_phase()  # QUESTION_ACTIVE
    assert room.reveal_next_clue() == 2
    alice_q1 = room.submit_answer(alice.id, option_index=0)
    assert alice_q1.is_correct is True
    room.advance_phase()  # QUESTION_REVEAL (updates score, streak, previous_rank)
    room.advance_phase()  # LEADERBOARD
    room.advance_phase()  # Q2 QUESTION_INTRO
    room.advance_phase()  # Q2 QUESTION_ACTIVE

    # Round-trip through JSON to verify pure JSON serializability
    encoded = json.dumps(room.to_snapshot())
    restored = GameRoom.from_snapshot(json.loads(encoded))

    assert restored.pin == "AB12CD"
    assert restored.host_token == "host-secret-tok"
    assert restored.phase == GamePhase.QUESTION_ACTIVE
    assert restored.current_index == 1
    assert restored.question_started_monotonic is None
    assert restored.question_started_epoch_ms == room.question_started_epoch_ms
    assert restored.quiz == quiz
    assert restored.questions == questions

    # Restored players must start disconnected while keeping scores, streaks, and tokens
    assert restored.players[alice.id].connected is False
    assert restored.players[bob.id].connected is False
    assert restored.players[alice.id].score == alice.score
    assert restored.players[alice.id].streak == 1
    assert restored.players[alice.id].previous_rank == alice.previous_rank
    assert restored.players[alice.id].reconnect_token == alice.reconnect_token
    assert restored.answers_by_question["q-boss-1"][alice.id] == alice_q1

    # Clock-safe elapsed_ms after restart using question_started_epoch_ms
    restored.question_started_epoch_ms = int(time.time() * 1000) - 5000
    bob_q2 = restored.submit_answer(bob.id, numeric_value=68000.0)
    assert 4000 <= bob_q2.elapsed_ms <= 7000
    assert bob_q2.is_correct is True
    assert bob_q2.points_awarded > 0

    # Future wall-clock skew clamps elapsed_ms cleanly to 0
    restored.question_started_epoch_ms = int(time.time() * 1000) + 60_000
    alice_q2 = restored.submit_answer(alice.id, numeric_value=67500.0)
    assert alice_q2.elapsed_ms == 0
    assert alice_q2.is_correct is True


def test_simulated_server_restart_preserves_room_and_ws_reconnect(tmp_path: Path) -> None:
    app_v1 = _make_app(tmp_path)
    with TestClient(app_v1) as client1:
        assert (
            client1.post(
                "/api/auth/dev-login",
                json={"passphrase": "secret-pass", "display_name": "DJ Host"},
            ).status_code
            == 200
        )
        quiz_id = client1.post("/api/quizzes", json={"title": "Restart Survival Quiz"}).json()["id"]

        q1 = client1.post(
            f"/api/quizzes/{quiz_id}/questions",
            json={
                "position": 0,
                "category": "top_song_mystery",
                "kind": "multiple_choice",
                "prompt": "Who streamed Midnight City?",
                "options": ["Astrid", "Henrik"],
                "correct_option_index": 0,
                "spoiler_shield": True,
                "track": {
                    "uri": "spotify:track:m83",
                    "name": "Midnight City",
                    "artist": "M83",
                    "start_ms": 10000,
                },
            },
        ).json()
        client1.post(
            f"/api/quizzes/{quiz_id}/questions",
            json={
                "position": 1,
                "category": "minutes_and_age",
                "kind": "numeric_guess",
                "prompt": "Guess Henrik's listening minutes",
                "correct_numeric_value": 50000,
                "numeric_unit": "minutes",
                "numeric_min": 10000,
                "numeric_max": 90000,
            },
        )

        game = client1.post("/api/games", json={"quiz_id": quiz_id}).json()
        pin = game["pin"]
        host_token = game["host_token"]

        p1 = client1.post(f"/api/games/{pin}/join", json={"nickname": "Nora"}).json()
        p2 = client1.post(f"/api/games/{pin}/join", json={"nickname": "Sander"}).json()

        with (
            client1.websocket_connect(f"/ws/host/{pin}?token={host_token}") as h_ws,
            client1.websocket_connect(
                f"/ws/player/{pin}?token={p1['reconnect_token']}"
            ) as p1_ws,
        ):
            assert h_ws.receive_json()["phase"] == "LOBBY"
            _ = p1_ws.receive_json()
            _ = h_ws.receive_json()

            # Complete Q1 so Nora earns a score & streak, then move into Q2 QUESTION_ACTIVE
            h_ws.send_json({"type": "advance"})  # Q1 INTRO
            _ = h_ws.receive_json()
            _ = p1_ws.receive_json()

            h_ws.send_json({"type": "advance"})  # Q1 ACTIVE
            _ = h_ws.receive_json()
            _ = p1_ws.receive_json()

            p1_ws.send_json({"type": "answer", "option_index": q1["correct_option_index"]})
            _ = h_ws.receive_json()
            _ = p1_ws.receive_json()

            h_ws.send_json({"type": "advance"})  # Q1 REVEAL
            rev = h_ws.receive_json()
            p1_rev = p1_ws.receive_json()
            nora_score_before_restart = p1_rev["me"]["score"]
            assert nora_score_before_restart >= 1000
            assert rev["phase"] == "QUESTION_REVEAL"

            h_ws.send_json({"type": "advance"})  # LEADERBOARD
            _ = h_ws.receive_json()
            _ = p1_ws.receive_json()

            h_ws.send_json({"type": "advance"})  # Q2 INTRO
            _ = h_ws.receive_json()
            _ = p1_ws.receive_json()

            h_ws.send_json({"type": "advance"})  # Q2 ACTIVE
            assert h_ws.receive_json()["phase"] == "QUESTION_ACTIVE"
            assert p1_ws.receive_json()["phase"] == "QUESTION_ACTIVE"

    # Simulate a full backend restart with a fresh FastAPI app & GameManager on the same DB
    app_v2 = _make_app(tmp_path)
    with TestClient(app_v2) as client2:
        info = client2.get(f"/api/games/{pin}")
        assert info.status_code == 200
        assert info.json()["phase"] == "QUESTION_ACTIVE"
        assert info.json()["player_count"] == 2

        # Also verify lazy load-on-miss if the in-memory cache is empty
        app_v2.state.game_manager._rooms.clear()
        info_after_miss = client2.get(f"/api/games/{pin}")
        assert info_after_miss.status_code == 200
        assert info_after_miss.json()["pin"] == pin

        # Clear cache again before WS reconnect to prove host_ws hydrates lazily too
        app_v2.state.game_manager._rooms.clear()
        with client2.websocket_connect(f"/ws/host/{pin}?token={host_token}") as h_ws2:
            restored_host_state = h_ws2.receive_json()
            assert restored_host_state["phase"] == "QUESTION_ACTIVE"
            assert restored_host_state["question_index"] == 1
            by_name = {p["nickname"]: p for p in restored_host_state["players"]}
            assert by_name["Nora"]["score"] == nora_score_before_restart
            assert by_name["Nora"]["connected"] is False
            assert by_name["Sander"]["connected"] is False

            # Player reconnects with original reconnect_token and answers Q2
            with client2.websocket_connect(
                f"/ws/player/{pin}?token={p1['reconnect_token']}"
            ) as p1_ws2:
                p1_state = p1_ws2.receive_json()
                host_after_p1 = h_ws2.receive_json()
                assert p1_state["phase"] == "QUESTION_ACTIVE"
                assert p1_state["me"]["score"] == nora_score_before_restart
                assert p1_state["me"]["streak"] == 1
                assert any(
                    p["nickname"] == "Nora" and p["connected"] is True
                    for p in host_after_p1["players"]
                )

                p1_ws2.send_json({"type": "answer", "numeric_value": 50000})
                assert h_ws2.receive_json()["question"]["answered_count"] == 1
                assert p1_ws2.receive_json()["me"]["has_answered"] is True

                h_ws2.send_json({"type": "advance"})  # Q2 REVEAL
                h_rev2 = h_ws2.receive_json()
                p1_rev2 = p1_ws2.receive_json()
                assert h_rev2["phase"] == "QUESTION_REVEAL"
                assert p1_rev2["me"]["score"] > nora_score_before_restart
                assert p1_rev2["me"]["streak"] == 2

                # Rejoin endpoint still recognizes Player 2 after restart
                rejoin = client2.post(
                    f"/api/games/{pin}/join",
                    json={"nickname": "", "reconnect_token": p2["reconnect_token"]},
                )
                assert rejoin.status_code == 200
                assert rejoin.json()["nickname"] == "Sander"


@pytest.mark.asyncio
async def test_concurrent_saves_preserve_all_answers_and_expiry_prunes(tmp_path: Path) -> None:
    db = Database(f"sqlite+aiosqlite:///{tmp_path / 'concurrent.db'}")
    await db.create_tables()
    try:
        repo = SqlLiveGameRoomRepository(db.session_factory)
        mgr = GameManager(repository=repo)
        quiz, questions = _sample_quiz_and_questions()
        room = await mgr.create_and_save_room(quiz, questions)

        players = [room.join_player(f"Player{i}") for i in range(6)]
        room.advance_phase()  # INTRO
        room.advance_phase()  # ACTIVE
        await mgr.save_room(room)

        async def _answer_and_save(player_id: str, opt: int) -> None:
            room.submit_answer(player_id, option_index=opt)
            await mgr.save_room(room)

        await asyncio.gather(*[_answer_and_save(p.id, idx % 3) for idx, p in enumerate(players)])

        # Fresh manager loading from DB must see every single concurrent answer
        fresh_mgr = GameManager(repository=repo)
        loaded = await fresh_mgr.load_room(room.pin)
        assert loaded is not None
        assert set(loaded.answers_by_question["q-boss-1"].keys()) == {p.id for p in players}

        # Seed an expired room and verify warm_load prunes it while keeping active rooms
        expired_room = GameRoom(
            pin="OLD999", quiz=quiz, questions=questions, host_token="expired-tok"
        )
        await repo.upsert(
            pin=expired_room.pin,
            quiz_id=quiz.id,
            host_id=quiz.host_id,
            state_json=expired_room.to_snapshot(),
            expires_at=datetime.now(UTC) - timedelta(minutes=5),
        )
        restarted_mgr = GameManager(repository=repo)
        loaded_count = await restarted_mgr.warm_load()
        assert loaded_count == 1
        assert restarted_mgr.get_room(room.pin) is not None
        assert restarted_mgr.get_room("OLD999") is None
        assert await restarted_mgr.load_room("OLD999") is None
    finally:
        await db.dispose()


def test_end_game_quiz_delete_and_account_delete_clean_up_persisted_rooms(tmp_path: Path) -> None:
    app = _make_app(tmp_path)
    with TestClient(app) as client:
        # Register a real host account so DELETE /api/auth/account can be verified
        reg = client.post(
            "/api/auth/register",
            json={
                "username": "roomhost",
                "password": "strongpassword123",
                "display_name": "Room Host",
            },
        )
        assert reg.status_code == 201

        def _create_quiz_and_room(title: str) -> tuple[str, str, str]:
            qid = client.post("/api/quizzes", json={"title": title}).json()["id"]
            client.post(
                f"/api/quizzes/{qid}/questions",
                json={
                    "position": 0,
                    "category": "top_artist",
                    "kind": "multiple_choice",
                    "prompt": "Top artist?",
                    "options": ["A", "B"],
                    "correct_option_index": 0,
                },
            )
            game = client.post("/api/games", json={"quiz_id": qid}).json()
            return qid, game["pin"], game["host_token"]

        async def _db_pins() -> set[str]:
            async with app.state.db.session_factory() as session:
                rows = await session.scalars(select(LiveGameRoomORM.pin))
                return set(rows.all())

        # 1. end_game deletes room from memory & DB
        _, pin_end, tok_end = _create_quiz_and_room("End Game Quiz")
        assert pin_end in asyncio.run(_db_pins())
        with client.websocket_connect(f"/ws/host/{pin_end}?token={tok_end}") as ws:
            _ = ws.receive_json()
            ws.send_json({"type": "end_game"})
            assert ws.receive_json() == {"type": "closed"}
        assert pin_end not in asyncio.run(_db_pins())
        assert client.get(f"/api/games/{pin_end}").status_code == 404

        # 2. Deleting a quiz cleans up its persisted & in-memory room
        quiz_del_id, pin_quiz_del, _ = _create_quiz_and_room("Delete Quiz")
        assert pin_quiz_del in asyncio.run(_db_pins())
        assert client.delete(f"/api/quizzes/{quiz_del_id}").status_code == 200
        assert pin_quiz_del not in asyncio.run(_db_pins())
        assert client.get(f"/api/games/{pin_quiz_del}").status_code == 404

        # 3. Deleting the host account cleans up all remaining persisted & in-memory rooms
        _, pin_acct_del, _ = _create_quiz_and_room("Delete Account Quiz")
        assert pin_acct_del in asyncio.run(_db_pins())
        assert client.delete("/api/auth/account").status_code == 200
        assert asyncio.run(_db_pins()) == set()
        assert client.get(f"/api/games/{pin_acct_del}").status_code == 404
