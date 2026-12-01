# Demo Script — Memory Agent / Archive

A step-by-step scripted walkthrough of the openai-memory-agent demo UI.
Run this in order for a coherent live demonstration.

---

## Prerequisites

**With a live backend:**
```
# In the repo root (deps come from pyproject.toml; no requirements.txt)
# MEMORY_SEED_DEMO=1 loads the archived demo memories on first visit
# (Alice's 7 for User A, Bob's 3 for User B); without it the store starts empty.
MEMORY_SEED_DEMO=1 uv run uvicorn memory_agent.api:app --port 8000   # backend on :8000
# open http://localhost:8000/demo (or /web/index.html)
```

**Without a backend (canned mode):**
Open `web/index.html` directly (file:// or any static server).
The UI detects the backend is offline and loads `canned-trace.json` automatically.
All steps below work in canned mode; tool calls and memory updates are pre-recorded.

---

## Seeded conversation — 用户 A (Alice)

### Step 1 — Tell the agent your name and role

**Persona selector:** confirm "用户 A" is selected (default).

**Type in the chat input:**
> My name is Alice. I work as a software engineer at an early-stage AI startup in Seattle.

**What you should see:**
- Your message appears on the right in a green-tinted card.
- After ~1 s, the agent replies and a **`remember`** stamp appears below the reply.
- The **Memory Store** tab gains a new row: `identity` type, salience ~0.95, heat dot orange-red.

---

### Step 2 — Add a lifestyle preference

**Type:**
> I love hiking and trail running on weekends — it really clears my head.

**What you should see:**
- Another `remember` stamp on the agent reply.
- A second row appears in the Memory Store with type `preference`, subject `lifestyle`.
- The row flashes green briefly (new-row animation) then settles.

---

### Step 3 — Add a work preference across two turns

**Type:**
> My go-to language for ML work is Python. For frontend I use TypeScript.

Then:
> I also use VS Code with Vim keybindings day-to-day.

**What you should see:**
- Two more memory rows: `preference / work` entries.
- Heat dots: the Python/TS entry is warmer than the VS Code entry (more recently accessed).

---

### Step 4 — Trigger a recall

**Type:**
> What do you know about me so far?

**What you should see:**
- The agent reply carries a **`recall`** stamp (not `remember`).
- The agent summarises: name, role, hiking, Python/TS preferences.
- Access counts on matching rows increment on the next store refresh.

---

### Step 5 — Demonstrate superseding

**Type:**
> Actually I moved from San Francisco to Seattle last month for this job.

Then:
> Where do I live again?

**What you should see:**
- An old "lives in San Francisco" row appears **struck through** with a muted `superseded` badge.
- A new "moved from SF to Seattle" row appears active, warm heat.
- The `recall` turn finds the new entry.

---

## Dreaming Audit

### Step 6 — Run a dream cycle

Click **"Dreaming Audit"** tab, then click **Run Dream Cycle**.

**What you should see:**
- Status text shows "Running…" then "2 proposals".
- Two proposal cards appear:

  | Kind | Targets | Action |
  |------|---------|--------|
  | MERGE | lifestyle preference + coding preference | Consolidates two preference entries |
  | RETIRE | VS Code entry | Low salience, rarely accessed |

- Each card shows: the kind badge, the rationale text, the **full text of each target memory** (looked up from the store), and for the merge — the proposed merged text.

---

### Step 7 — Approve and reject

- Click **Approve** on the MERGE proposal → card gains green left border + "✓ APPROVED" label.
- Click **Reject** on the RETIRE proposal → card dims, red left border + "✕ REJECTED" label (still visible — not dropped).
- Click **Apply Approved**.

**What you should see:**
- Both cards grey out ("applied" state).
- Memory Store refreshes: the two individual preference rows merge into one; the VS Code row remains (rejected proposal was not applied).
- Status: "Applied".

---

## Persona isolation — 用户 B (Bob)

### Step 8 — Switch personas

Click the **Persona** dropdown → select **用户 B**.

**What you should see:**
- Chat log clears entirely.
- Memory Store shows 0 memories (or Bob's pre-seeded memories in canned mode).
- Dreaming Audit resets to "No proposals yet".
- Alice's memories are **not visible at all**.

---

### Step 9 — Build Bob's context

**Type:**
> Call me Bob. I'm a Product Manager at a fintech company.

Then:
> I'm leading the Q2 launch of our new payment dashboard.

**What you should see:**
- Two memory rows appear in Bob's store: `identity` and `current_project`.
- Switching back to 用户 A restores Alice's full store; Bob's data never appears there.

---

## Heatmap legend walkthrough

Point to the **green legend bar** at the top of the Memory Store:

| Dot color | Meaning |
|-----------|---------|
| Orange-red `#c05c18` | Hot — accessed frequently and/or very recently (last few days) |
| Brass/amber `#9e6b1f` | Warm — moderate recency or frequency |
| Sage green `#5a7a5c` | Cool — accessed occasionally, 1–3 weeks ago |
| Grey-brown `#8e8070` | Cold — rarely accessed and/or stale (>3 weeks) |

Heat = 60% access_count (normalised) + 40% recency (decays over 30 days).

---

## Language toggle

Click the **中文 / EN** button in the header.

**What you should see:**
- All UI labels switch: tab names, legend labels, button text, status indicator, tour text, empty-state messages.
- Persona dropdown options remain bilingual (they are fixed values: 用户 A / 用户 B).
- Preference is saved in `localStorage`; reloading preserves the chosen language.

---

## Guided tour

Click **Tour** (or **导览** in Chinese mode).

Walk through 6 highlighted steps:
1. Chat panel — how to interact
2. Tool-call stamps — which memory tools fired
3. Memory store heatmap — reading access heat
4. Dream Cycle button — triggering consolidation
5. Proposal audit — approve / reject flow
6. Persona switcher — isolated memory stores

Each step highlights the relevant UI element with a dashed brass border.
Navigate with **Next →** / **← Prev**; close with **✕ Close**.

---

## Canned mode (no backend)

If the backend is unreachable:
- An amber **◈ Backend offline — showing archived demo data** banner appears at the bottom.
- The Memory Store loads pre-recorded memories for the selected persona.
- Typing in the chat shows a canned notice (no backend to answer); the seeded conversation is pre-rendered from canned-trace.json.
- Dreaming Audit loads pre-recorded proposals; Approve/Apply goes through the visual flow but makes no backend call.
- Click **Retry** to reconnect; the banner disappears once `/health` responds.

---

## GitHub Pages deployment

Set the API URL before the page loads:

```html
<!-- In a wrapper HTML or via the deployment pipeline -->
<script>window.MEMORY_API_BASE = "https://your-agent.azurewebsites.net";</script>
<script src="config.js"></script>
```

Or edit `web/config.js` directly:
```js
window.MEMORY_API_BASE = "https://your-agent.azurewebsites.net";
```

All API calls (`/chat`, `/memory/export`, `/dream`, `/dream/apply`) prepend this base URL automatically.
