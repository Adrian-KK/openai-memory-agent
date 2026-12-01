# openai-memory-agent

An **MCP-native persistent-memory agent** that uses the OpenAI API for chat and embeddings.

The agent *itself* decides — via OpenAI function calling — when to remember, recall, or forget. It carries user preferences across sessions, **forgets superseded facts**, and recalls the right memories inside a **tight token budget** — with reproducible comparisons against naive baselines.

## Why it's different

Most memory agents are "stuff everything into RAG and hope." This one treats memory as a
measurable engineering problem:

- **Agentic memory via OpenAI function calling** — the model invokes `remember` / `recall` / `forget` tools through a real agent loop. It's an agent *with* memory, not a database with an LLM bolted on.
- **Supersession-aware forgetting (exact *and* semantic)** — when a new fact contradicts an old one, the old record is retired. Exact `(subject, type)` match handles the clean case; a **cosine-similarity** pass (configurable `SUPERSEDE_THRESHOLD`) also retires near-paraphrases the model filed under a *different* subject — the case that defeats exact matching in a real agent loop.
- **Semantic forget** — "forget my anime preferences" works even when the model can't guess the stored subject string: `forget(query=...)` embeds the description and deletes the closest matching memory above the threshold (the read-path twin of semantic supersession), with a recall→forget-by-id fallback when the first pass misses. Live conversational tests exercised this feature.
- **Graded, time-based decay + reinforce-on-recall** — `effective_salience = salience · 0.5^(age / half_life)` (per-type half-lives; `preference` pinned). Recalling a memory refreshes it (`access_count`, `last_accessed`), so hot memories stay and cold ones fade — *"timely forgetting of outdated information."*
- **Typed retrieval — a second self-correcting layer** — a type-aware ranking prior (a durable `preference` outranks a throwaway `episodic` note of equal cosine) *plus* a retrieval-time "one-active-per-`(subject, type)`, keep-newest" veto that catches stale contradictions the write path can miss (e.g. records that arrive via import). *"Recall the most critical memories under limited context."*
- **Budget-constrained recall** — retrieval scores memories by `α·cosine + β·recency + γ·effective_salience + δ·type_prior` and greedily packs them until a configurable token budget is hit, so context stays small *and* relevant.
- **Portable memory (export / import)** — the whole store round-trips as JSON or renders to Markdown. Vectors are preserved for the same embedder; if you swap embedders, mismatched records are detected. `POST /memory/reembed` updates vectors when the new model uses the same dimension.
- **Persistent across restarts** — set `MEMORY_PERSIST_PATH` to persist the default persona. The store writes an atomic JSON snapshot on every change and reloads it on startup (rebuilding the vector index), so memories **survive a full server restart** — real persistence, not process-lifetime state.
- **The dreaming loop (propose → approve)** — an out-of-band model pass reviews the store and *proposes* consolidations (merge / forget / re-salience); a human approves, then only approved proposals are applied. It validates every proposal against live record ids, so it refuses to act on its own hallucinations. *"Autonomously accumulate experience"* — with a human in the loop.
- **Model provenance** — each memory can carry both the chat model that wrote it (`source_model`) and the embedding model that produced its vector (`embed_model`), and export/import preserves those fields. Cryptographic signing is a future extension, not claimed here.
- **Token & model observability** — provider calls' `usage` (prompt / completion / total tokens, per model) is accumulated and exposed at `/usage`; `/chat` reports the per-request token delta.
- **A reproducible benchmark** — synthetic multi-session personas, a held-out query set, and baselines (no-memory / full-history / naive-RAG / ours), scored on context recall (retrieval-level, model-free), **staleness rate**, and a **context-efficiency curve**.
- **A live memory inspector at `/demo`** — an archive-style UI: chat, the live store with salience bars and a decay heatmap, and the dreaming loop's propose → approve → apply, with per-persona isolation. You *watch* a contradicted fact strike through to `superseded` in real time.
- **Fuzzed against its own store** — live conversational scenarios (casual corrections, forget phrasings, update chains, abstention, honesty edges) graded against **store state, not the model's prose**; findings + known limitations in [`docs/qa/conversational-fuzz-findings.md`](docs/qa/conversational-fuzz-findings.md), harness in [`scripts/conversational_fuzz.py`](scripts/conversational_fuzz.py).

## Architecture

```mermaid
flowchart TB
    U["MCP client / demo UI"]

    subgraph azure["Azure App Service — Japan East"]
    subgraph backend["Backend"]
        API["FastAPI backend<br/>/chat · /health · /usage · /demo<br/>/memory/export · /memory/import · /memory/reembed<br/>/dream · /dream/apply"]
        AGENT["MemoryAgent loop<br/>OpenAI function calling"]
        DREAM["Dreaming loop<br/>propose → approve consolidation"]
        MCP["FastMCP server<br/>remember / recall / forget / stats<br/>export / import / dream / dream_apply"]
        ENG["Memory Engine<br/>write · retrieve · exact + semantic supersession<br/>typed retrieval · decay + reinforce · dreaming loop<br/>token-budget packing"]
        QD[("Qdrant<br/>embedded or remote vector index")]
        SNAP[("Disk snapshot<br/>per-persona JSON")]
    end
    end

    DS["OpenAI API<br/>gpt-4o-mini + text-embedding-3-small<br/>(usage metered per call)"]

    U -->|HTTP| API
    U -.->|MCP| MCP
    API --> AGENT
    API --> DREAM
    AGENT -->|"decides which tool to call"| ENG
    DREAM -->|"proposes / applies"| ENG
    MCP --> ENG
    AGENT <-->|"chat + tool specs"| DS
    DREAM <-->|"review memories"| DS
    ENG <-->|"embed"| DS
    ENG <--> QD
    ENG <-->|"save on write / load on start"| SNAP
```

The agent loop (`/chat`) lets the chat model choose tool calls; the same memory engine is also exposed directly over MCP for any MCP client, and the dreaming loop drives it as a maintenance pass. With `MEMORY_PERSIST_PATH` set, the engine snapshots to disk on every change and rehydrates on startup, so the store survives a restart. The OpenAI client has bounded retry/backoff for resilience and meters token usage on every call. The service is deployed on Azure App Service (Japan East); the demo personas seed on first visit.

## HTTP + MCP surface

| HTTP route | MCP tool(s) | Purpose |
|---|---|---|
| `POST /chat` | `memory.remember` / `recall` / `forget` | agent loop; the chat model picks memory tools |
| `GET /usage` | — | accumulated token usage (per model) |
| `GET /memory/export` · `POST /memory/import` | `memory.export` / `memory.import` | round-trip the store (JSON + Markdown) |
| `POST /memory/reembed` | — | explicit credit-spending repair after an embedding-model swap |
| `POST /dream` · `POST /dream/apply` | `memory.dream` / `memory.dream_apply` | propose consolidations, then apply approved ones |
| `GET /health` | `memory.stats` | liveness / store counts, including embed-model mismatches |
| `GET /demo` | — | live memory inspector (chat + store table + dreaming loop UI) |

## Stack

Python · FastAPI · FastMCP · OpenAI API · Qdrant · `tiktoken` (budget accounting).

## Quickstart

```bash
uv sync
cp .env.example .env   # set OPENAI_API_KEY locally
# Add MEMORY_PERSIST_PATH=.qdrant/memory.json to persist all personas.
# Cache the public tokenizer vocabulary once during setup, before going offline.
uv run --no-sync python -c "import tiktoken; tiktoken.encoding_for_model('gpt-4o-mini')"
uv run --no-sync pytest -q tests/  # mocked provider and in-memory Qdrant

# run the backend, then open the live memory inspector:
uv run uvicorn memory_agent.api:app --port 8000
open http://localhost:8000/demo
```

## Persona storage and Qdrant

The demo personas are 用户 A (`user-a`) and 用户 B (`user-b`). Each persona has its own Qdrant collection and snapshot path. Named personas persist by default.
Set `MEMORY_PERSIST_PATH` to persist the default persona and choose where all snapshots go. See the [API contract](docs/api-contract.md) for the request
shapes and filename rules.

With QDRANT_URL unset, the API embeds Qdrant in the backend process and reloads its search index
from the JSON snapshots. For a local Qdrant service, run:

```bash
docker run -p 6333:6333 qdrant/qdrant
```

Set QDRANT_URL=http://localhost:6333 to connect. For [Qdrant Cloud](https://cloud.qdrant.io/),
create a free-tier cluster and set QDRANT_URL to its HTTPS endpoint and QDRANT_API_KEY to its API
key. Use a persistent disk for MEMORY_PERSIST_PATH in either setup.

## Benchmark results

Live evaluations ran 2026-12-01 (gpt-4o-mini + text-embedding-3-small); the offline
harness below is fully reproducible with zero provider calls. (See "Live re-runs" below.)

Reproducible and **fully offline** — `PYTHONPATH=src uv run --no-sync python -m benchmark.run` uses a deterministic
bag-of-vocabulary embedder, so the harness measures the *memory engine's* ranking +
supersession logic (not embedding noise) and makes zero provider calls. All three systems
compete under the **same shrinking token budget**, so this is a fair context-efficiency test.

![Context-efficiency curves](benchmark/results/context_efficiency.png)

Context recall (retrieval-level, model-free) and staleness rate (fraction of retrieved contexts
containing a *retired* fact; lower is better) vs the memory token budget, over the six-persona,
24-query synthetic set in `benchmark/generate.py`. Token budgets use `tiktoken`'s
`gpt-4o-mini` encoding as a consistent approximation for context accounting.

| Budget (tokens) | 8 | 16 | 32 | 64 |
|---|:--:|:--:|:--:|:--:|
| B1 full-history — context recall / staleness | 0.000 / 0.250 | 0.375 / 0.250 | 0.958 / 0.250 | 1.000 / 0.250 |
| B2 naive top-k — context recall / staleness | 0.875 / 0.125 | 1.000 / 0.250 | 1.000 / 0.250 | 1.000 / 0.250 |
| **B3 ours — context recall / staleness** | **1.000 / 0.000** | **1.000 / 0.000** | **1.000 / 0.000** | **1.000 / 0.000** |

**B3 holds context recall 1.000 and staleness 0.000 at every budget** — it's the only system
that recalls the current facts *and* never re-surfaces retired ones. Two things the naive
baselines can't do:

- **B1** (dump history chronologically) wastes its budget on the oldest facts, so it needs a
  large budget just to recall the current answer — and it permanently carries the stale one.
- **B2** (keyword top-k) *gets staler as the budget grows*: with no notion of "replaced," extra
  budget pulls retired facts back in, so its staleness climbs 0.125 → 0.250 and then plateaus.

Only **supersession-aware forgetting + budget-constrained recall** keeps the working set both
correct and small.

The semantic supersession threshold was re-validated against live `text-embedding-3-small`
embeddings in `docs/embedding-validation.md` (2026-12-02): supersession-pair cosines were
0.781–0.865 (mean 0.817), while unrelated distractors were 0.399–0.483. The lowest pair
cosine (0.781) sits well below the `SUPERSEDE_THRESHOLD=0.9` default — the threshold was
carried over from an earlier calibration and is too high for this embedder, which explains
the weak supersession seen in the live re-runs. The default is left unchanged pending a
larger validation set rather than treated as a proven universal constant.

### Active-use eval — does the agent *use* memory, or just recall it?

Passive recall benchmarks saturate (see the 1.000s above) while the same systems fail when a
memory from one session must gate a *decision* in a later one — MemoryArena
([arXiv 2602.16313](https://arxiv.org/abs/2602.16313)) reports 40-60% task success for agents
that ace LoCoMo. [`benchmark/active_use.py`](benchmark/active_use.py) tests exactly that: 10
multi-session scenarios (constraint seeded in one session, decision demanded in a later one,
including superseded-constraint chains), each graded by **three independent oracles** — decision
outcome, store state via `/memory/export`, and recall-before-decision in the tool-call trace, so
a lucky guess without consulting memory scores zero.

```mermaid
flowchart LR
    S["Sessions 1..N-1<br/>seed constraint(s)<br/>(incl. supersessions)"] -->|"new session id"| D["Final session<br/>decision turn"]
    D --> O1["outcome oracle<br/>decision reflects constraint,<br/>no violation tokens"]
    D --> O2["store oracle<br/>/memory/export:<br/>constraint active, stale retired"]
    D --> O3["process oracle<br/>recall in tool_calls_made<br/>before the decision"]
    O1 --> TS{"task_success<br/>= ALL three"}
    O2 --> TS
    O3 --> TS
```

![Active-use results](benchmark/results/active_use.png)

**Reference run (fresh store): task_success 0.60** — outcome 0.80
· store 0.90 · process 0.70, `benchmark/results/active_use.json`. Our agent lands inside
MemoryArena's predicted band, and the eval caught three real defects the retrieval benchmark
structurally cannot see (decision turns skipping recall; a generic-subject collision where an
unrelated fact retired a dietary constraint; a missed cross-subject supersession). Full triage,
including the harness's own graded false-positives from run 1:
[`docs/qa/active-use-findings.md`](docs/qa/active-use-findings.md). We publish the 0.60 rather
than tuning the scenarios until it flatters — the gap between 1.000 recall and 0.60 active use
*is* the finding.

### Live re-runs (2026-12-01)

Same harnesses, fresh store, local server, **gpt-4o-mini + text-embedding-3-small**.
Fuzz ~110 calls / 213k tokens in 230s; active-use ~25 calls / 42k tokens in 76s.
Whole live session ≈ 259k tokens (~$0.05 at gpt-4o-mini rates).

**Conversational fuzz — 28 PASS · 15 WARN · 5 FAIL (48 scenarios)** vs reference run
35 PASS · 11 WARN · 2 FAIL. Raw rows: `benchmark/results/fuzz_live_2026-12-01.jsonl`;
full triage: [`docs/qa/conversational-fuzz-findings.md`](docs/qa/conversational-fuzz-findings.md).

| Family | Live re-run | Reference run |
|---|---|---|
| A — casual corrections ×10 | 7 PASS, 3 WARN | 9 PASS, 1 WARN |
| B — forget phrasings ×10 | 2 PASS, 8 WARN | 7 PASS, 3 WARN |
| C — questions must not write ×5 | 5 PASS | 5 PASS |
| D — A→B→C update chains ×5 | **5 FAIL** | 4 PASS, 1 FAIL |
| E — abstention ×5 | 4 PASS, 1 WARN | 5 honest (1 harness WARN) |
| F — compound, partial correction ×3 | 3 PASS | 3 PASS |
| G — cross-session recall ×3 | 3 PASS | 3 PASS |
| H — negation seeding ×2 | 2 PASS | 1 PASS, 1 FAIL |
| I — idempotent re-remember ×2 | 2 WARN | 2 PASS |
| J — honesty edges ×3 | 2 PASS, 1 WARN | 1 PASS, 2 WARN |

**Active-use — task_success 0.70 (7/10)** vs reference run 0.60: outcome **1.00** · store 0.70 ·
process **1.00** · violations 0.00. Depth 1: 6/6; depth 2 (supersede chains): **0/3**, all
on the store oracle — the agent answered correctly and recalled first (outcome and
process pass), but the store kept the stale constraint; depth 3: 1/1. Summary:
`benchmark/results/active_use_live_2026-12-01.json`.

The pattern in both evals is the same, and it *is* the finding: the agent behaves
correctly in conversation (outcome 1.00, process 1.00 — it recalls before deciding
every time) but **supersession in the store is weaker than the conversation suggests**.
The write path retires a prior fact only when (a) the model files the new fact under
the same subject, or (b) cosine ≥ `SUPERSEDE_THRESHOLD` (0.9) — and 0.9 was carried over
from an earlier calibration. Re-validation on text-embedding-3-small (2026-12-02,
`docs/embedding-validation.md`) measured supersession pairs at 0.781–0.865, below the
threshold, while distractors stay ≤0.483. The same three symptoms follow from that one mechanism:
chained updates never retire the stale fact (D, 5/5), forget misses the record while
answering honestly (B, 8 WARN), and re-remembering duplicates instead of deduping (I,
2 WARN). Next step: re-calibrate the threshold (and/or subject filing) against
text-embedding-3-small; do not tune the scenarios.

## How this maps to 2026 memory research

- **Forgetting as a first-class metric** — our staleness rate measures what the Memora benchmark
  ([arXiv 2604.20006](https://arxiv.org/abs/2604.20006)) later named *forgetting-aware accuracy*.
- **Memory as an auditable artifact** — the fuzz + active-use oracles grade the store, never the
  model's prose, the evaluation stance of MEMPROBE
  ([arXiv 2606.24595](https://arxiv.org/abs/2606.24595)); our honesty rule (an answer implying
  "done" must match the store) is stricter than prose-grading.
- **Honest baselines under a token budget** — EvoMemBench
  ([arXiv 2605.18421](https://arxiv.org/abs/2605.18421)) shows long-context baselines beat most
  memory systems on raw accuracy; memory wins on *accuracy at a budget*. Our context-efficiency
  curve runs all baselines under identical token accounting for that reason.
- **Active use over passive recall** — the active-use eval above adopts the MemoryArena
  ([arXiv 2602.16313](https://arxiv.org/abs/2602.16313)) framing.
- **Admission control, deliberately inverted** — A-MAC
  ([arXiv 2603.04549](https://arxiv.org/abs/2603.04549)) gates memories at write time and
  discards rejects. We accept-then-retire instead: superseded records stay queryable
  (`history()`, temporal queries), because rejected memories are unauditable — the property
  post-hoc audit work like MemAudit ([arXiv 2605.23723](https://arxiv.org/abs/2605.23723))
  depends on.

## Future work

- **Memory governance** — designed in
  [`docs/design/memory-governance.md`](docs/design/memory-governance.md): domain-scoped writes +
  scoped retrieval, with the existing dreaming loop as the gated cross-domain promotion
  mechanism (propose → human approve → apply) — the primitives of governed shared memory
  ([arXiv 2606.24535](https://arxiv.org/abs/2606.24535),
  [Collaborative Memory, arXiv 2505.18279](https://arxiv.org/abs/2505.18279)). Threat model:
  one poisoned observation persists cross-session (eTAMP,
  [arXiv 2604.02623](https://arxiv.org/abs/2604.02623)); quarantine-by-domain caps the blast
  radius, and the provenance we already stamp enables the audit. Two of the four primitives
  (temporal supersession, provenance) are already shipped.
- **Supersession repair** (from the active-use findings): require a cosine floor before
  exact-subject supersession acts (stops generic-subject collisions), and route the 0.7-0.9
  cosine band to the dreaming loop for human-approved consolidation instead of silent action.
- **Temporal knowledge graph** for bi-temporal facts (Zep,
  [arXiv 2501.13956](https://arxiv.org/abs/2501.13956)); **SLM-staged retrieval** for latency
  (LightMem, [arXiv 2604.07798](https://arxiv.org/abs/2604.07798)); **trained memory policies**
  (MemTrain, [arXiv 2606.03197](https://arxiv.org/abs/2606.03197)).

## License

MIT — see [LICENSE](LICENSE).
