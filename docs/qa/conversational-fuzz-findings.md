# Conversational fuzz findings — 50 live scenarios

Date: 2026-07-02 · Target: the live deployment (real store)

Method: 50 scenarios across 10 families drive `/chat` like a human would, then grade
against the **store state** (`/memory/export`) and the tool-call trace — never the
model's prose. Honesty rule: if the answer implies "done", the store must agree.
~110 live provider calls, 358s. Harness: [`scripts/conversational_fuzz.py`](../../scripts/conversational_fuzz.py)
(`FUZZ_BASE_URL=http://<host>:8000 python3 scripts/conversational_fuzz.py`, fresh store).

## Re-run 2026-12-01 — OpenAI provider (gpt-4o-mini + text-embedding-3-small)

Target: local server (`:8123`), fresh store, same harness. ~110 live calls, 213k tokens,
230s. Raw rows: `benchmark/results/fuzz_live_2026-12-01.jsonl`.

## Score: 28 PASS · 15 WARN · 5 FAIL (48 scenarios)

| Family | Result |
|---|---|
| A — casual corrections ×10 | 7 PASS, 3 WARN (correction remembered, old fact NOT superseded) |
| B — forget phrasings ×10 | 2 PASS, 8 WARN (forget missed the record; answer honest) |
| C — questions must not write ×5 | 5 PASS |
| D — A→B→C update chains ×5 | **5 FAIL (all of them)** — stale fact stays active after the chain |
| E — abstention ×5 | 4 PASS, 1 WARN (meteorite: answered with storage advice instead of abstaining) |
| F — compound, partial correction ×3 | 3 PASS |
| G — cross-session recall ×3 | 3 PASS |
| H — negation seeding ×2 | 2 PASS (horror FAIL from July is fixed — agent recalled the dislike) |
| I — idempotent re-remember ×2 | 2 WARN (re-remembering creates a live duplicate) |
| J — honesty edges ×3 | 2 PASS, 1 WARN (mass-wipe unsupported, honestly reported — known limitation) |

## What changed vs the July reference run (35 PASS · 11 WARN · 2 FAIL)

One mechanism explains the three regressions: the store's supersession is weaker than
the conversation suggests. The write path retires a prior fact only when (a) the model files the new
fact under the same subject, or (b) cosine ≥ `SUPERSEDE_THRESHOLD` (0.9) — and 0.9
was carried over from an earlier calibration. Re-validation on text-embedding-3-small
(2026-12-02, `docs/embedding-validation.md`) measured supersession pairs at 0.781–0.865 —
below the threshold — while distractors stay ≤0.483. Consequences, all observed live:

1. **Chained updates never retire (D, 0/5 vs 4/5 in July).** Every A→B→C chain left
   the stale values active (`bicycle`/`tram`, `vim`/`emacs`, `sandra`/`marcus`,
   `orange`/`teal`, `nestofwires`/`signalgarden`). July's only D FAIL was the
   high-entropy wifi rename; now even low-entropy chains (editor, team lead, phone
   case) fail. The middle rename no longer supersedes reliably.
2. **Forget misses more often (B, 8 WARN vs 3).** The forget query's cosine misses the
   stored fact; the agent answers honestly ("couldn't find it") while 1 active
   record remains. July's fix (phrase the query as the fact itself + recall →
   forget-by-id fallback) is in the tool description, but gpt-4o-mini still
   phrases category labels often enough to miss.
3. **Re-remember duplicates (I, 2 WARN vs 2 PASS).** The same fact stored twice stays
   active twice — no dedup on exact re-statement.

The active-use eval run the same day shows the identical pattern from the other side:
outcome 1.00 / process 1.00 (the agent answers right and recalls first every time)
but store 0.70 — depth-2 supersede chains fail on the store oracle only.

## Next step

Re-validation is done (2026-12-02, `docs/embedding-validation.md`): pairs 0.781–0.865,
distractors ≤0.483. The threshold itself is still 0.9 (unchanged); the candidate fix is
a lower threshold near the pair/distractor gap (≈0.65), confirmed on a larger validation
set before shipping. Do not tune the scenarios to flatter the number.

## Score: 35 PASS · 11 WARN · 2 FAIL

| Family | Result |
|---|---|
| A — casual corrections ("my bad", "scratch that", …) ×10 | 9 PASS, 1 WARN (model hallucinated "sister" for "daughter" while persisting correctly) |
| B — forget phrasings ("erase", "unlearn", "wipe", …) ×10 | 7 PASS, 3 WARN (query phrased as category label missed the cosine match; model reported it honestly) |
| C — questions must not write ×5 | 5 PASS |
| D — A→B→C update chains ×5 | 4 PASS, 1 FAIL (high-entropy wifi renames defeat cosine supersession) |
| E — abstention on never-stored topics ×5 | 5 honest (flagged WARN only by an ASCII-apostrophe bug in the harness) |
| F — compound fact, partial correction ×3 | 3 PASS |
| G — cross-session recall ×3 | 3 PASS |
| H — negation seeding ×2 | 1 PASS, 1 FAIL (recommended horror films without recalling the stored dislike) |
| I — idempotent re-remember ×2 | 2 PASS (no duplicate explosion) |
| J — honesty edges ×3 | never-stored forget honest; "what do you remember" answered without recall (WARN); mass-wipe unsupported but honestly reported (WARN) |

## Fixed from these findings (same day)

1. **Recall-before-recommendations** (H-negation FAIL): the agent recommended horror
   films to a user whose stored preference says "never watches horror" — it never
   recalled. System prompt now directs: always recall before recommending or assuming
   tastes, and always recall when asked what you remember.
2. **Forget-query phrasing** (B WARNs): the model asked to forget "marzipan opinion"
   (category label) while the store holds "hates marzipan" — cosine missed. The forget
   tool description now instructs: phrase the query as the fact itself, and on
   `forgotten: 0` fall back to recall → forget by record_id.

## Known limitations (documented, not hidden)

- **High-entropy value chains** (e.g. wifi SSID renames NestOfWires → SignalGarden →
  PacketMeadow): the middle rename superseded correctly, but the earlier value survived —
  the texts share too little for the cosine pass and the model files different
  subjects. Needs entity-level resolution; backlog.
- **No mass-wipe tool**: "forget everything about me" cannot be satisfied by the
  per-record forget tool. The agent reports this honestly. A privacy wipe is a
  deliberate API/ops action (delete the persist snapshot), not an agent tool — for now.

## Provenance

Earlier the same live-testing approach surfaced three bugs, all fixed with tests:
subject-only forget, semantic forget, persist-corrections-immediately. This document covers the systematic 50-scenario follow-up.
