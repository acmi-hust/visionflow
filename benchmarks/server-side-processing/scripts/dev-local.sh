#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PORT="${PORT:-8765}"

echo "==> [1/3] Building Vue 3 client..."
cd "$ROOT_DIR/client"
if [ ! -d node_modules ]; then
  npm install
fi
npm run build

echo "==> [2/3] Setting up Python 3.12 environment (uv)..."
cd "$ROOT_DIR/server"
if [ ! -d .venv ]; then
  uv venv --python 3.12 .venv
fi
uv pip install --python .venv/bin/python -e .
.venv/bin/python download_model.py

echo "==> [3/3] Starting server on http://127.0.0.1:${PORT} ..."
exec .venv/bin/uvicorn app.main:app --host 0.0.0.0 --port "$PORT" --ws-per-message-deflate false
