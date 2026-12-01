from __future__ import annotations

import os
import threading
from dataclasses import asdict
from hashlib import sha256
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, Query
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field, ValidationError

# Load runtime settings from a local .env when running the server (e.g. `uv run uvicorn`)
# so the key doesn't have to be re-exported into every shell. Real environment
# variables always win (override=False); a no-op if python-dotenv or .env is absent.
try:
    from dotenv import load_dotenv

    load_dotenv()
except ImportError:  # pragma: no cover - dotenv is an optional convenience
    pass

from memory_agent.agent import MemoryAgent
from memory_agent.dream import DreamLoop, DreamProposal
from memory_agent.engine import MemoryEngine
from memory_agent.mcp_server import create_mcp_server
from memory_agent.openai_client import (
    DEFAULT_CHAT_MODEL,
    DEFAULT_EMBED_MODEL,
    ChatTurn,
    OpenAIClient,
)
from memory_agent.seed import seed_enabled, seed_persona_if_empty
from memory_agent.store import MemoryStore


class LazyOpenAIClient:
    def __init__(self) -> None:
        self._client: OpenAIClient | None = None
        self.chat_model = os.getenv("OPENAI_CHAT_MODEL", DEFAULT_CHAT_MODEL)
        self.embed_model = os.getenv("OPENAI_EMBED_MODEL", DEFAULT_EMBED_MODEL)

    def chat(
        self,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]] | None = None,
        model: str | None = None,
    ) -> str | ChatTurn:
        return self._get_client().chat(messages, tools=tools, model=model)

    def embed(self, text: str) -> list[float]:
        return self._get_client().embed(text)

    def usage_summary(self) -> dict[str, Any]:
        if self._client is None:
            return _zero_usage_summary()
        return self._client.usage_summary()

    def _get_client(self) -> OpenAIClient:
        if self._client is None:
            self._client = OpenAIClient()
            self.chat_model = self._client.chat_model
            self.embed_model = self._client.embed_model
        return self._client


def _zero_usage_summary() -> dict[str, Any]:
    return {
        "total_calls": 0,
        "prompt_tokens": 0,
        "completion_tokens": 0,
        "total_tokens": 0,
        "by_model": {},
    }


def _zero_usage_delta() -> dict[str, int]:
    return {
        "calls": 0,
        "prompt_tokens": 0,
        "completion_tokens": 0,
        "total_tokens": 0,
    }


def _usage_summary(client: Any) -> dict[str, Any]:
    if not hasattr(client, "usage_summary"):
        return _zero_usage_summary()
    return client.usage_summary()


def _usage_delta(before: dict[str, Any], after: dict[str, Any]) -> dict[str, int]:
    return {
        "calls": int(after["total_calls"]) - int(before["total_calls"]),
        "prompt_tokens": int(after["prompt_tokens"]) - int(before["prompt_tokens"]),
        "completion_tokens": int(after["completion_tokens"]) - int(before["completion_tokens"]),
        "total_tokens": int(after["total_tokens"]) - int(before["total_tokens"]),
    }


DEFAULT_PERSONA = "default"


class PersonaRequest(BaseModel):
    persona: str = DEFAULT_PERSONA


class ChatRequest(PersonaRequest):
    message: str
    session_id: str | None = None
    token_budget: int = 1024


class ChatResponse(BaseModel):
    answer: str
    tool_calls_made: list[str]
    memories: list[dict[str, Any]]
    usage: dict[str, int] = Field(default_factory=_zero_usage_delta)


class DreamProposalPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    kind: str
    target_ids: list[str]
    rationale: str
    merged_text: str | None = None
    subject: str | None = None
    type: str | None = None
    new_salience: float | None = None

    def to_proposal(self) -> DreamProposal:
        return DreamProposal(**self.model_dump())


class DreamApplyRequest(PersonaRequest):
    proposals: list[DreamProposalPayload]
    approved_ids: list[str]


def create_app(engine: MemoryEngine | None = None) -> FastAPI:
    app = FastAPI(title="openai-memory-agent")
    persist_path = (
        engine.store.persist_path
        if engine is not None
        else (os.getenv("MEMORY_PERSIST_PATH") or None)
    )
    qdrant_url = os.getenv("QDRANT_URL") if engine is None else None
    qdrant_api_key = os.getenv("QDRANT_API_KEY") if qdrant_url else None
    threshold = (
        float(os.getenv("SUPERSEDE_THRESHOLD", "0.9"))
        if engine is None
        else engine.supersede_threshold
    )

    # One shared client for every persona engine: usage counters live on the
    # client, so per-persona clients made /usage (which reads the default
    # engine's client) report zero forever. The client is stateless apart
    # from those counters, so sharing is safe.
    shared_client = engine.client if engine is not None else LazyOpenAIClient()

    def build_engine(persona: str) -> MemoryEngine:
        path = persist_path
        collection = "memory_agent"
        if persona != DEFAULT_PERSONA:
            if path is None and engine is None:
                path = "memory.json"
            digest = sha256(persona.encode("utf-8", errors="surrogatepass")).hexdigest()
            collection = f"{collection}_{digest}"
            if path is not None:
                snapshot = Path(path)
                path = str(snapshot.with_name(f"{snapshot.name}.persona-{digest}.json"))
        engine = MemoryEngine(
            client=shared_client,
            store=MemoryStore(
                persist_path=path,
                collection_name=collection,
                url=qdrant_url,
                api_key=qdrant_api_key,
            ),
            supersede_threshold=threshold,
        )
        # First creation of an empty demo-persona store loads the archived
        # seed memories (Alice / Bob). Never re-seeds a store that already
        # holds records, so forgotten memories stay forgotten.
        seed_persona_if_empty(engine, persona, enabled=seed_enabled())
        return engine

    resolved_engine = engine if engine is not None else build_engine(DEFAULT_PERSONA)
    engines = {DEFAULT_PERSONA: resolved_engine}
    engines_lock = threading.Lock()

    def persona_engine(persona: str) -> MemoryEngine:
        with engines_lock:
            if persona not in engines:
                engines[persona] = build_engine(persona)
            return engines[persona]

    app.state.engine = resolved_engine
    app.state.mcp = create_mcp_server(resolved_engine)

    @app.get("/health")
    def health() -> dict[str, Any]:
        return {"status": "ok", **resolved_engine.stats()}

    @app.get("/usage")
    def usage() -> dict[str, Any]:
        return _usage_summary(resolved_engine.client)

    @app.post("/chat", response_model=ChatResponse)
    def chat(request: ChatRequest) -> ChatResponse:
        scoped_engine = persona_engine(request.persona)
        before = _usage_summary(scoped_engine.client)
        result = MemoryAgent(scoped_engine).run(
            request.message,
            session_id=request.session_id,
            token_budget=request.token_budget,
        )
        after = _usage_summary(scoped_engine.client)
        return ChatResponse(
            answer=result.answer,
            tool_calls_made=result.tool_calls_made,
            memories=result.memories,
            usage=_usage_delta(before, after),
        )

    @app.get("/memory/export")
    def export_memory(persona: str = Query(DEFAULT_PERSONA)) -> dict[str, Any]:
        scoped_engine = persona_engine(persona)
        return {
            "markdown": scoped_engine.export_markdown(),
            "json": scoped_engine.export_json(),
        }

    @app.post("/memory/import")
    def import_memory(data: dict[str, Any]) -> dict[str, Any]:
        try:
            imported = resolved_engine.import_json(data)
        except (KeyError, TypeError, ValueError, ValidationError) as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return {"imported": imported, "stats": resolved_engine.stats()}

    @app.post("/memory/reembed")
    def reembed_memory() -> dict[str, int]:
        try:
            reembedded = resolved_engine.reembed()
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return {"reembedded": reembedded}

    @app.post("/dream")
    def dream(request: PersonaRequest | None = None) -> dict[str, Any]:
        persona = request.persona if request is not None else DEFAULT_PERSONA
        proposals = DreamLoop(persona_engine(persona)).dream()
        return {"proposals": [asdict(proposal) for proposal in proposals]}

    @app.post("/dream/apply")
    def dream_apply(request: DreamApplyRequest) -> dict[str, Any]:
        proposals = [proposal.to_proposal() for proposal in request.proposals]
        report = DreamLoop(persona_engine(request.persona)).apply(proposals, request.approved_ids)
        return asdict(report)

    # Serve the demo UI (repo-root web/) at /demo and /web.
    # index.html uses relative asset paths, so both prefixes resolve.
    web_dir = Path(__file__).resolve().parents[2] / "web"
    if web_dir.is_dir():
        app.mount("/web", StaticFiles(directory=web_dir, html=True), name="web")
        app.mount("/demo", StaticFiles(directory=web_dir, html=True), name="demo")

    return app


app = create_app()
