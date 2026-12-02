from __future__ import annotations

from dataclasses import dataclass, field

from fastapi import WebSocket

from wrapped_quiz.application.game_service import GameRoom


@dataclass
class RoomConnections:
    hosts: set[WebSocket] = field(default_factory=set)
    players: dict[str, WebSocket] = field(default_factory=dict)


class WebSocketHub:
    def __init__(self) -> None:
        self._rooms: dict[str, RoomConnections] = {}

    def _bucket(self, pin: str) -> RoomConnections:
        key = pin.upper()
        if key not in self._rooms:
            self._rooms[key] = RoomConnections()
        return self._rooms[key]

    def attach_host(self, pin: str, ws: WebSocket) -> None:
        self._bucket(pin).hosts.add(ws)

    def detach_host(self, pin: str, ws: WebSocket) -> None:
        bucket = self._rooms.get(pin.upper())
        if bucket:
            bucket.hosts.discard(ws)

    def attach_player(self, pin: str, player_id: str, ws: WebSocket) -> None:
        self._bucket(pin).players[player_id] = ws

    def detach_player(self, pin: str, player_id: str, ws: WebSocket) -> None:
        bucket = self._rooms.get(pin.upper())
        if bucket and bucket.players.get(player_id) is ws:
            del bucket.players[player_id]

    async def broadcast_state(self, room: GameRoom) -> None:
        bucket = self._rooms.get(room.pin.upper())
        if not bucket:
            return

        host_payload = room.build_state_payload(for_host=True)
        dead_hosts: list[WebSocket] = []
        for ws in list(bucket.hosts):
            try:
                await ws.send_json(host_payload)
            except Exception:
                dead_hosts.append(ws)
        for ws in dead_hosts:
            bucket.hosts.discard(ws)

        dead_players: list[str] = []
        for pid, ws in list(bucket.players.items()):
            try:
                await ws.send_json(room.build_state_payload(for_host=False, player_id=pid))
            except Exception:
                dead_players.append(pid)
        for pid in dead_players:
            bucket.players.pop(pid, None)
            room.set_connected(pid, False)
