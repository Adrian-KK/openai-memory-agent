# HTTP API contract

The FastAPI application serves JSON under the routes below. Use a relative API URL when the frontend and backend share an origin. A development frontend on a different origin can proxy these routes to FastAPI.

## Personas

- The demo uses `user-a` (用户 A) and `user-b` (用户 B). Omit `persona` to use `default`. A persona is a case-sensitive string. A JSON `null` persona fails validation.
- `POST /chat`, `POST /dream`, and `POST /dream/apply` read `persona` from the JSON body. `GET /memory/export` reads it from the query string.
- Chat tool calls and dream operations use only the selected persona's store. `session_id` is stored as record metadata. Memories can be recalled across sessions within a persona.
- The `default` persona uses the `memory_agent` collection and persists when `MEMORY_PERSIST_PATH` is set. For other personas, the server hashes the exact persona string with SHA-256. The snapshot filename appends `.persona-<hex-digest>.json` to the configured filename, or to `memory.json` when unset. The Qdrant collection is `memory_agent_<hex-digest>`. Existing default snapshots keep their filename.
- Health, usage, import, re-embed and the eight MCP tools continue to operate on the default persona. Named persona stores are loaded on first use.
- Persona selection is for a trusted demo. Callers that can reach the API can select any persona. Restrict access to the demo and API at the deployment boundary.

## Endpoints

Types in the response examples describe JSON values. A field marked optional can be omitted. Nullable response fields are present with JSON `null` when unset.

| Method and path | Request | 200 response |
| --- | --- | --- |
| `GET /health` | No body | `{"status":"ok","total":0,"active":0,"superseded":0,"embed_model_mismatch":0}` |
| `GET /demo` | No body | HTML for the existing memory inspector |
| `GET /usage` | No body | `{"total_calls":0,"prompt_tokens":0,"completion_tokens":0,"total_tokens":0,"by_model":{}}`. Each model name maps to a usage counter object below. Counters are process-local. |
| `POST /chat` | `{"message":"Remember I drink tea","session_id":"session-1","token_budget":1024,"persona":"user-a"}`. Only `message` (string) is required. `session_id` is a nullable string and defaults to `null`. `token_budget` is an integer and defaults to `1024`. | `{"answer":"…","tool_calls_made":["remember"],"memories":[],"usage":{"calls":0,"prompt_tokens":0,"completion_tokens":0,"total_tokens":0}}`. `answer` is a string, `tool_calls_made` contains tool names in call order, and `memories` contains the latest recall result as MemoryRecord objects. |
| `GET /memory/export?persona=user-a` | Optional query parameter `persona` | `{"markdown":"…","json":{"version":1,"records":[]}}`. Each record entry is `{"record": MemoryRecord, "vector": number[]}`. Includes superseded records. |
| `POST /memory/import` | Snapshot object from export's `json` field, e.g. `{"version":1,"records":[]}`. The records array defaults to empty. | `{"imported":0,"stats":{"total":0,"active":0,"superseded":0,"embed_model_mismatch":0}}` |
| `POST /memory/reembed` | No body | `{"reembedded":0}`. Re-embeds records with a different known embedding model. The replacement vectors must fit the current collection dimension. This operation can incur OpenAI charges. |
| `POST /dream` | Empty body, `{}`, or `{"persona":"user-a"}` | `{"proposals":[]}`. The array contains DreamProposal objects. This route leaves records untouched. |
| `POST /dream/apply` | `{"persona":"user-a","proposals":[],"approved_ids":[]}`. Both arrays are required. Send the proposals returned by `/dream` with the same persona and the approved proposal IDs. | `{"applied":[],"merged":0,"forgotten":0,"resalienced":0,"skipped":0}`. `applied` is an array of proposal ID strings. The other fields count proposals. |

A usage counter object has four integer fields, `calls`, `prompt_tokens`, `completion_tokens` and `total_tokens`. Chat returns the change in the selected persona client's counters during the turn.

FastAPI also serves `GET /openapi.json` (JSON OpenAPI schema), `GET /docs` and `GET /redoc` (HTML), and `GET /docs/oauth2-redirect` (HTML Swagger OAuth redirect). Request validation errors return HTTP 422 with `{"detail":[...]}`. Invalid import data or a re-embedding dimension mismatch returns HTTP 400 with `{"detail":"…"}`. Unexpected provider or storage errors surface as HTTP 500.

## MemoryRecord

| Field | JSON type | Meaning |
| --- | --- | --- |
| `id` | string | Record UUID |
| `text` | string | Stored fact or note |
| `type` | string | Memory category such as `fact` or `preference` |
| `subject` | string | Subject used for grouping and supersession |
| `salience` | number | Value from 0 to 1 |
| `ts` | string | Creation timestamp in ISO 8601 format |
| `last_accessed` | string | Most recent access timestamp in ISO 8601 format |
| `access_count` | integer | Recall/access count |
| `session_id` | string or null | Session metadata |
| `superseded_by` | string or null | ID of superseding record if retired |
| `source_model` | string or null | Writing chat model |
| `embed_model` | string or null | Embedding model |

## DreamProposal

| Field | JSON type | Meaning |
| --- | --- | --- |
| `id` | string | Proposal ID |
| `kind` | string | `merge`, `forget`, or `resalience` |
| `target_ids` | string[] | Target record IDs |
| `rationale` | string | Explanation for the proposed change |
| `merged_text` | string or null | Required for `merge` |
| `subject` | string or null | Optional subject for the merged record |
| `type` | string or null | Optional type for the merged record. The default is `fact`. |
| `new_salience` | number or null | Required for `resalience`, optional for `merge` |

The first four fields are required on apply. The last four default to `null`. Apply skips missing approvals, unsupported kinds, proposals lacking required operation data, and proposals with target IDs outside the selected store.

## Environment

| Variable | Default | Purpose |
| --- | --- | --- |
| `OPENAI_API_KEY` | unset | Required when an OpenAI call is made. Keep it in a local ignored `.env` or the deployment's secret configuration. |
| `OPENAI_BASE_URL` | `https://api.openai.com/v1` | OpenAI SDK endpoint |
| `OPENAI_CHAT_MODEL` | `gpt-4o-mini` | Chat and dreaming model |
| `OPENAI_EMBED_MODEL` | `text-embedding-3-small` | Embedding model. Its default vectors are 1536-dimensional. |
| `MEMORY_PERSIST_PATH` | unset | Configures the default persona's snapshot path and the filename base for named persona snapshots. Put it on persistent storage and use one backend process per snapshot and collection set. |
| `SUPERSEDE_THRESHOLD` | `0.9` | Cosine threshold for semantic supersession |
| `QDRANT_URL` | unset | Optional external Qdrant URL. When unset the vector index runs in process. |
| `QDRANT_API_KEY` | unset | Optional external Qdrant credential, used with `QDRANT_URL`. |

The first embedding in a fresh collection determines its dimension. The backend keeps JSON snapshots when using either embedded or remote Qdrant. For a legacy snapshot or remote collection that uses a different dimension, keep the existing snapshot and use a fresh snapshot path and Qdrant instance for new OpenAI memories. Cross-dimension migration requires rebuilding the vectors and index.
