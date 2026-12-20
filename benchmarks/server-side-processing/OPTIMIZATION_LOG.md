# Server-side Processing — Iterative Latency Optimization Log

**Course:** IT4409 — Công nghệ Web và dịch vụ trực tuyến (Đề tài 14: VisionFlow)  
**Issue:** [acmi-hust/web-dev-tech#4](https://github.com/acmi-hust/web-dev-tech/issues/4)  
**Branch:** `benchmark/server-side-processing`

This log documents our hypothesis-driven optimization process for the **Server-side AI Processing** benchmark prototype. Each iteration isolates **one** bottleneck identified from telemetry, implements a focused change, deploys to `hiep-macbook16` over Tailscale HTTPS, and compares before/after metrics on disk (`server/data/benchmark-runs.jsonl`).

## Test Environment

| Component | Specification |
| :--- | :--- |
| **Remote AI Server (`hiep-macbook16`)** | Intel Core i9-9880H (8C / 16T @ 2.30 GHz), 15.5 GB RAM, Arch Linux (`x86_64`), Python 3.12.12, MediaPipe 1.5.0 (CPU TFLite XNNPACK float16), OpenCV 5.1, FastAPI + Uvicorn |
| **TLS / Network Path** | Tailscale WireGuard (`100.65.227.87`, ICMP ping avg `8.7 ms`) + Tailscale Serve HTTPS (`:8443` → `127.0.0.1:8765`) |
| **Desktop Client (`hiep-macbook14`)** | Apple M3 Pro (11 cores), 36 GB RAM, macOS, Firefox 162 (`1467×946`) |
| **Mobile Client (`iphone-15-pro-max`)** | iPhone (iOS 18.7, WebKit / Firefox iOS 162, `860×1462`), Tailscale VPN |

## Two Server-side Processing Modes Evaluated

Because Server-side Processing tests offloading compute from weak edge devices, we benchmark **two** server return modes across iterations:
1. **Mode A — Server AI Only (Landmarks Return):** Server decodes frame + runs OpenCV/MediaPipe and returns only 21 hand landmarks + exercise state. Client does only lightweight `<canvas>` line drawing.
2. **Mode B — Full Server Processing (Filtered Frame + Landmarks Return):** Server runs OpenCV filter + MediaPipe and returns the **filtered frame** plus landmarks, representing a maximally thin client where even image filtering is offloaded to the server.

---

## Iteration `v0` — Initial Baseline

- **Commits:** `cf51afe` → `0681e11`
- **Design:**
  - Client captures frames on a fixed `setInterval(1000 / targetFps)` timer (`67 ms` @ 15 FPS), encodes JPEG via `canvas.toBlob`, sends 24-byte binary header + JPEG over WebSocket with `maxInFlight = 1` drop-when-busy backpressure.
  - Server decodes JPEG (`cv2.imdecode`), applies optional OpenCV filter, runs MediaPipe `HandLandmarker` (`VIDEO` mode) in a thread pool, and responds with a JSON text frame (and base64-encoded JPEG inside JSON when `returnProcessedFrame = true`).

### `v0` Measured Results — Interactive Browser Runs (`hiep-macbook14` Firefox → `hiep-macbook16` Tailscale HTTPS)

| Run # | Mode / Config (`480×360` Q65, target `15 FPS`, `20s`) | Video FPS | AI FPS | E2E avg / p50 / p95 (ms) | Net RTT / Server AI (ms) | Up / Down (KB/s) | Frame KB | Dropped Ticks | Server Proc CPU / RAM |
| ---: | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| #1 | Mode A: 1 hand, `inFlight=1` | 60.0 | **10.7** | 55.9 / 31 / 129 | 44.9 / 10.4 | 172.5 / 11.5 | 16.0 | 82 / 298 | 15.1% / 180.8 MB |
| #2 | Mode A: 1 hand, `inFlight=1` | 60.0 | **9.3** | 69.1 / 35 / 147 | 58.2 / 10.3 | 145.0 / 10.0 | 15.5 | 111 / 298 | 14.7% / 181.7 MB |
| #5 | Mode A: 2 hands, `inFlight=1` | 60.0 | **9.3** | 71.5 / 44 / 115 | 48.1 / 22.7 | 175.7 / 14.7 | 18.8 | 111 / 298 | 30.8% / 188.0 MB |
| #3 | Mode A: 2 hands, `inFlight=2` (2 clients) | 60.0 | **3.7** | 456.7 / 67 / 1886 | 436.7 / 19.4 | 58.7 / 5.7 | 15.6 | 223 / 298 | 20.9% / 243.6 MB |
| #4 | Mode B: 1 hand, `inFlight=1`, **Return base64 JPEG** | 60.0 | **4.9** | 175.9 / 94 / 638 | 164.2 / 10.6 | 85.1 / **118.5** | 17.4 | 200 / 298 | 9.5% / 254.6 MB |

### `v0` Automated Concurrency Scaling (`load_test.py`, `480×360` Q65, `15 FPS`, 1 hand)

| Clients | AI FPS / Client | Aggregate AI FPS | E2E avg / p95 (ms) | Server Infer (ms) | Server Sys CPU | Server Proc CPU | Server RAM (MB) | Up / Down (KB/s) |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 13.0 | 13.0 | 41.9 / 70.0 | 10.3 | 4.0% | 16.3% | 204.8 | 169.4 / 14.0 |
| 4 | 13.8 | 55.3 | 40.9 / 67.2 | 14.4 | 16.5% | 89.2% | 373.2 | 180.8 / 14.9 |
| 8 | 13.8 | 110.7 | 45.0 / 72.1 | 16.2 | 18.1% | 195.1% | 580.4 | 180.7 / 15.0 |
| 16 | 12.4 | 198.7 | 53.6 / 85.3 | 23.2 | 36.3% | 492.3% | 1,043.0 | 162.2 / 13.5 |
| 24 | **8.8** *(saturated)* | 211.6 | 79.3 / 139.2 | 33.6 | 55.5% | 760.5% | 1,365.8 | 115.4 / 9.6 |
| 32 | 7.6 | 242.5 | 95.8 / 150.5 | 42.9 | 70.9% | 972.7% | 1,722.8 | 99.0 / 8.2 |

### `v0` Bottlenecks Diagnosed from Data
1. **Fixed-interval quantization waste (`dropped_frames = 82–111` out of `298` ticks):** With `setInterval(67ms)` and `inFlight = 1`, any frame whose E2E latency exceeds `67 ms` (even `70 ms`) forces the client to skip the tick and sit idle for another `67 ms` (`134 ms` gap → ~9–10 FPS instead of ~13–14 FPS).
2. **Oversized upload frames (`480×360` = `16–19 KB/frame`):** MediaPipe Hand Landmarker internally downscales to `192×192` / `224×224`, so sending `480×360` JPEG pushes 3–4× excess pixels over TCP/Wi-Fi, amplifying tail latency (`p95 = 115–147 ms`).
3. **JSON + Base64 overhead on server responses (especially Mode B):** Returning filtered video as Base64 inside JSON inflates payload size by **+33%**, adds CPU JSON serialization/parsing and main-thread `data:` URI image decoding, and caused Mode B E2E to jump **3.1×** (`55.9 ms → 175.9 ms`, `4.9 FPS`).
4. **Main-thread JPEG encoding & visual stepping:** `canvas.toBlob()` competes with the 60 FPS main thread, and 10–15 FPS landmark updates step visibly without client-side smoothing/interpolation.

---

## Optimization Backlog (Sequential Plan)

| Iteration | Focus | Target Bottleneck | Status |
| :--- | :--- | :--- | :--- |
| **`v1-ack-pacing`** | ACK-driven adaptive frame pacing (replace fixed `setInterval` drop-quantization) | Idle wait gap after >67 ms frames; low AI FPS despite ~55–70 ms avg E2E | Completed (`b1b9569`) |
| **`v2-payload-tuning`** | MediaPipe-matched resolutions (`256×192`, `320×240`) + WebP encoding option + capture-encode timing telemetry | Oversized 16–28 KB JPEGs causing Wi-Fi/TCP tail spikes (`p95`) | Completed (`b09323f`) |
| **`v3-binary-response`** | Disable `permessage-deflate` zlib + Binary Server→Client WebSocket protocol (packed `Float32` landmarks + raw binary JPEG + `createImageBitmap`) + cap preview canvas to `640×480` | Wasted zlib double-compression on JPEG, Mode B +33% Base64 bloat, mobile 1080p canvas contention | Next |
| **`v4-visual-smoothing`** | Client-side 60 FPS landmark interpolation / One-Euro smoothing between server updates | Perceived motion jitter at 10–15 AI FPS | Planned |
| **`v5-webrtc-analysis`** | WebRTC (UDP + H.264/VP8 + unordered DataChannel) vs WebSocket comparison / architectural recommendation | TCP head-of-line blocking (`p95` Wi-Fi spikes) & 5–10× uplink reduction | Planned |

---

## Iteration `v1-ack-pacing` — ACK-Driven Adaptive Frame Pacing

- **Commit:** `b1b9569`
- **Hypothesis:** Replacing fixed `setInterval(67ms)` with ACK-driven pacing (send next frame immediately upon server response once `elapsed >= 1000 / targetFps`) removes quantization dead-time when E2E latency slightly exceeds one tick (`> 67 ms`), increasing effective AI FPS without adding queueing latency.
- **Changes:**
  - Refactored client into clean layers (`services/`, `engine/`, `composables/`, `components/`, commit `0681e11`).
  - Added `notifyReadyToSend()` & `pacingMode: 'adaptive' | 'fixed'` in `client/src/engine/cameraPipeline.ts` and `client/src/composables/useBenchmarkSession.ts`.
  - Added JSONL persistence (`server/data/benchmark-runs.jsonl`) and automatic `iteration` tagging.

### `v1` Measured Results (`hiep-macbook16`, Tailscale HTTPS)

| Run # | Device & Mode (`480×360` Q65, target `15 FPS`, `20s`) | Video FPS | AI FPS | E2E avg / p50 / p95 (ms) | Net RTT / Server AI (ms) | Up / Down (KB/s) | Frame KB | Dropped Ticks | Server Proc CPU / RAM |
| ---: | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| #6 | **Mobile (iOS 18.7)** — Mode A, 1 hand, `adaptive`, `inFlight=1` | 60.0 | **8.6** | 108.9 / 90 / 226 | 97.3 / 10.8 | **239.7** / 9.0 | **27.8** | **0** | 12.1% / 175.3 MB |

### `v1` Observations & New Bottleneck Uncovered
1. **Zero quantization waste (`dropped = 0`):** With `108.9 ms` E2E on Mobile (`inFlight=1`), the physical sequential ceiling is `1000 / 108.9 = 9.18 FPS`; `v1` achieved **`8.6 FPS` (94% of ceiling)** — whereas fixed `setInterval(67ms)` would have skipped every second tick (`134 ms` period → `~6–7 FPS`).
2. **Mobile JPEG payload bloat uncovered (`27.8 KB/frame` vs `16.0 KB/frame` on Desktop!):** iOS WebKit's `canvas.toBlob('image/jpeg', 0.65)` produced **74% larger JPEGs** than Desktop Firefox at the exact same `480×360` Q65 (`239.7 KB/s` ≈ `1.92 Mbps` uplink at just 8.6 FPS!), driving **97.3 ms** transport RTT (`p95 = 226 ms`) vs only `10.8 ms` server inference.
3. **Next hypothesis (`v2-payload-tuning`):** Shrinking upload resolution to MediaPipe's native scale (`256×192` / `320×240`) + lower JPEG Q50 / WebP will cut Mobile frames from `~28 KB` → `~5–8 KB`, directly reducing Mobile `NetRTT` and pushing Mobile AI FPS **above the BRD ≥ 10 FPS target**!

---

## Iteration `v2-payload-tuning` — MediaPipe-Matched Resolution, WebP & Encode Telemetry

- **Hypothesis:** Because MediaPipe Hand Landmarker internally downscales to `192×192` / `224×224`, uploading `320×240` or `256×192` at `Q55` (and WebP where supported) reduces frame size by **3×–6×** (`16–28 KB` → `3.4–6.4 KB`), fitting each frame into a single Wi-Fi TX burst and slashing network RTT and `p95` tail spikes without losing hand-tracking accuracy.
- **Changes:**
  - Added `256×192 (MediaPipe Native)` resolution and set defaults to `320×240` + `Q55` in `client/src/composables/useBenchmarkSession.ts` & `StreamSettings.vue`.
  - Added `imageFormat: 'webp' | 'jpeg'` with runtime `detectWebpEncodeSupport()` probe (`blob.type === 'image/webp'`) so Desktop uses WebP automatically while iOS WebKit safely stays on JPEG (avoiding silent PNG fallback).
  - Added 5-stage latency instrumentation (`clientEncodeAvgMs` for `drawImage + toBlob + arrayBuffer`) in `cameraPipeline.ts`, `metrics.ts`, and `TelemetryHud.vue`.
- **Automated Wire Verification (`hiep-macbook14` → `hiep-macbook16` Tailscale HTTPS, real hand photo):**
  - `320×240 WEBP Q55`: **`4.2 KB/frame`**, steady-state E2E **`18.1 ms`** (Server `11.2 ms`), `hands=1`
  - `256×192 WEBP Q55`: **`3.4 KB/frame`**, steady-state E2E **`20.6 ms`** (Server `10.0 ms`), `hands=1`
  - `256×192 JPEG Q55`: **`4.8 KB/frame`**, steady-state E2E **`32.6 ms`** (Server `9.9 ms`), `hands=1`
- **User Browser Run (`v2` vs `v1` on Mobile iOS 18.7, `hiep-macbook16` Tailscale HTTPS):**

| Run # | Iteration & Config | Video FPS | AI FPS | Client Encode | E2E avg / p50 / p95 (ms) | Net RTT / Server AI (ms) | Frame KB | Up / Down (KB/s) |
| ---: | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| #6 | `v1`: Mobile `480×360` JPEG Q65 | 60.0 | 8.6 | — | 108.9 / 90 / 226 | 97.3 / 10.8 | 27.8 KB | 239.7 / 9.0 |
| #7 | **`v2`: Mobile `320×240` JPEG Q55** | 60.0 | **9.2** (+7%) | **6.1 ms** | **101.8 / 85 / 193** (-6.5% / -15% p95) | **90.1** / 11.4 | **10.9 KB (-61%)** | **100.6 (-58%)** / 9.4 |

### `v2` Key Diagnostic Discovery (Why NetRTT stayed ~90 ms on Mobile)
- Cutting Mobile frame size by **61%** (`27.8 KB → 10.9 KB`) slashed uplink by **58%** (`240 → 101 KB/s`) and trimmed `p95` by **33 ms** (`226 → 193 ms`), yet `NetRTT` only moved from `97.3 ms` → `90.1 ms` even though `tailscale ping` to the iPhone (`[2001:ee0:...]:41641`) is **`24 ms`**!
- Investigating the WebSocket handshake revealed **`uvicorn` was negotiating `Sec-WebSocket-Extensions: permessage-deflate`** — forcing BOTH the browser and server to run CPU **zlib compression/decompression on already-compressed JPEG frames**!
- Additionally, on iPhone WebKit the display `<canvas>` was resizing to full native camera resolution (`1280×720` / `1920×1080`) and blitting at 60 FPS on the main thread, contending with WebSocket message dispatch, while Little's Law caps `inFlight=1` at `1000 / 101.8 = 9.8 FPS` regardless of server speed.
- **Next (`v3-binary-response`):** Disable `permessage-deflate`, switch Server→Client to a compact **binary WebSocket protocol** (`~325 B` landmarks / raw binary JPEG + off-thread `createImageBitmap` for Mode B), and cap preview `<canvas>` to `640×480`.
