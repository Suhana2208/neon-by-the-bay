"""The Neon by the Bay game server.

Run it on your computer (from the backend folder):
    .venv\\Scripts\\python -m uvicorn app.main:app --reload

Then open the game with  ?server=ws://localhost:8000  added to its link.
"""

from __future__ import annotations

import asyncio
import json

from fastapi import FastAPI, WebSocket, WebSocketDisconnect

from .rooms import BadRoomName, RoomFull, Rooms

IDLE_TIMEOUT = 30  # seconds: a player who sends nothing this long is disconnected (the game sends every 2 s even when paused)

app = FastAPI(title="Neon by the Bay server", version="1.0.0")
rooms = Rooms()


@app.get("/")
def home() -> dict[str, str]:
    return {"game": "Neon by the Bay", "multiplayer": "/ws/{room}", "health": "/health"}


@app.get("/health")
def health() -> dict[str, object]:
    """For the hosting service (and you) to check the server is alive."""
    return {"ok": True, **rooms.stats()}


@app.websocket("/ws/{room_name}")
async def play(ws: WebSocket, room_name: str) -> None:
    """One player's connection, for as long as they have the game open."""
    await ws.accept()
    try:
        room, player = rooms.join(room_name, ws.send_text)
    except BadRoomName:
        await ws.close(code=4400, reason="bad room name")
        return
    except RoomFull:
        await ws.close(code=4429, reason="room is full")
        return
    try:
        # say hello: your id, and everyone who is already here
        await ws.send_text(json.dumps({"t": "hello", "id": player.id, "peers": room.snapshot(but=player.id)}, separators=(",", ":")))
        while True:
            raw = await asyncio.wait_for(ws.receive_text(), timeout=IDLE_TIMEOUT)
            rooms.update(room, player, raw)
    except (WebSocketDisconnect, asyncio.TimeoutError, RuntimeError):
        pass
    finally:
        rooms.leave(room, player)
        try:
            await ws.close()
        except RuntimeError:
            pass
