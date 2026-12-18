from __future__ import annotations

import secrets
from contextlib import suppress

from fastapi import APIRouter, Depends, HTTPException, Query, WebSocket, WebSocketDisconnect, status

from wrapped_quiz.application.game_service import GameManager
from wrapped_quiz.application.quiz_service import ForbiddenError, NotFoundError, QuizService
from wrapped_quiz.infrastructure.audio_preview import AudioPreviewResolver
from wrapped_quiz.infrastructure.ws_hub import WebSocketHub
from wrapped_quiz.presentation.deps import (
    HostPrincipal,
    get_audio_preview_resolver,
    get_game_manager,
    get_quiz_service,
    get_ws_hub,
    require_host,
)
from wrapped_quiz.presentation.schemas import CreateGameSchema, JoinGameSchema

router = APIRouter(tags=["games"])


@router.post("/api/games", status_code=201)
async def create_game(
    body: CreateGameSchema,
    host: HostPrincipal = Depends(require_host),
    service: QuizService = Depends(get_quiz_service),
    games: GameManager = Depends(get_game_manager),
) -> dict:
    try:
        quiz = await service.get_quiz_for_host(body.quiz_id, host.host_id)
        questions = await service.list_questions(body.quiz_id, host.host_id)
        room = await games.create_and_save_room(quiz, questions)
        return {
            "pin": room.pin,
            "host_token": room.host_token,
            "quiz_title": quiz.title,
            "question_count": len(questions),
        }
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except ForbiddenError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.get("/api/games/{pin}")
async def get_game_info(
    pin: str,
    games: GameManager = Depends(get_game_manager),
) -> dict:
    room = await games.load_room(pin)
    if room is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Game PIN not found.")
    return {
        "pin": room.pin,
        "quiz_title": room.quiz.title,
        "phase": room.phase.value,
        "player_count": len(room.players),
    }


@router.get("/api/games/{pin}/questions/{question_id}/preview")
async def get_game_question_preview(
    pin: str,
    question_id: str,
    host: HostPrincipal = Depends(require_host),
    games: GameManager = Depends(get_game_manager),
    previews: AudioPreviewResolver = Depends(get_audio_preview_resolver),
) -> dict[str, str | None]:
    room = await games.load_room(pin)
    if room is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Game PIN not found.")
    if room.quiz.host_id != host.host_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not own this game room.",
        )
    question = next((q for q in room.questions if q.id == question_id), None)
    if question is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Question not found.")
    if question.track is None:
        return {"preview_url": None}
    # Never return track name, artist, or artwork so Spoiler Shield stays intact
    preview_url = await previews.resolve_preview(question.track.name, question.track.artist)
    return {"preview_url": preview_url}


@router.post("/api/games/{pin}/join")
async def join_game(
    pin: str,
    body: JoinGameSchema,
    games: GameManager = Depends(get_game_manager),
    hub: WebSocketHub = Depends(get_ws_hub),
) -> dict:
    room = await games.load_room(pin)
    if room is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Game PIN not found.")
    try:
        player = room.join_player(body.nickname, reconnect_token=body.reconnect_token)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    await games.save_room(room)
    await hub.broadcast_state(room)
    return {
        "pin": room.pin,
        "player_id": player.id,
        "nickname": player.nickname,
        "reconnect_token": player.reconnect_token,
    }


@router.websocket("/ws/host/{pin}")
async def host_ws(
    websocket: WebSocket,
    pin: str,
    token: str = Query(...),
) -> None:
    games: GameManager = websocket.app.state.game_manager
    hub: WebSocketHub = websocket.app.state.ws_hub
    room = await games.load_room(pin)
    if room is None or not secrets.compare_digest(room.host_token, token):
        await websocket.close(code=4401)
        return

    await websocket.accept()
    hub.attach_host(room.pin, websocket)

    try:
        await websocket.send_json(room.build_state_payload(for_host=True))
        while True:
            try:
                msg = await websocket.receive_json()
            except (ValueError, KeyError):
                continue
            if not isinstance(msg, dict):
                continue
            msg_type = msg.get("type")
            if msg_type == "ping":
                await websocket.send_json({"type": "pong"})
            elif msg_type == "advance":
                if games.get_room(room.pin) is not room:
                    await websocket.close(code=4404)
                    break
                try:
                    room.advance_phase()
                except ValueError as exc:
                    await websocket.send_json({"type": "error", "message": str(exc)})
                    continue
                await games.save_room(room)
                await hub.broadcast_state(room)
            elif msg_type == "reveal_next_clue":
                if games.get_room(room.pin) is not room:
                    await websocket.close(code=4404)
                    break
                try:
                    room.reveal_next_clue()
                except ValueError as exc:
                    await websocket.send_json({"type": "error", "message": str(exc)})
                    continue
                await games.save_room(room)
                await hub.broadcast_state(room)
            elif msg_type == "end_game":
                await games.delete_room(room.pin)
                await websocket.send_json({"type": "closed"})
                break
    except (WebSocketDisconnect, RuntimeError, OSError):
        pass
    finally:
        hub.detach_host(room.pin, websocket)


@router.websocket("/ws/player/{pin}")
async def player_ws(
    websocket: WebSocket,
    pin: str,
    token: str = Query(...),
) -> None:
    games: GameManager = websocket.app.state.game_manager
    hub: WebSocketHub = websocket.app.state.ws_hub
    room = await games.load_room(pin)
    if room is None:
        await websocket.close(code=4404)
        return

    player = next(
        (p for p in room.players.values() if secrets.compare_digest(p.reconnect_token, token)),
        None,
    )
    if player is None:
        await websocket.close(code=4401)
        return

    await websocket.accept()
    player.connected = True
    hub.attach_player(room.pin, player.id, websocket)

    try:
        await hub.broadcast_state(room)
        while True:
            try:
                msg = await websocket.receive_json()
            except (ValueError, KeyError):
                continue
            if not isinstance(msg, dict):
                continue
            msg_type = msg.get("type")
            if msg_type == "ping":
                await websocket.send_json({"type": "pong"})
            elif msg_type == "answer":
                if games.get_room(room.pin) is not room:
                    await websocket.close(code=4404)
                    break
                try:
                    room.submit_answer(
                        player.id,
                        option_index=msg.get("option_index"),
                        numeric_value=msg.get("numeric_value"),
                    )
                except ValueError as exc:
                    await websocket.send_json({"type": "error", "message": str(exc)})
                    continue
                await games.save_room(room)
                await hub.broadcast_state(room)
    except (WebSocketDisconnect, RuntimeError, OSError):
        pass
    finally:
        if hub.detach_player(room.pin, player.id, websocket):
            room.set_connected(player.id, False)
            with suppress(Exception):
                await hub.broadcast_state(room)
