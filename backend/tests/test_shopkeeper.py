"""Tests for the AI shopkeepers, using a pretend Claude (no real AI calls, no cost)."""

import json
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from app import shopkeeper
from app.main import app

ITEMS = [
    {"id": "sandwich", "name": "Sandwich", "price": 7, "desc": "+30 health", "place": "the counter"},
    {"id": "cola", "name": "Cola", "price": 4, "desc": "Run faster", "place": "the drinks fridge"},
]


def talk_body(message="Hi!", **extra):
    return {"shop": "Bay Mart", "place": "the counter", "items": ITEMS, "message": message, "player_name": "Asha", "cash": 50, **extra}


class FakeClaude:
    """Pretends to be the Anthropic client: remembers what it was asked and gives a set answer."""

    def __init__(self, answer=None, stop_reason="end_turn", error=None):
        self.calls = []
        self.answer, self.stop_reason, self.error = answer, stop_reason, error
        self.beta = SimpleNamespace(messages=SimpleNamespace(create=self.create))

    async def create(self, **kwargs):
        self.calls.append(kwargs)
        if self.error:
            raise self.error
        return SimpleNamespace(stop_reason=self.stop_reason, content=[SimpleNamespace(type="text", text=json.dumps(self.answer))])


@pytest.fixture
def use_fake(monkeypatch):
    def install(fake):
        monkeypatch.setattr(shopkeeper, "_client", fake)
        monkeypatch.setattr(shopkeeper, "_paused_until", 0.0)
        monkeypatch.setattr(shopkeeper, "limits", shopkeeper.Limits())
        return fake

    return install


def post(body):
    with TestClient(app) as client:
        return client.post("/ai/shopkeeper", json=body)


def test_ai_answer_and_offer(use_fake):
    fake = use_fake(FakeClaude({"reply": "Fresh sandwich, just made!", "offer": "sandwich"}))
    r = post(talk_body("Do you have food?", history=[{"who": "player", "text": "Hello"}, {"who": "shopkeeper", "text": "Hi Asha!"}]))
    assert r.status_code == 200
    assert r.json() == {"reply": "Fresh sandwich, just made!", "offer": "sandwich", "ai": True}
    sent = fake.calls[0]
    assert sent["model"] == shopkeeper.MODEL
    assert sent["output_config"]["effort"] == "low"
    assert sent["output_config"]["format"]["type"] == "json_schema"
    assert sent["fallbacks"] == "default"
    assert "Ravi" in sent["system"]  # Bay Mart's shopkeeper
    msg = sent["messages"][0]["content"]
    assert "Do you have food?" in msg and "Customer: Hello" in msg and "You: Hi Asha!" in msg
    assert "id=sandwich: Sandwich, $7" in msg and "Cola, $4, at the drinks fridge" in msg


@pytest.mark.parametrize("offer", ["cola", "unicorn", ""])
def test_offer_must_be_sold_where_the_player_stands(use_fake, offer):
    use_fake(FakeClaude({"reply": "Here you go", "offer": offer}))
    assert post(talk_body("cola please")).json()["offer"] is None


def test_refusal_uses_builtin_line(use_fake):
    use_fake(FakeClaude({"reply": "x", "offer": ""}, stop_reason="refusal"))
    got = post(talk_body("I'd like a sandwich")).json()
    assert got == {"reply": "Sandwich? Sure, that's $7.", "offer": "sandwich", "ai": False}


def test_no_credentials_uses_builtin_lines(use_fake):
    fake = use_fake(FakeClaude(error=TypeError("Could not resolve authentication method")))
    got = post(talk_body("where is the cola?")).json()
    assert got == {"reply": "The cola is at the drinks fridge.", "offer": None, "ai": False}
    # after a failure the server stops asking for a while
    post(talk_body("hello"))
    assert len(fake.calls) == 1


def test_per_minute_limit(use_fake, monkeypatch):
    monkeypatch.setattr(shopkeeper, "PER_MINUTE", 2)
    fake = use_fake(FakeClaude({"reply": "Hi!", "offer": ""}))
    answers = [post(talk_body()).json()["ai"] for _ in range(4)]
    assert answers == [True, True, False, False] and len(fake.calls) == 2


def test_message_too_long_is_refused(use_fake):
    use_fake(FakeClaude({"reply": "Hi!", "offer": ""}))
    assert post(talk_body("x" * 500)).status_code == 422


def test_game_website_may_call_the_server():
    with TestClient(app) as client:
        r = client.options(
            "/ai/shopkeeper",
            headers={"Origin": "https://suhana2208.github.io", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type"},
        )
        assert r.headers.get("access-control-allow-origin") == "https://suhana2208.github.io"
        r = client.options("/ai/shopkeeper", headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "POST"})
        assert r.headers.get("access-control-allow-origin") is None
