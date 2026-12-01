"""Demo seed data: precomputed memories shipped with the repo.

The demo personas (user-a is Alice, user-b is Bob) start with the archived
memories from web/canned-trace.json. Their embeddings were precomputed once
at build time (text-embedding-3-small, 1536 dims) and shipped in
seed_data.json, so seeding needs no API key and no network call.

Seeding is gated by the MEMORY_SEED_DEMO environment variable (default off):
the test-suite asserts exact per-persona record counts, so seeding must stay
off unless a deployment opts in (deploy/deploy.sh sets it on Azure). When
enabled, a persona's store is seeded exactly once, when its engine is first
created while the store is empty. A store that already holds records is
never re-seeded, and a store whose snapshot file exists but is empty is not
re-seeded either, so memories the user deliberately forgot stay forgotten.
"""

from __future__ import annotations

import json
import os
from functools import lru_cache
from pathlib import Path
from typing import Any

from memory_agent.engine import MemoryEngine
from memory_agent.models import MemoryRecord

SEED_PATH = Path(__file__).with_name("seed_data.json")


def seed_enabled() -> bool:
    return os.getenv("MEMORY_SEED_DEMO", "0").strip().lower() in ("1", "true", "yes")


@lru_cache(maxsize=1)
def load_seed_data() -> dict[str, list[dict[str, Any]]]:
    try:
        with open(SEED_PATH, encoding="utf-8") as file:
            data = json.load(file)
    except (OSError, json.JSONDecodeError):
        return {}
    personas = data.get("personas") if isinstance(data, dict) else None
    if not isinstance(personas, dict):
        return {}
    return {persona: entries for persona, entries in personas.items() if isinstance(entries, list)}


def _snapshot_exists(store: Any) -> bool:
    path = getattr(store, "persist_path", None)
    return bool(path) and os.path.exists(path) and os.path.getsize(path) > 0


def seed_persona_if_empty(engine: MemoryEngine, persona: str, *, enabled: bool) -> int:
    """Seed one persona's store from the shipped seed file if it is empty.

    Returns the number of records seeded (0 when disabled, unknown persona,
    non-empty store, or a snapshot file already exists).
    """
    if not enabled:
        return 0
    entries = load_seed_data().get(persona)
    if not entries:
        return 0
    if engine.store.list_records(include_superseded=True):
        return 0
    if _snapshot_exists(engine.store):
        return 0
    seeded = 0
    for entry in entries:
        record = MemoryRecord.model_validate(entry["record"])
        vector = [float(value) for value in entry["vector"]]
        engine.store.upsert(record, vector)
        seeded += 1
    return seeded
