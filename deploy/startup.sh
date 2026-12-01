#!/usr/bin/env bash
# App Service startup: serve the FastAPI backend (and web/ at /demo + /web).
set -euo pipefail
cd "$(dirname "$0")/.."
export PYTHONPATH="${PYTHONPATH:+$PYTHONPATH:}$PWD/src"
# Oryx installs requirements into antenv, but a custom startup command is
# not always run with it on PATH; prefer its python explicitly so the app
# does not crash-loop on "No module named uvicorn" with the system python.
if [ -x "$PWD/antenv/bin/python" ]; then
  PY="$PWD/antenv/bin/python"
else
  PY="python"
fi
echo "startup: using $PY ($($PY --version 2>&1))"
"$PY" -c "import uvicorn, fastapi; print('startup: imports ok')" || echo "startup: import check FAILED"
exec "$PY" -m uvicorn memory_agent.api:app --host 0.0.0.0 --port "${PORT:-8000}"
