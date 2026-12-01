from __future__ import annotations

import hashlib
import json
from pathlib import Path

from fastapi.testclient import TestClient

from memory_agent import api, seed
from memory_agent.engine import MemoryEngine
from memory_agent.store import MemoryStore


class DummyOpenAI:
    """Offline stand-in: seeding never calls the model, so these raise."""

    chat_model = "gpt-4o-mini"
    embed_model = "text-embedding-3-small"

    def embed(self, text: str) -> list[float]:
        raise AssertionError("seeding must not call the embed model")

    def chat(self, messages, tools=None, model=None):
        raise AssertionError("seeding must not call the chat model")


def _engine(tmp_path: Path | None = None) -> MemoryEngine:
    store = MemoryStore(persist_path=str(tmp_path / "memory.json") if tmp_path else None)
    return MemoryEngine(client=DummyOpenAI(), store=store)


def test_shipped_seed_file_matches_canned_trace() -> None:
    data = seed.load_seed_data()
    assert set(data) == {"user-a", "user-b"}
    assert len(data["user-a"]) == 7
    assert len(data["user-b"]) == 3
    trace_path = Path(seed.__file__).parents[2] / "web" / "canned-trace.json"
    trace = json.loads(trace_path.read_text(encoding="utf-8"))
    for persona, entries in data.items():
        seen_ids: set[str] = set()
        for entry, memory in zip(entries, trace["personas"][persona]["memories"]):
            assert entry["record"]["text"] == memory["text"]
            assert entry["record"]["embed_model"] == "text-embedding-3-small"
            assert len(entry["vector"]) == 1536
            # Qdrant point ids must be UUIDs; the canned a1..a7 ids are not.
            record_id = entry["record"]["id"]
            assert len(record_id) == 36 and record_id not in seen_ids
            seen_ids.add(record_id)
        superseded = {
            entry["record"]["superseded_by"]
            for entry in entries
            if entry["record"].get("superseded_by")
        }
        assert superseded <= seen_ids


def test_empty_store_gets_seeded() -> None:
    # Each persona has its own engine + store in production; seed per engine.
    engine_a = _engine()
    engine_b = _engine()
    assert seed.seed_persona_if_empty(engine_a, "user-a", enabled=True) == 7
    assert seed.seed_persona_if_empty(engine_b, "user-b", enabled=True) == 3
    assert len(engine_a.store.list_records(include_superseded=True)) == 7
    assert len(engine_b.store.list_records(include_superseded=True)) == 3
    san_francisco = [
        record
        for record in engine_a.store.list_records(include_superseded=True)
        if record.text.startswith("Alice lives")
    ]
    assert len(san_francisco) == 1
    assert san_francisco[0].superseded_by is not None
    assert engine_a.store.get(san_francisco[0].superseded_by) is not None


def test_non_empty_store_is_not_reseeded() -> None:
    engine = _engine()
    assert seed.seed_persona_if_empty(engine, "user-a", enabled=True) == 7
    assert seed.seed_persona_if_empty(engine, "user-a", enabled=True) == 0
    assert len(engine.store.list_records(include_superseded=True)) == 7
    first_id = engine.store.list_records(include_superseded=True)[0].id
    engine.store.delete(first_id)
    assert seed.seed_persona_if_empty(engine, "user-a", enabled=True) == 0
    assert engine.store.get(first_id) is None
    assert len(engine.store.list_records(include_superseded=True)) == 6


def test_seeding_disabled_when_flag_off() -> None:
    engine = _engine()
    assert seed.seed_persona_if_empty(engine, "user-a", enabled=False) == 0
    assert engine.store.list_records() == []


def test_unknown_persona_gets_nothing() -> None:
    engine = _engine()
    assert seed.seed_persona_if_empty(engine, "user-c", enabled=True) == 0


def _export(client: TestClient, persona: str) -> list[dict]:
    return client.get("/memory/export", params={"persona": persona}).json()["json"]["records"]


def test_seed_via_api_when_enabled(monkeypatch, tmp_path) -> None:
    monkeypatch.setenv("MEMORY_SEED_DEMO", "1")
    monkeypatch.setenv("MEMORY_PERSIST_PATH", str(tmp_path / "memory.json"))
    monkeypatch.delenv("QDRANT_URL", raising=False)
    client = TestClient(api.create_app())

    records_a = _export(client, "user-a")
    assert len(records_a) == 7
    assert records_a[0]["record"]["text"].startswith("User's name is Alice")
    records_b = _export(client, "user-b")
    assert len(records_b) == 3
    assert records_b[0]["record"]["text"].startswith("User goes by Bob")
    assert _export(client, "user-c") == []
    # Second load: no duplicates, no re-seed.
    assert len(_export(client, "user-a")) == 7


def test_no_seed_by_default(monkeypatch, tmp_path) -> None:
    monkeypatch.delenv("MEMORY_SEED_DEMO", raising=False)
    monkeypatch.setenv("MEMORY_PERSIST_PATH", str(tmp_path / "memory.json"))
    monkeypatch.delenv("QDRANT_URL", raising=False)
    client = TestClient(api.create_app())
    assert _export(client, "user-a") == []
    assert _export(client, "user-b") == []


def test_emptied_snapshot_is_not_reseeded(monkeypatch, tmp_path) -> None:
    monkeypatch.setenv("MEMORY_SEED_DEMO", "1")
    monkeypatch.setenv("MEMORY_PERSIST_PATH", str(tmp_path / "memory.json"))
    monkeypatch.delenv("QDRANT_URL", raising=False)
    client = TestClient(api.create_app())
    assert len(_export(client, "user-a")) == 7

    # Simulate the user forgetting every seed memory: the snapshot file
    # remains, but holds zero records. A fresh server must not resurrect them.
    digest = hashlib.sha256("user-a".encode("utf-8")).hexdigest()
    snapshot = tmp_path / f"memory.json.persona-{digest}.json"
    assert snapshot.exists()
    snapshot.write_text(json.dumps({"version": 1, "records": []}), encoding="utf-8")

    client = TestClient(api.create_app())
    assert _export(client, "user-a") == []
