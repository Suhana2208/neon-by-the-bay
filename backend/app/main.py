"""The Neon by the Bay game server.

Run it on your computer (from the backend folder):
    .venv\\Scripts\\python -m uvicorn app.main:app --reload

Then open the game with  ?server=ws://localhost:8000  added to its link.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import os

from fastapi import FastAPI, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

from .rooms import BadRoomName, RoomFull, Rooms
from .shopkeeper import TalkReply, TalkRequest, talk, warm_up

IDLE_TIMEOUT = 30  # seconds: a player who sends nothing this long is disconnected (the game sends every 2 s even when paused)

@contextlib.asynccontextmanager
async def lifespan(app: FastAPI):
    # get the AI shopkeepers ready in the background; the server takes players straight away
    task = asyncio.create_task(warm_up())
    yield
    task.cancel()


app = FastAPI(title="Neon by the Bay server", version="1.2.0", lifespan=lifespan)
rooms = Rooms()

# which websites may call this server from the browser (the online game, and the game while developing)
ALLOWED_ORIGINS = os.environ.get(
    "ALLOWED_ORIGINS", "https://suhana2208.github.io,http://localhost:5173,http://127.0.0.1:5173"
).split(",")
app.add_middleware(CORSMiddleware, allow_origins=ALLOWED_ORIGINS, allow_methods=["GET", "POST"], allow_headers=["Content-Type"])


@app.get("/")
def home() -> dict[str, str]:
    return {"game": "Neon by the Bay", "multiplayer": "/ws/{room}", "shopkeeper": "POST /ai/shopkeeper", "health": "/health"}


@app.get("/health")
def health() -> dict[str, object]:
    """For the hosting service (and you) to check the server is alive."""
    return {"ok": True, **rooms.stats()}


@app.post("/ai/shopkeeper")
async def shopkeeper(req: TalkRequest, request: Request) -> TalkReply:
    """The player says something to a shopkeeper; the shopkeeper answers (with AI when it's set up)."""
    who = request.client.host if request.client else "unknown"
    return await talk(req, who)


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
            if raw.startswith('{"t":"r"'):
                await rooms.relay(room, player, raw)   # voice-chat handshake for one other player
            else:
                rooms.update(room, player, raw)
    except (WebSocketDisconnect, asyncio.TimeoutError, RuntimeError):
        pass
    finally:
        rooms.leave(room, player)
        try:
            await ws.close()
        except RuntimeError:
            pass
