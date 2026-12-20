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
  --exclude 'server/.env*' \
  --exclude 'certs' \
  "$ROOT_DIR/" "${REMOTE_HOST}:${REMOTE_DIR}/"

echo "==> [3/4] Provisioning Python 3.12 venv and issuing Direct Tailscale TLS cert on ${REMOTE_HOST}..."
ssh "$REMOTE_HOST" bash -s -- "$REMOTE_DIR" "$HTTPS_PORT" <<'EOF'
set -euo pipefail
REMOTE_DIR="$1"
HTTPS_PORT="$2"
export PATH="$HOME/.local/bin:$PATH"
BASE="${REMOTE_DIR/#\~/$HOME}"

cd "${BASE}/server"
if [ ! -d .venv ]; then
  uv venv --python 3.12 .venv
fi
uv pip install --python .venv/bin/python -e .
.venv/bin/python download_model.py

# Issue trusted Tailscale Let's Encrypt cert for Direct TLS (bypasses tailscale serve proxy hop)
TS_DNS="$(tailscale status --json | python3 -c 'import sys,json; print(json.load(sys.stdin)["Self"]["DNSName"].rstrip("."))')"
mkdir -p "${BASE}/certs"
sudo tailscale cert \
  --cert-file "${BASE}/certs/${TS_DNS}.crt" \
  --key-file "${BASE}/certs/${TS_DNS}.key" \
  "$TS_DNS"
sudo chown "$USER:$USER" "${BASE}/certs/${TS_DNS}.crt" "${BASE}/certs/${TS_DNS}.key"

# Disable tailscale serve proxy on HTTPS_PORT so uvicorn terminates TLS directly
sudo tailscale serve --https="${HTTPS_PORT}" off 2>/dev/null || true
systemctl --user stop visionflow-bench 2>/dev/null || true
fuser -k "${HTTPS_PORT}/tcp" 2>/dev/null || true
fuser -k 8765/tcp 2>/dev/null || true
sleep 1

systemd-run --user --unit=visionflow-bench --collect \
  --working-directory="${BASE}/server" \
  "${BASE}/server/.venv/bin/uvicorn" app.main:app \
    --host 0.0.0.0 --port "${HTTPS_PORT}" \
    --ssl-certfile "${BASE}/certs/${TS_DNS}.crt" \
    --ssl-keyfile "${BASE}/certs/${TS_DNS}.key" \
    --ws-per-message-deflate false
sleep 3
curl -fsS "https://${TS_DNS}:${HTTPS_PORT}/api/health"
echo ""
EOF

echo "==> [4/4] Direct TLS live at https://hiep-macbook16.coho-mimosa.ts.net:${HTTPS_PORT}"
