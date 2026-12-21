"""Multiplayer rooms: everyone in the same room sees everyone else.

How it works
------------
* Each player's browser connects with a WebSocket (a connection that stays open both ways).
* About 10 times a second the browser sends its "presence": where the player is, which way they
  face, what they drive, their name and rank, and the last thing they said.
* The server keeps everyone's latest presence. Ten times a second (one "tick") it sends each player
  ONE message with everybody who changed since the last tick, plus who left.
  Batching like this keeps the game smooth even with many players: no flood of tiny messages.

The server never trusts what a browser sends: messages that are too big, too frequent or not the
right shape are dropped, and the game in the browser checks every number again before using it.
"""

from __future__ import annotations

import asyncio
import json
import re
import secrets
import time
from dataclasses import dataclass, field
from typing import Any, Awaitable, Callable

TICK = 0.1  # seconds between updates sent to players (10 per second)
MAX_MESSAGE = 2000  # bytes: a presence message is normally about 200
MAX_KEYS = 32  # a presence has about 25 fields (position, battle, race, gun, chat)
MAX_RELAY = 16000  # bytes: a voice-chat handshake (WebRTC offer or answer) is a few thousand
MAX_PLAYERS_PER_ROOM = 60
MAX_ROOMS = 500
RATE_PER_SECOND = 30  # a player may send this many messages a second (the game sends 10)
BURST = 60
ROOM_NAME = re.compile(r"^[\w-]{1,24}$")

Send = Callable[[str], Awaitable[None]]


class RoomFull(Exception):
    pass


class BadRoomName(Exception):
    pass


@dataclass
class Player:
    id: str
    send: Send
    presence: dict[str, Any] = field(default_factory=dict)
    # rate limit: a "bucket" of tokens that refills over time; each message uses one
    tokens: float = BURST
    refilled: float = field(default_factory=time.monotonic)

    def allow_message(self) -> bool:
        now = time.monotonic()
        self.tokens = min(BURST, self.tokens + (now - self.refilled) * RATE_PER_SECOND)
        self.refilled = now
        if self.tokens < 1:
            return False
        self.tokens -= 1
        return True


def clean_presence(raw: str) -> dict[str, Any] | None:
    """Turns one message from a browser into a presence update, or None if it isn't acceptable."""
    if len(raw.encode("utf-8")) > MAX_MESSAGE:
        return None
    try:
        msg = json.loads(raw)
    except ValueError:
        return None
    if not isinstance(msg, dict) or msg.get("t") != "p":
        return None
    data = msg.get("d")
    if not isinstance(data, dict) or len(data) > MAX_KEYS:
        return None
    out: dict[str, Any] = {}
    for key, value in data.items():
        if not isinstance(key, str) or len(key) > 12:
            return None
        # only plain values (numbers, text, true/false) and one small object (the last chat line)
        if isinstance(value, (int, float, bool)) or value is None:
            out[key] = value
        elif isinstance(value, str):
            out[key] = value[:60]
        elif isinstance(value, dict) and key == "say":
            s, at = value.get("s"), value.get("at")
            if isinstance(s, str) and isinstance(at, (int, float)):
                out[key] = {"s": s[:40], "at": at}
    return out


class Room:
    def __init__(self, name: str) -> None:
        self.name = name
        self.players: dict[str, Player] = {}
        self.changed: set[str] = set()
        self.left: set[str] = set()
        self.task: asyncio.Task[None] | None = None

    def snapshot(self, but: str) -> dict[str, dict[str, Any]]:
        return {pid: p.presence for pid, p in self.players.items() if pid != but and p.presence}

    async def tick(self) -> None:
        """Sends every player what changed since the last tick (not including themselves)."""
        if not self.changed and not self.left:
            return
        changed, left = self.changed, list(self.left)
        self.changed, self.left = set(), set()
        sends = []
        for pid, player in list(self.players.items()):
            peers = {
                other: self.players[other].presence
                for other in changed
                if other != pid and other in self.players and self.players[other].presence
            }
            if peers or left:
                sends.append(player.send(json.dumps({"t": "s", "peers": peers, "left": left}, separators=(",", ":"))))
        # a player whose connection broke is removed by their own connection handler
        await asyncio.gather(*sends, return_exceptions=True)

    async def run(self, rooms: "Rooms") -> None:
        try:
            while self.players:
                await asyncio.sleep(TICK)
                await self.tick()
        finally:
            rooms.forget(self)


class Rooms:
    """All the rooms on this server."""

    def __init__(self) -> None:
        self.rooms: dict[str, Room] = {}

    def stats(self) -> dict[str, int]:
        return {"rooms": len(self.rooms), "players": sum(len(r.players) for r in self.rooms.values())}

    def join(self, name: str, send: Send) -> tuple[Room, Player]:
        if not ROOM_NAME.match(name):
            raise BadRoomName(name)
        room = self.rooms.get(name)
        if room is None:
            if len(self.rooms) >= MAX_ROOMS:
                raise RoomFull(name)
            room = self.rooms[name] = Room(name)
        if len(room.players) >= MAX_PLAYERS_PER_ROOM:
            raise RoomFull(name)
        player = Player(id=secrets.token_hex(5), send=send)
        room.players[player.id] = player
        if room.task is None or room.task.done():
            room.task = asyncio.create_task(room.run(self))
        return room, player

    def update(self, room: Room, player: Player, raw: str) -> bool:
        """A message from a player. Returns False if it was rejected."""
        if not player.allow_message():
            return False
        patch = clean_presence(raw)
        if patch is None:
            return False
        player.presence.update(patch)
        room.changed.add(player.id)
        return True

    async def relay(self, room: Room, player: Player, raw: str) -> bool:
        """Passes a voice-chat handshake from one player to one other player in the same room.

        The voice itself never goes through this server: once the two browsers have swapped these
        messages they talk to each other directly (WebRTC)."""
        if len(raw.encode("utf-8")) > MAX_RELAY or not player.allow_message():
            return False
        try:
            msg = json.loads(raw)
        except ValueError:
            return False
        to, data = msg.get("to") if isinstance(msg, dict) else None, msg.get("d") if isinstance(msg, dict) else None
        target = room.players.get(to) if isinstance(to, str) else None
        if target is None or target is player or not isinstance(data, str):
            return False
        try:
            await target.send(json.dumps({"t": "r", "from": player.id, "d": data}, separators=(",", ":")))
        except Exception:  # their connection just broke; their own handler cleans up
            return False
        return True

    def leave(self, room: Room, player: Player) -> None:
        if room.players.pop(player.id, None) is not None:
            room.changed.discard(player.id)
            room.left.add(player.id)

    def forget(self, room: Room) -> None:
        if not room.players and self.rooms.get(room.name) is room:
            del self.rooms[room.name]
