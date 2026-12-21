"""RAG (retrieval-augmented generation): find the bits of the town's knowledge that fit a question.

The knowledge lives in backend/knowledge/*.md, written like a small wiki. Each "## heading" section is one
chunk. To answer a question we look for the chunks that match it in two ways and mix the results:

1. Keyword search (BM25): chunks that share rare words with the question score high.
   Fast, needs nothing else, and great for names ("Hank", "burrito").
2. Meaning search (embeddings): a small local AI model (nomic-embed-text, run by Ollama) turns every chunk
   and the question into a list of numbers; chunks whose numbers point the same way mean similar things,
   even with different words ("I'm hurt" finds the first-aid kit).

The two ranked lists are joined with reciprocal rank fusion (each chunk scores 1/(60 + its place in each list)).
Embeddings of the knowledge are saved in a cache file, so they are only worked out again when a chunk changes.
If Ollama isn't running, keyword search still works on its own.
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import math
import re
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path

import httpx2 as httpx

log = logging.getLogger("rag")

KNOWLEDGE_DIR = Path(__file__).resolve().parent.parent / "knowledge"
CACHE_FILE = Path(__file__).resolve().parent.parent / ".cache" / "embeddings.json"
RRF_K = 60  # the usual constant for reciprocal rank fusion
QUERY_WAIT = 1.5  # seconds to wait for the meaning search; slower than that, keyword search answers alone

STOP_WORDS = set(
    "a after an and are as at be but by can do does for from get got has have he her him his how i if in is it its me my "
    "of on or our she so that the their them then there they this to up was we what when where which who why will "
    "with you your yours".split()
)


def stem(w: str) -> str:
    """A tiny word-ending trim, so different forms of a word match: tacos/taco, losing/lose, hidden/hide."""
    for end in ("ing", "ed", "es", "s"):
        if w.endswith(end) and len(w) - len(end) >= 3 and not w.endswith("ss"):
            w = w[: -len(end)]
            break
    if w.endswith("e") and len(w) > 3:
        w = w[:-1]
    if len(w) > 3 and w[-1] == w[-2] and w[-1] not in "aeiouls":  # hidd -> hid, stopp -> stop
        w = w[:-1]
    return w


def words(text: str) -> list[str]:
    """The words that matter in a text: lower-case, without the very common ones, endings trimmed."""
    return [stem(w) for w in re.findall(r"[a-z0-9]+", text.lower()) if w not in STOP_WORDS]


@dataclass
class Chunk:
    source: str  # file name, e.g. "shopkeepers.md"
    title: str  # the "## heading"
    text: str

    @property
    def full(self) -> str:
        return f"{self.title}\n{self.text}"

    @property
    def key(self) -> str:
        return hashlib.sha256(self.full.encode()).hexdigest()[:16]


def load_chunks(folder: Path = KNOWLEDGE_DIR) -> list[Chunk]:
    chunks = []
    for path in sorted(folder.glob("*.md")):
        title, lines = None, []
        for line in path.read_text(encoding="utf-8").splitlines() + ["## "]:
            if line.startswith("## "):
                if title and any(l.strip() for l in lines):
                    chunks.append(Chunk(path.name, title, " ".join(l.strip() for l in lines if l.strip())))
                title, lines = line[3:].strip(), []
            elif title is not None:
                lines.append(line)
    return chunks


class BM25:
    """The classic keyword-ranking formula used by search engines."""

    def __init__(self, docs: list[list[str]], k1: float = 1.5, b: float = 0.75):
        self.docs, self.k1, self.b = [Counter(d) for d in docs], k1, b
        self.lengths = [len(d) for d in docs]
        self.avg = sum(self.lengths) / max(len(docs), 1)
        seen = Counter(w for d in self.docs for w in d)
        n = len(docs)
        self.idf = {w: math.log(1 + (n - c + 0.5) / (c + 0.5)) for w, c in seen.items()}

    def scores(self, query: list[str]) -> list[float]:
        out = []
        for doc, length in zip(self.docs, self.lengths):
            s = 0.0
            for w in query:
                f = doc.get(w, 0)
                if f:
                    s += self.idf[w] * f * (self.k1 + 1) / (f + self.k1 * (1 - self.b + self.b * length / self.avg))
            out.append(s)
        return out


def cosine(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b))
    na, nb = math.sqrt(sum(x * x for x in a)), math.sqrt(sum(y * y for y in b))
    return dot / (na * nb) if na and nb else 0.0


@dataclass
class Knowledge:
    chunks: list[Chunk]
    embed_model: str
    vectors: list[list[float]] | None = None  # one per chunk, once Ollama has worked them out
    bm25: BM25 = field(init=False)

    def __post_init__(self) -> None:
        # the heading counts twice, so a question about "Hank" finds Hank's own section first
        self.bm25 = BM25([words(c.title) * 2 + words(c.text) for c in self.chunks])

    async def prepare(self, ollama: "Ollama") -> bool:
        """Works out (or loads from the cache) the embedding of every chunk. False if Ollama isn't there."""
        cache: dict[str, list[float]] = {}
        try:
            saved = json.loads(CACHE_FILE.read_text())
            if saved.get("model") == self.embed_model:
                cache = saved["vectors"]
        except (OSError, ValueError, KeyError):
            pass
        missing = [c for c in self.chunks if c.key not in cache]
        if missing:
            got = await ollama.embed([f"search_document: {c.full}" for c in missing])
            if got is None:
                return False
            cache.update({c.key: v for c, v in zip(missing, got)})
            try:
                CACHE_FILE.parent.mkdir(exist_ok=True)
                keep = {c.key: cache[c.key] for c in self.chunks}
                CACHE_FILE.write_text(json.dumps({"model": self.embed_model, "vectors": keep}))
            except OSError as e:
                log.warning("Could not save the embedding cache: %s", e)
        self.vectors = [cache[c.key] for c in self.chunks]
        return True

    async def search(self, question: str, ollama: "Ollama | None" = None, top: int = 4) -> list[Chunk]:
        rankings = []
        kw = self.bm25.scores(words(question))
        rankings.append([i for i in sorted(range(len(kw)), key=lambda i: -kw[i]) if kw[i] > 0])
        if ollama and self.vectors:
            try:
                q = await asyncio.wait_for(ollama.embed([f"search_query: {question}"]), QUERY_WAIT)
            except TimeoutError:
                log.info("Meaning search too slow this time; using keyword search")
                q = None
            if q:
                sim = [cosine(q[0], v) for v in self.vectors]
                rankings.append(sorted(range(len(sim)), key=lambda i: -sim[i])[: top * 3])
        fused: dict[int, float] = {}
        for ranking in rankings:
            for place, i in enumerate(ranking):
                fused[i] = fused.get(i, 0.0) + 1 / (RRF_K + place + 1)
        best = sorted(fused, key=lambda i: -fused[i])[:top]
        return [self.chunks[i] for i in best]


class Ollama:
    """Talks to Ollama, the free program that runs open AI models on this computer (http://localhost:11434)."""

    def __init__(self, url: str, embed_model: str, transport: httpx.AsyncBaseTransport | None = None):
        self.url, self.embed_model = url.rstrip("/"), embed_model
        self.http = httpx.AsyncClient(base_url=self.url, timeout=httpx.Timeout(60.0, connect=2.0), transport=transport)

    async def embed(self, texts: list[str]) -> list[list[float]] | None:
        try:
            r = await self.http.post("/api/embed", json={"model": self.embed_model, "input": texts, "keep_alive": "30m"})
            r.raise_for_status()
            return r.json()["embeddings"]
        except (httpx.HTTPError, ValueError, KeyError) as e:
            log.warning("Ollama embeddings not available: %s", e)
            return None

    async def load(self, model: str) -> bool:
        """Loads the model into memory ahead of time, so the first player doesn't wait for it."""
        try:
            r = await self.http.post("/api/chat", json={"model": model, "messages": [], "keep_alive": "30m"})
            r.raise_for_status()
            return True
        except httpx.HTTPError as e:
            log.warning("Ollama could not load %s: %s", model, e)
            return False

    async def chat(self, model: str, system: str, user: str, schema: dict, max_words: int = 80) -> dict | None:
        """One answer from the local language model, forced into the JSON shape `schema`."""
        try:
            r = await self.http.post(
                "/api/chat",
                json={
                    "model": model,
                    "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
                    "format": schema,
                    "stream": False,
                    "keep_alive": "30m",  # keep the model loaded so the next answer is quick
                    "options": {"temperature": 0.5, "num_predict": max_words * 3, "num_ctx": 4096},
                },
            )
            r.raise_for_status()
            return json.loads(r.json()["message"]["content"])
        except (httpx.HTTPError, ValueError, KeyError, TypeError) as e:
            log.warning("Ollama chat not available: %s", e)
            return None
