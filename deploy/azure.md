# Azure App Service deploy (F1 free tier) — openai-memory-agent

Target: Azure for Students subscription ($100 credit, expires 2027-12-01).
Plan: App Service F1 free (Linux, Python 3.12, Southeast Asia / Singapore),
$0. Qdrant runs in-memory by default (no `QDRANT_URL`); attach Qdrant Cloud
free tier later by setting `QDRANT_URL` + `QDRANT_API_KEY`.

## What runs

- FastAPI backend (`memory_agent.api:app`) + the `web/` demo UI at `/demo`.
- Startup: `bash deploy/startup.sh` (uvicorn on `$PORT`, `PYTHONPATH=src`).
- Build: Oryx installs `requirements.txt` on zip deploy
  (`SCM_DO_BUILD_DURING_DEPLOYMENT=true`).

## Deploy (after `az login`)

```bash
bash deploy/deploy.sh   # creates RG + F1 plan + webapp, zip-deploys, sets app settings
```

Names (edit at the top of `deploy.sh` if taken): resource group
`rg-memagent-sg`, plan `memagent-plan`, webapp `openai-memory-agent`
(`https://openai-memory-agent.azurewebsites.net`).

## App settings set by the script

- `OPENAI_CHAT_MODEL=gpt-4o-mini`, `OPENAI_EMBED_MODEL=text-embedding-3-small`
- `MEMORY_PERSIST_PATH=/home/memory.json` (snapshot survives restarts; /home persists)
- `MEMORY_SEED_DEMO=1` (first visit seeds the demo personas: Alice's 7 memories
  for User A, Bob's 3 for User B, from precomputed vectors shipped in
  `src/memory_agent/seed_data.json` — no API key needed; a store that already
  holds records is never re-seeded)
- `WEBSITES_PORT=8000`, `SCM_DO_BUILD_DURING_DEPLOYMENT=true`

## USER STEP — OpenAI API key (do NOT put it in the repo or scripts)

After deploy, the user enters the key in the Azure portal:
App Service → Configuration → Application settings → add
`OPENAI_API_KEY` = their key → Save → Restart. Live `/chat` returns 500
until the key is set; `/health` and `/demo` (canned mode) work without it.

## Qdrant Cloud (optional, later)

Create a free-tier cluster at https://cloud.qdrant.io (no card), then set
`QDRANT_URL` (HTTPS endpoint) + `QDRANT_API_KEY` in the same Application
settings and restart. Without them the server uses in-memory Qdrant, which is
fine for the demo (memory resets when the app restarts).

## GitHub Pages mirror (after the backend is live)

The backend serves the demo itself at `/demo`, so the Azure URL is the primary
demo. A Pages mirror is optional: create an orphan `gh-pages` branch with the
contents of `web/` at the root, and set `web/config.js` `API_BASE` to the
Azure URL (e.g. `https://openai-memory-agent.azurewebsites.net`) before
pushing — `config.js` defaults to same-origin, which is wrong on Pages.
Enable Pages in the repo settings (branch `gh-pages`, folder `/ (root)`).
Then the mirror is `https://adrian-kk.github.io/openai-memory-agent/`.
