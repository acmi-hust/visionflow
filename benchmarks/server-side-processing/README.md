# Week 1 Benchmark — Server-side Processing (Issue #4)

Self-contained prototype for **VisionFlow (Đề tài 14)** benchmarking **Server-side AI Processing** against the two client-side alternatives (BRD v1.2 §4.2, [Issue #4](https://github.com/acmi-hust/web-dev-tech/issues/4)).

## Architecture

```
Browser (Vue 3 + TS + Canvas)                 Python FastAPI Server (OpenCV + MediaPipe)
┌──────────────────────────────┐              ┌─────────────────────────────────────────┐
│ getUserMedia() -> <video>    │              │ /ws?consent=1 (Binary WebSocket)        │
│   ├─ Explicit Consent Gate   │  24B header  │   ├─ cv2.imdecode (JPEG -> BGR)         │
│   ├─ Skeleton Only Lock      │ + JPEG bytes │   ├─ OpenCV filter (None/Gray/CLAHE/Edge│
│   └─ In-flight Backpressure  ├─────────────►│   ├─ MediaPipe HandLandmarker (21 lms)  │
│                              │              │   ├─ Hand Open-Close Rep State Machine  │
│ <canvas> 4 Display Modes     │◄─────────────┤   └─ psutil CPU/RAM + Timings Telemetry │
│ + Live Telemetry HUD         │  Compact JSON│                                         │
└──────────────────────────────┘  (~1.8 KB)   └─────────────────────────────────────────┘
```

### Privacy & BRD §3.5 / §4.2 Compliance
- **Explicit Consent Gate:** Frame upload is **OFF by default**. Both client and server (`?consent=1`) enforce consent before accepting frames. Revoking consent immediately stops frame streaming and closes the WebSocket.
- **Skeleton Only Privacy Advisory:** Switching to `Skeleton Only` (BRD §3.1 / §4.2) hides the camera video locally and renders the 21 hand landmarks on a dark grid while displaying a non-blocking BRD §4.2 advisory banner noting that server-side inference still transmits frames to the server (recommending client-side processing for true privacy in production).
- **Zero Storage / Zero PII Logging:** Frames and landmark coordinates are processed strictly in memory and never written to disk or logs.

---

## Quick Start (Local)

Prerequisites: **Node.js >= 20**, **`uv`** (Python package manager — automatically manages Python 3.12).

```bash
cd benchmarks/server-side-processing
chmod +x scripts/dev-local.sh
./scripts/dev-local.sh
```

Open `http://localhost:8765` (localhost is a secure context for `getUserMedia()`).

### Development Mode (Hot Reload)
Terminal 1 (Server):
```bash
cd server
uv venv --python 3.12 .venv
uv pip install --python .venv/bin/python -e .
.venv/bin/python download_model.py
.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8765 --reload
```
Terminal 2 (Client):
```bash
cd client
npm install
npm run dev
```
Open `http://localhost:5173` (Vite proxies `/api` and `/ws` to `127.0.0.1:8765`).

---

## Docker / Caddy Deployment

```bash
cd benchmarks/server-side-processing
docker compose up --build -d
```
For a public domain with automatic HTTPS via Caddy:
```bash
DOMAIN=bench.yourdomain.com docker compose --profile caddy up --build -d
```

---

## Remote Deployment on `hiep-macbook16` (Tailscale HTTPS)

Browsers (especially iOS Safari on Mobile) require **HTTPS** for `getUserMedia()` on non-localhost origins. Using Tailscale Serve provides a trusted Let's Encrypt certificate over the tailnet:

```bash
cd benchmarks/server-side-processing
chmod +x scripts/deploy-remote.sh
./scripts/deploy-remote.sh
```

This builds the Vue 3 client, syncs the prototype to `hiep-macbook16:~/visionflow-w1-benchmark`, starts FastAPI on `127.0.0.1:8765`, and exposes it over HTTPS via:

```
https://hiep-macbook16.coho-mimosa.ts.net:8443
```

---

## Running Benchmarks

### 1. Interactive Desktop & Mobile Runs (UI)
1. Open the app URL on Desktop (Chrome) and Mobile (iPhone Safari over Tailscale HTTPS).
2. Click **Start Camera**, hold one hand clearly in frame, and enable the **Consent** checkbox.
3. Verify live 21-landmark skeleton tracking & Hand Open–Close rep counter.
4. Click **Run 20s Benchmark** to capture avg/p50/p95 E2E latency, Video FPS, AI FPS, Uplink/Downlink KB/s, Server CPU/RAM, and Client JS Heap.
5. Results are automatically saved in server memory (`GET /api/benchmark-runs`) and can be copied directly as Markdown for Issue #4.

### 2. Multi-Client Concurrency Stress Test
```bash
cd benchmarks/server-side-processing
server/.venv/bin/python scripts/load_test.py \
  --url "wss://hiep-macbook16.coho-mimosa.ts.net:8443/ws?consent=1" \
  --concurrency 1,2,4,8,12,16 \
  --duration 15 --fps 15 --width 480 --height 360 --quality 65
```
Pass `--image path/to/hand.jpg` to benchmark steady-state MediaPipe landmark tracking (instead of palm-search fallback).
