#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REMOTE_HOST="${REMOTE_HOST:-hiep-macbook16}"
REMOTE_DIR="${REMOTE_DIR:-~/visionflow-w1-benchmark}"
PORT="${PORT:-8765}"
HTTPS_PORT="${HTTPS_PORT:-8443}"

echo "==> [1/4] Building Vue 3 client locally..."
cd "$ROOT_DIR/client"
if [ ! -d node_modules ]; then
  npm install
fi
npm run build

echo "==> [2/4] Syncing prototype to ${REMOTE_HOST}:${REMOTE_DIR}..."
rsync -az --delete \
  --exclude '.venv' \
  --exclude '__pycache__' \
  --exclude 'node_modules' \
  --exclude 'server/models/*.task' \
  --exclude 'server/data' \
  "$ROOT_DIR/" "${REMOTE_HOST}:${REMOTE_DIR}/"

echo "==> [3/4] Provisioning Python 3.12 venv and starting server on ${REMOTE_HOST}..."
ssh "$REMOTE_HOST" bash -s -- "$REMOTE_DIR" "$PORT" <<'EOF'
set -euo pipefail
REMOTE_DIR="$1"
PORT="$2"
export PATH="$HOME/.local/bin:$PATH"

cd "${REMOTE_DIR/#\~/$HOME}/server"
if [ ! -d .venv ]; then
  uv venv --python 3.12 .venv
fi
uv pip install --python .venv/bin/python -e .
.venv/bin/python download_model.py

# Stop any prior instance cleanly via PID file
PID_FILE="${REMOTE_DIR/#\~/$HOME}/server.pid"
if [ -f "$PID_FILE" ]; then
  kill "$(cat "$PID_FILE")" 2>/dev/null || true
  rm -f "$PID_FILE"
  sleep 0.5
fi

nohup .venv/bin/uvicorn app.main:app --host 127.0.0.1 --port "$PORT" --ws-per-message-deflate false \
  > "${REMOTE_DIR/#\~/$HOME}/server.log" 2>&1 < /dev/null &
echo $! > "$PID_FILE"
sleep 4
curl -fsS "http://127.0.0.1:${PORT}/api/health"
echo ""
EOF

echo "==> [4/4] Enabling Tailscale Serve HTTPS (port ${HTTPS_PORT} -> 127.0.0.1:${PORT})..."
ssh "$REMOTE_HOST" "sudo tailscale serve --bg --https=${HTTPS_PORT} http://127.0.0.1:${PORT} && tailscale serve status"
