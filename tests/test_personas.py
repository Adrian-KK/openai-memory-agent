from __future__ import annotations

import json

from fastapi.testclient import TestClient
from qdrant_client import QdrantClient

from memory_agent import api, store
from memory_agent.openai_client import ChatTurn, ToolCall


class PersonaTestClient:
    chat_model = "gpt-4o-mini"
    embed_model = "text-embedding-3-small"

    def embed(self, text):
        return [1.0] + [0.0] * 1535

    def chat(self, messages, tools=None, model=None):
        if tools is None:
            target_id = messages[-1]["content"].splitlines()[-1].split()[0]
            return json.dumps(
                [{"kind": "forget", "target_ids": [target_id], "rationale": "test removal"}]
            )
        message = messages[-1]
        if message["role"] == "tool":
            return ChatTurn("done", [])
        content = message["content"]
        if content.startswith("remember "):
            return ChatTurn(
                None, [ToolCall("write", "remember", {"subject": "drink", "text": content[9:]})]
            )
        return ChatTurn(None, [ToolCall("read", "recall", {"query": content})])


def test_personas_round_trip_1536_vectors_and_isolate_chat_and_dream(monkeypatch, tmp_path):
    snapshot = tmp_path / "memory.json"
    monkeypatch.setenv("MEMORY_PERSIST_PATH", str(snapshot))
    monkeypatch.delenv("QDRANT_URL", raising=False)
    monkeypatch.setattr(api, "LazyOpenAIClient", PersonaTestClient)
    client = TestClient(api.create_app())

    for persona, drink in (("user-a", "tea"), ("user-b", "coffee"), ("default", "water")):
        response = client.post("/chat", json={"persona": persona, "message": f"remember {drink}"})
        assert response.status_code == 200
        assert response.json()["tool_calls_made"] == ["remember"]

    # Create a new app to exercise loading each JSON snapshot and rebuilding its vector index.
    client = TestClient(api.create_app())
    assert snapshot.exists()
    assert len(list(tmp_path.glob("memory.json.persona-*.json"))) == 2
    for persona, drink in (("user-a", "tea"), ("user-b", "coffee"), ("default", "water")):
        params = {} if persona == "default" else {"persona": persona}
        exported = client.get("/memory/export", params=params).json()["json"]["records"]
        assert len(exported) == 1
        record = exported[0]["record"]
        assert record["text"] == drink
        assert record["embed_model"] == "text-embedding-3-small"
        assert exported[0]["vector"] == [1.0] + [0.0] * 1535
        recalled = client.post("/chat", json={**params, "message": "recall drink"})
        assert recalled.status_code == 200
        assert [item["id"] for item in recalled.json()["memories"]] == [record["id"]]

    dream = client.post("/dream", json={"persona": "user-a"})
    assert dream.status_code == 200
    proposals = dream.json()["proposals"]
    assert len(proposals) == 1
    approval = {"proposals": proposals, "approved_ids": [proposals[0]["id"]]}
    wrong_persona = client.post("/dream/apply", json={**approval, "persona": "user-b"})
    assert wrong_persona.status_code == 200
    assert wrong_persona.json()["skipped"] == 1
    right_persona = client.post("/dream/apply", json={**approval, "persona": "user-a"})
    assert right_persona.status_code == 200
    assert right_persona.json()["forgotten"] == 1
    for persona, count in (("user-a", 0), ("user-b", 1), ("default", 1)):
        exported = client.get("/memory/export", params={"persona": persona}).json()
        assert len(exported["json"]["records"]) == count


def test_remote_qdrant_configuration_uses_distinct_collections(monkeypatch, tmp_path):
    qdrant = QdrantClient(location=":memory:")
    remote_options = []

    def fake_remote_client(**kwargs):
        remote_options.append(kwargs)
        return qdrant

    monkeypatch.setenv("MEMORY_PERSIST_PATH", str(tmp_path / "memory.json"))
    monkeypatch.setenv("QDRANT_URL", "http://qdrant.invalid:6333")
    monkeypatch.delenv("QDRANT_API_KEY", raising=False)
    monkeypatch.setattr(store, "QdrantClient", fake_remote_client)
    monkeypatch.setattr(api, "LazyOpenAIClient", PersonaTestClient)
    client = TestClient(api.create_app())

    for persona in ("default", "user-a", "user-b"):
        response = client.post("/chat", json={"persona": persona, "message": "remember tea"})
        assert response.status_code == 200

    assert remote_options == [{"url": "http://qdrant.invalid:6333", "api_key": None}] * 3
    collections = qdrant.get_collections().collections
    assert len(collections) == 3
    for collection in collections:
        assert qdrant.count(collection.name, exact=True).count == 1
