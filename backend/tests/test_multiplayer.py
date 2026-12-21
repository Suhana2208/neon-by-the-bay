"""Tests for the multiplayer server. Run from the backend folder:  .venv\\Scripts\\python -m pytest"""

import json

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from app import rooms as rooms_module
from app.main import app
from app.rooms import Player, clean_presence


def presence(**d):
    return json.dumps({"t": "p", "d": d})


def next_state(ws, want=lambda m: True):
    """Reads messages until one passes the check (the server sends 10 updates a second)."""
    for _ in range(50):
        msg = json.loads(ws.receive_text())
        if msg["t"] == "s" and want(msg):
            return msg
    raise AssertionError("no matching update")


def test_health():
    with TestClient(app) as client:
        r = client.get("/health")
        assert r.status_code == 200 and r.json()["ok"] is True


def test_two_players_see_each_other_and_leaving():
    with TestClient(app) as client:
        with client.websocket_connect("/ws/test-room") as a:
            hello_a = json.loads(a.receive_text())
            assert hello_a["t"] == "hello" and hello_a["peers"] == {}
            a.send_text(presence(x=10, z=20, n="Asha", m="foot"))
            with client.websocket_connect("/ws/test-room") as b:
                hello_b = json.loads(b.receive_text())
                # B sees A straight away, in the hello
                assert hello_b["peers"][hello_a["id"]]["n"] == "Asha"
                b.send_text(presence(x=1, z=2, n="Ben", m="car", t="bus"))
                got = next_state(a, lambda m: hello_b["id"] in m["peers"])
                assert got["peers"][hello_b["id"]] == {"x": 1, "z": 2, "n": "Ben", "m": "car", "t": "bus"}
                # a player never gets their own presence back
                a.send_text(presence(x=11))
                got = next_state(b, lambda m: m["peers"].get(hello_a["id"], {}).get("x") == 11)
                assert hello_b["id"] not in got["peers"]
            # B closed the game: A is told
            got = next_state(a, lambda m: m["left"])
            assert got["left"] == [hello_b["id"]]


def test_rooms_are_separate():
    with TestClient(app) as client:
        with client.websocket_connect("/ws/room-one") as a, client.websocket_connect("/ws/room-two") as b:
            json.loads(a.receive_text())
            assert json.loads(b.receive_text())["peers"] == {}
            a.send_text(presence(x=5))
            with client.websocket_connect("/ws/room-two") as c:
                assert json.loads(c.receive_text())["peers"] == {}


def test_bad_room_name_is_refused():
    with TestClient(app) as client:
        with pytest.raises(WebSocketDisconnect) as e:
            with client.websocket_connect("/ws/bad%20name!") as ws:
                ws.receive_text()
        assert e.value.code == 4400


def test_full_room_is_refused(monkeypatch):
    monkeypatch.setattr(rooms_module, "MAX_PLAYERS_PER_ROOM", 1)
    with TestClient(app) as client:
        with client.websocket_connect("/ws/tiny") as a:
            json.loads(a.receive_text())
            with pytest.raises(WebSocketDisconnect) as e:
                with client.websocket_connect("/ws/tiny") as b:
                    b.receive_text()
            assert e.value.code == 4429


def test_clean_presence_rejects_bad_messages():
    assert clean_presence("not json") is None
    assert clean_presence(json.dumps({"t": "x", "d": {}})) is None
    assert clean_presence(json.dumps({"t": "p", "d": [1, 2]})) is None
    assert clean_presence(presence(x="a" * 3000)) is None  # too big
    assert clean_presence(json.dumps({"t": "p", "d": {f"k{i}": 1 for i in range(40)}})) is None  # too many fields


def test_clean_presence_keeps_only_simple_values():
    got = clean_presence(presence(x=1.5, n="N" * 100, ok=True, junk={"a": 1}, say={"s": "Hi!" * 30, "at": 123}))
    assert got == {"x": 1.5, "n": "N" * 60, "ok": True, "say": {"s": ("Hi!" * 30)[:40], "at": 123}}


def test_rate_limit():
    async def send(_):
        pass

    p = Player(id="p", send=send)
    allowed = sum(p.allow_message() for _ in range(200))
    assert allowed <= rooms_module.BURST + 2


def test_empty_presence_is_not_sent_to_others():
    with TestClient(app) as client:
        with client.websocket_connect("/ws/empty-room") as a, client.websocket_connect("/ws/empty-room") as b:
            json.loads(a.receive_text())
            hello_b = json.loads(b.receive_text())
            b.send_text(presence())  # nothing to say yet
            b.send_text(presence(n="Ben", x=3))
            got = next_state(a, lambda m: hello_b["id"] in m["peers"])
            assert got["peers"][hello_b["id"]] == {"n": "Ben", "x": 3}


def test_battle_fields_reach_the_others():
    """Everything the delivery battle sends in one update must fit through the server's checks."""
    data = {k: 1 for k in ("x", "z", "h", "y", "t", "c", "lv", "rk", "w", "rn", "sc", "bt", "pk")}
    data |= {"m": "car", "who": "leo", "n": "Suhana", "g": "abc123", "pw": "f", "gr": "10020000", "hp": 64}
    data |= {"e1": "7|wrk|*|abc123|motorbike|16777215", "e2": "8|ok|abc123|car|16777215|1", "say": {"s": "Hi", "at": 1}}
    assert clean_presence(json.dumps({"t": "p", "d": data})) == data


def test_voice_handshake_goes_to_one_player_only():
    """A WebRTC offer from A reaches B (and only B), with A's id, so B can answer."""
    with TestClient(app) as client:
        with client.websocket_connect("/ws/voice") as a, client.websocket_connect("/ws/voice") as b:
            id_a, id_b = json.loads(a.receive_text())["id"], json.loads(b.receive_text())["id"]
            offer = "v=0 " + "x" * 5000  # bigger than a presence may be
            a.send_text(json.dumps({"t": "r", "to": id_b, "d": offer}, separators=(",", ":")))
            got = json.loads(b.receive_text())
            assert got == {"t": "r", "from": id_a, "d": offer}
