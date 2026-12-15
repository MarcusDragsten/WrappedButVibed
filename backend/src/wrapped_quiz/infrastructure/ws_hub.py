from __future__ import annotations

import asyncio
from contextlib import suppress
from dataclasses import dataclass, field

from fastapi import WebSocket

from wrapped_quiz.application.game_service import GameRoom


@dataclass
class RoomConnections:
    hosts: set[WebSocket] = field(default_factory=set)
    players: dict[str, WebSocket] = field(default_factory=dict)


class WebSocketHub:
    def __init__(self, *, send_timeout: float = 3.0) -> None:
        self._rooms: dict[str, RoomConnections] = {}
        self._send_timeout = send_timeout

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

    def detach_player(self, pin: str, player_id: str, ws: WebSocket) -> bool:
        bucket = self._rooms.get(pin.upper())
        if bucket and bucket.players.get(player_id) is ws:
            del bucket.players[player_id]
            return True
        return False

    async def broadcast_state(self, room: GameRoom) -> None:
        bucket = self._rooms.get(room.pin.upper())
        if not bucket:
            return

        hosts = list(bucket.hosts)
        players = list(bucket.players.items())
        if not hosts and not players:
            return

        host_payload = room.build_state_payload(for_host=True) if hosts else None
        close_timeout = min(self._send_timeout, 1.0)

        async def _send_host(ws: WebSocket) -> None:
            try:
                await asyncio.wait_for(ws.send_json(host_payload), timeout=self._send_timeout)
            except Exception:
                bucket.hosts.discard(ws)
                with suppress(Exception):
                    await asyncio.wait_for(ws.close(), timeout=close_timeout)

        async def _send_player(pid: str, ws: WebSocket) -> None:
            payload = room.build_state_payload(for_host=False, player_id=pid)
            try:
                await asyncio.wait_for(ws.send_json(payload), timeout=self._send_timeout)
            except Exception:
                # Only evict if a newer socket has not already replaced this stale one.
                if bucket.players.get(pid) is ws:
                    del bucket.players[pid]
                    room.set_connected(pid, False)
                with suppress(Exception):
                    await asyncio.wait_for(ws.close(), timeout=close_timeout)

        tasks = [_send_host(ws) for ws in hosts] + [
            _send_player(pid, ws) for pid, ws in players
        ]
        await asyncio.gather(*tasks, return_exceptions=True)
