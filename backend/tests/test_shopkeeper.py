"""Tests for the AI shopkeepers and the RAG pipeline, with a pretend Ollama (no real AI needed)."""

import asyncio
import json

import httpx2 as httpx
import pytest
from fastapi.testclient import TestClient

from app import rag, shopkeeper
from app.main import app

ITEMS = [
    {"id": "sandwich", "name": "Sandwich", "price": 7, "desc": "+30 health", "place": "the counter"},
    {"id": "cola", "name": "Cola", "price": 4, "desc": "Run faster", "place": "the drinks fridge"},
]


def talk_body(message="Hi!", **extra):
    return {"shop": "Bay Mart", "place": "the counter", "items": ITEMS, "message": message, "player_name": "Asha", "cash": 50, **extra}


def fake_vector(text):
    """A pretend embedding: counts a few topic words, so texts about the same thing point the same way."""
    t = text.lower()
    topics = [("hurt", "health", "first-aid"), ("police", "stars"), ("taco", "burrito"), ("music", "record")]
    return [sum(t.count(w) for w in words) + 0.01 for words in topics]


class FakeOllama:
    """Pretends to be Ollama: remembers what it was asked and gives a set answer."""

    def __init__(self, answer=None, up=True):
        self.answer, self.up, self.chats, self.embeds = answer, up, [], 0

    def handle(self, request: httpx.Request) -> httpx.Response:
        if not self.up:
            raise httpx.ConnectError("Ollama is not running")
        body = json.loads(request.content)
        if request.url.path == "/api/embed":
            self.embeds += 1
            return httpx.Response(200, json={"embeddings": [fake_vector(t) for t in body["input"]]})
        if not body["messages"]:  # the server loading the model at start
            return httpx.Response(200, json={"done": True})
        self.chats.append(body)
        return httpx.Response(200, json={"message": {"role": "assistant", "content": json.dumps(self.answer)}})


@pytest.fixture
def use_fake(monkeypatch, tmp_path):
    def install(fake):
        monkeypatch.setattr(rag, "CACHE_FILE", tmp_path / "embeddings.json")
        monkeypatch.setattr(shopkeeper, "_ollama", rag.Ollama("http://ollama.test", "embed", transport=httpx.MockTransport(fake.handle)))
        monkeypatch.setattr(shopkeeper, "_knowledge", None)
        monkeypatch.setattr(shopkeeper, "_paused_until", 0.0)
        monkeypatch.setattr(shopkeeper, "limits", shopkeeper.Limits())
        return fake

    return install


def post(body):
    with TestClient(app) as client:
        return client.post("/ai/shopkeeper", json=body)


# ---------- the RAG pipeline ----------


def test_knowledge_is_split_into_sections():
    chunks = rag.load_chunks()
    titles = {c.title for c in chunks}
    assert {"Ravi of Bay Mart", "Hank of Dock Armory", "Losing the police", "Controls"} <= titles
    assert all(c.text and not c.text.startswith("#") for c in chunks)


def test_keyword_search_finds_the_right_section():
    asyncio.run(_test_keyword_search_finds_the_right_section())


async def _test_keyword_search_finds_the_right_section():
    kb = rag.Knowledge(rag.load_chunks(), "embed")
    assert (await kb.search("which shop sells burritos?"))[0].title == "Rosa of Taco Wave"
    assert (await kb.search("how do I hide from the cops and lose my stars"))[0].source == "police.md"


def test_meaning_search_and_cache(tmp_path, monkeypatch):
    asyncio.run(_test_meaning_search_and_cache(tmp_path, monkeypatch))


async def _test_meaning_search_and_cache(tmp_path, monkeypatch):
    monkeypatch.setattr(rag, "CACHE_FILE", tmp_path / "embeddings.json")
    fake = FakeOllama()
    ollama = rag.Ollama("http://ollama.test", "embed", transport=httpx.MockTransport(fake.handle))
    kb = rag.Knowledge(rag.load_chunks(), "embed")
    assert await kb.prepare(ollama) and fake.embeds == 1 and len(kb.vectors) == len(kb.chunks)
    # no shared keywords, but the meaning search still finds health sections
    found = await kb.search("I am hurt", ollama)
    assert any("health" in c.text.lower() for c in found)
    # a second start reads the cache instead of asking Ollama again
    again = rag.Knowledge(rag.load_chunks(), "embed")
    assert await again.prepare(ollama) and fake.embeds == 2  # 2 = only the question above, no new chunk embeds


def test_without_ollama_keyword_search_still_works(tmp_path, monkeypatch):
    asyncio.run(_test_without_ollama_keyword_search_still_works(tmp_path, monkeypatch))


async def _test_without_ollama_keyword_search_still_works(tmp_path, monkeypatch):
    monkeypatch.setattr(rag, "CACHE_FILE", tmp_path / "embeddings.json")
    ollama = rag.Ollama("http://ollama.test", "embed", transport=httpx.MockTransport(FakeOllama(up=False).handle))
    kb = rag.Knowledge(rag.load_chunks(), "embed")
    assert not await kb.prepare(ollama)
    assert (await kb.search("tell me about vinyl records", ollama))[0].title == "Mo of Tide Records"


# ---------- the shopkeepers ----------


def test_ai_answer_uses_knowledge_and_offers(use_fake):
    fake = use_fake(FakeOllama({"reply": "Fresh sandwich, made at six this morning!", "offer": "sandwich"}))
    r = post(talk_body("Do you have food?", history=[{"who": "player", "text": "Hello"}, {"who": "shopkeeper", "text": "Hi Asha!"}]))
    assert r.status_code == 200
    got = r.json()
    assert got["reply"] == "Fresh sandwich, made at six this morning!" and got["offer"] == "sandwich" and got["ai"] is True
    assert got["sources"][0] == "Ravi of Bay Mart"  # the shopkeeper always knows their own story
    sent = fake.chats[0]
    assert sent["model"] == shopkeeper.MODEL and sent["format"] == shopkeeper.SCHEMA and sent["stream"] is False
    system, msg = sent["messages"][0]["content"], sent["messages"][1]["content"]
    assert "Ravi" in system and "every morning at six" in system  # their own story is part of who they are
    assert "<town_knowledge>" in msg
    assert "Do you have food?" in msg and "Customer: Hello" in msg and "You: Hi Asha!" in msg
    assert "id=sandwich: Sandwich, $7" in msg and "Cola, $4, at the drinks fridge" in msg


def test_shopkeeper_can_answer_about_the_town(use_fake):
    fake = use_fake(FakeOllama({"reply": "Climb a ladder to a roof, the cops can't follow!", "offer": ""}))
    got = post(talk_body("the police are after me, how do I lose them?")).json()
    assert any(s in got["sources"] for s in ("Losing the police", "Rooftops and ladders"))
    assert "five seconds plus four seconds for every star" in fake.chats[0]["messages"][1]["content"]


@pytest.mark.parametrize("offer", ["cola", "unicorn", ""])
def test_offer_must_be_sold_where_the_player_stands(use_fake, offer):
    use_fake(FakeOllama({"reply": "Here you go", "offer": offer}))
    assert post(talk_body("cola please")).json()["offer"] is None


def test_ollama_not_running_uses_builtin_lines(use_fake):
    fake = use_fake(FakeOllama(up=False))
    got = post(talk_body("where is the cola?")).json()
    assert got == {"reply": "The cola is at the drinks fridge.", "offer": None, "ai": False, "sources": []}
    assert post(talk_body("I'd like a sandwich")).json()["offer"] == "sandwich"
    assert fake.chats == []


def test_per_minute_limit(use_fake, monkeypatch):
    monkeypatch.setattr(shopkeeper, "PER_MINUTE", 2)
    fake = use_fake(FakeOllama({"reply": "Hi!", "offer": ""}))
    answers = [post(talk_body()).json()["ai"] for _ in range(4)]
    assert answers == [True, True, False, False] and len(fake.chats) == 2


def test_message_too_long_is_refused(use_fake):
    use_fake(FakeOllama({"reply": "Hi!", "offer": ""}))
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


def test_slow_meaning_search_falls_back_to_keywords(tmp_path, monkeypatch):
    asyncio.run(_test_slow_meaning_search_falls_back_to_keywords(tmp_path, monkeypatch))


async def _test_slow_meaning_search_falls_back_to_keywords(tmp_path, monkeypatch):
    monkeypatch.setattr(rag, "CACHE_FILE", tmp_path / "embeddings.json")
    ollama = rag.Ollama("http://ollama.test", "embed", transport=httpx.MockTransport(FakeOllama().handle))
    kb = rag.Knowledge(rag.load_chunks(), "embed")
    assert await kb.prepare(ollama)
    monkeypatch.setattr(rag, "QUERY_WAIT", 0)  # no time at all for the meaning search
    assert (await kb.search("which shop sells burritos?", ollama))[0].title == "Rosa of Taco Wave"
