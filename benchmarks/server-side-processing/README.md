# Benchmark Tuần 1 — Xử lý AI phía Server (Server-side Processing)

Prototype độc lập cho đề tài **VisionFlow (Đề tài 14 — IT4409)** nhằm đo đạc hiệu năng phương án **Server-side Processing** (stream frame từ trình duyệt lên server để xử lý ảnh + chạy MediaPipe tập trung rồi trả kết quả AI về client) để so sánh với 2 phương án client-side theo [BRD v1.2 §4.2](../../docs/project-14/BRD.md#42-ai-pipeline) và [Issue #4](https://github.com/acmi-hust/web-dev-tech/issues/4).

> Giao diện ứng dụng (UI) giữ nguyên tiếng Anh cho đồng nhất với bộ công cụ kỹ thuật; toàn bộ tài liệu, nhật ký tối ưu và báo cáo viết bằng tiếng Việt.

## Kiến trúc hệ thống (Phiên bản `v6-webrtc-datachannel`)

Hỗ trợ chuyển đổi trực tiếp (A/B) giữa **2 giao thức truyền tải** trên cùng một giao diện và cùng một pipeline AI phía server:
1. **WebRTC (UDP SRTP video H.264/VP8 + Unordered DataChannel `VFR1`)** — tối ưu độ trễ thực tế và băng thông uplink, không bị TCP head-of-line blocking.
2. **WebSocket (Direct TLS TCP + Binary `VFR1`, tắt `permessage-deflate`, ACK-driven pacing + latest-frame-wins)** — đường cơ sở đối chứng.

```
Trình duyệt (Vue 3 + TS + Canvas)              Server Python FastAPI (OpenCV + MediaPipe + aiortc)
┌──────────────────────────────┐               ┌──────────────────────────────────────────────────┐
│ getUserMedia() -> <video>    │               │ POST /api/webrtc/offer (UDP) hoặc /ws (DirectTLS)│
│   ├─ WebRTC H.264/VP8 (UDP)  │  RTP / Binary │   ├─ Bộ đệm 1-slot Latest-Frame-Wins             │
│   └─ hoặc WebSocket JPEG/WebP├──────────────►│   ├─ Bộ lọc OpenCV (None/Gray/CLAHE/Canny)       │
│                              │               │   ├─ MediaPipe HandLandmarker (21 điểm)          │
│ <canvas> (giới hạn 640px)    │◄──────────────┤   ├─ Đếm nhịp Hand Open–Close (EMA)              │
│ + One-Euro Smoothing 60 FPS  │  DataChannel  │   ├─ Telemetry CPU/RAM (psutil)                  │
│ + ImageBitmap off-thread     │  VFR1 (~325B) │   └─ Lưu lịch sử JSONL (server/data/)            │
└──────────────────────────────┘               └──────────────────────────────────────────────────┘
```

### Cấu trúc thư mục
- `server/` — Backend Python 3.12 + FastAPI + `aiortc` + OpenCV + MediaPipe `HandLandmarker` (`VIDEO` mode riêng từng phiên), hỗ trợ đồng thời WebRTC (`app/webrtc_handler.py`) và WebSocket (`app/main.py`), lưu lịch sử benchmark vào `server/data/benchmark-runs.jsonl`.
- `client/` — Ứng dụng web Vue 3 + TypeScript + Tailwind CSS tách lớp rõ ràng:
  - `src/services/` (`api.ts`, `protocol.ts`, `wsClient.ts`, `webrtcClient.ts`) — Giao tiếp HTTP, WebSocket nhị phân và WebRTC UDP/DataChannel.
  - `src/engine/` (`cameraPipeline.ts`, `renderer.ts`, `smoothing.ts`, `metrics.ts`) — Vòng lặp camera/canvas, bộ lọc One-Euro 60 FPS và telemetry ngoài reactive proxy của Vue.
  - `src/composables/` (`useBenchmarkSession.ts`) — Cầu nối trạng thái cho tầng UI.
  - `src/components/` (`DisplayModeBar.vue`, `VideoStage.vue`, `StreamSettings.vue`, `TelemetryHud.vue`).
- `scripts/` — Script chạy local (`dev-local.sh`), deploy remote với Direct Tailscale TLS (`deploy-remote.sh`), và kịch bản stress-test đa kết nối (`load_test.py`).
- `OPTIMIZATION_LOG.md` — Nhật ký chi tiết từng vòng tối ưu độ trễ (`v0` → `v6`) kèm số liệu đo thực tế.

---

## Hướng dẫn chạy Local

Yêu cầu: **Node.js >= 20**, **`uv`** (tự động cài Python 3.12).

```bash
cd benchmarks/server-side-processing
chmod +x scripts/dev-local.sh
./scripts/dev-local.sh
```

Mở trình duyệt tại `http://localhost:8765` (`localhost` là ngữ cảnh bảo mật nên `getUserMedia()` hoạt động trực tiếp).

### Chạy chế độ Development (Hot Reload)
Terminal 1 (Server):
```bash
cd server
uv venv --python 3.12 .venv
uv pip install --python .venv/bin/python -e .
.venv/bin/python download_model.py
.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8765 --ws-per-message-deflate false --reload
```
Terminal 2 (Client):
```bash
cd client
npm install
npm run dev
```
Mở `http://localhost:5173` (Vite tự proxy `/api` và `/ws` sang cổng `8765`).

---

## Triển khai Docker / Caddy

```bash
cd benchmarks/server-side-processing
docker compose up --build -d
```
Triển khai với domain công khai + HTTPS tự động qua Caddy:
```bash
DOMAIN=bench.example.com docker compose --profile caddy up --build -d
```

---

## Triển khai lên server thử nghiệm `hiep-macbook16` (Tailscale HTTPS)

Trình duyệt di động (đặc biệt iOS Safari/WebKit) bắt buộc **HTTPS** mới cấp quyền `getUserMedia()` cho máy chủ từ xa. Sử dụng **Tailscale Serve** cấp chứng chỉ Let's Encrypt hợp lệ trong tailnet:

```bash
cd benchmarks/server-side-processing
chmod +x scripts/deploy-remote.sh
./scripts/deploy-remote.sh
```

Địa chỉ truy cập HTTPS sau khi deploy:
```
https://hiep-macbook16.coho-mimosa.ts.net:8443
```

---

## Quy trình đo Benchmark

### 1. Đo tương tác trên Desktop & Mobile (qua giao diện web)
1. Mở địa chỉ server trên Desktop (Firefox/Chrome) và Mobile (iPhone qua Tailscale HTTPS).
2. Nhấn **Start Camera** — hệ thống tự kết nối `/ws` và bắt đầu stream frame + hiển thị 21 hand landmarks.
3. Chọn cấu hình cần đo (độ phân giải, WebP/JPEG, chất lượng, Target FPS, Mode A chỉ trả landmarks hoặc Mode B trả cả ảnh đã lọc OpenCV).
4. Nhấn **Run 20s Benchmark** để ghi nhận số liệu tổng hợp (Video FPS, AI FPS, Client Encode ms, E2E avg/p50/p95, Net RTT, Server Inference, Uplink/Downlink KB/s, CPU/RAM).
5. Kết quả tự động lưu xuống `server/data/benchmark-runs.jsonl` (tra cứu qua `GET /api/benchmark-runs`), đồng thời server tự động ghi hình MP4 H.264 trên luồng nền (không ảnh hưởng FPS) kèm 21 landmarks + thông số AI vào `server/data/recordings/` để xem lại/tải về ngay trên giao diện (**Saved Videos** hoặc `GET /api/recordings`).

### 2. Đo khả năng mở rộng đa kết nối đồng thời (`load_test.py`)
```bash
cd benchmarks/server-side-processing
server/.venv/bin/python scripts/load_test.py \
  --url "wss://hiep-macbook16.coho-mimosa.ts.net:8443/ws" \
  --concurrency 1,2,4,8,12,16,24,32 \
  --duration 10 --fps 15 --width 480 --height 360 --quality 65
```
Truyền thêm `--image <đường_dẫn_ảnh_bàn_tay>` để đo trạng thái tracking ổn định của MediaPipe `VIDEO` mode, và `--filter-mode 2 --return-processed` để đo Mode B (trả ảnh đã lọc CLAHE).
