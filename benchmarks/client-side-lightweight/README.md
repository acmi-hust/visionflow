# Benchmark Tuần 1 — Client-side Lightweight (MediaPipe + Canvas + Web Worker)

Prototype độc lập cho đề tài **VisionFlow (Đề tài 14 — IT4409)**. Mục tiêu là đo hiệu năng phương án **Client-side Lightweight**: chạy MediaPipe Hand Landmarker ngay trên trình duyệt của bệnh nhân, vẽ skeleton bằng Canvas, đưa AI vào Web Worker và chỉ gửi landmark qua WebRTC DataChannel. Kết quả dùng để so sánh với 2 phương án còn lại theo [BRD v1.2 §4.2](../../docs/project-14/BRD.md#42-ai-pipeline) và [Issue #2](https://github.com/acmi-hust/web-dev-tech/issues/2).

**Kết quả và kết luận:** xem [`BENCHMARK_REPORT.md`](BENCHMARK_REPORT.md).

## Kiến trúc

```
Trình duyệt bệnh nhân (không có server AI)
┌───────────────────────────────────────────────────────────────────────────┐
│ getUserMedia (720p30) ──► <video> ──► requestVideoFrameCallback           │
│                                        │ (giới hạn 15 FPS, 1 frame/lần)   │
│                                        ▼                                  │
│                         createImageBitmap ──(transfer)──► Web Worker      │
│                                                         ├─ OffscreenCanvas resize 640×360 (+ filter)
│                                                         ├─ MediaPipe HandLandmarker (WASM, CPU)
│                                                         │   numHands=2 → chọn tay tập theo handedness
│                                                         └─ trả bitmap + 21 landmark
│ Canvas 2D vẽ skeleton (tay tập: xanh, tay còn lại: xám)  ◄────────────────┘
│ RTCPeerConnection: video + micro ──► bác sĩ                               │
│ RTCDataChannel: landmark tay tập (JSON) ──► bác sĩ (ack để đo RTT)        │
└───────────────────────────────────────────────────────────────────────────┘
```

- **Không có ảnh nào gửi lên server để chạy AI.** Phù hợp chế độ `Skeleton Only` (BRD §4.2).
- **2 tay + handedness:** với `numHands: 1`, MediaPipe trả về tay "rõ nhất", thường là tay đang nghỉ. Bản này nhận 2 tay rồi chọn tay mục tiêu (Left/Right) theo nhãn handedness. Nhãn đã được kiểm chứng với camera thật trên Mac và iPhone.

## Cấu trúc thư mục

| Đường dẫn | Nội dung |
|---|---|
| `index.html`, `src/app.js` | Giao diện benchmark + vòng lặp đo (FPS, inference, E2E, long task, timeline 1 Hz, HUD) |
| `src/processing.js` | Khởi tạo MediaPipe, resize/filter, chọn tay mục tiêu, vẽ skeleton |
| `src/worker.js` | Web Worker + OffscreenCanvas |
| `src/rtc.js` | WebRTC loopback (2 peer): video + micro thật, DataChannel landmark có ack |
| `run_extended.py` | Benchmark tự động bằng Playwright/Chromium trên video bài tập (sweep độ phân giải × FPS, delegate CPU/GPU, DataChannel) |
| `load_test.py` | Đo thời gian tải lần đầu khi giả lập mạng (CDP network throttling) |
| `serve.py`, `fetch_assets.sh` | Server tĩnh localhost; tải MediaPipe + model về để tự host |

## Chạy trên Desktop

```sh
cd benchmarks/client-side-lightweight
./fetch_assets.sh          # tuỳ chọn: tự host MediaPipe (dùng với ?local=1)
python3 serve.py           # http://localhost:8765
```

Mở `http://localhost:8765/?local=1` (bỏ `?local=1` để tải MediaPipe từ CDN). Chọn:
- Source `Camera`, Mode `ai-worker`, Processing width `640`, FPS `15`, Hands `2`, Target hand `Left`/`Right`, Delegate `CPU`, Seconds `30`.
- Nhấn **Run**. HUD hiển thị `warm-up` rồi `MEASURING`. Xong thì nhấn **Export JSON**; file chứa toàn bộ các lần chạy trong tab.

Các mode: `baseline` (chỉ camera), `ai-worker`, `ai-worker-filter` (thêm grayscale), `ai-main` (AI trên main thread), `rtc-ai-worker` (AI + filter + cuộc gọi WebRTC loopback có micro).

## Chạy trên iPhone (Safari)

`getUserMedia` cần HTTPS. Chỉ phục vụ các file tĩnh qua một tunnel tạm:

```sh
PUBLIC=$(mktemp -d); cp -R index.html src vendor models "$PUBLIC/"
python3 -m http.server 8765 --bind 127.0.0.1 --directory "$PUBLIC"
cloudflared tunnel --url http://127.0.0.1:8765     # terminal khác
```

Mở URL `https://…trycloudflare.com/?local=1` trên iPhone. Tắt tunnel sau khi đo. Không phục vụ thư mục kết quả hay video.

## Benchmark tự động (Chromium)

```sh
python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt && python -m playwright install chromium
python run_extended.py --suite B1-core --video <video.webm> --seconds 40 --warmup 5 --repeats 3 --output results/<tên>
python run_extended.py --suite B7 --video <video.webm> --target-hand Left --output results/<tên>
python load_test.py --output results/load
```

Dùng `--list` để xem các case. Video bài tập NHS dùng khi đo không được commit vì lý do bản quyền.

## Giới hạn
- WebRTC trong benchmark là **loopback trên cùng máy** (vừa mã hóa vừa giải mã), nên đây là cận trên của tải. Cuộc gọi khác mạng đã được kiểm chứng ở phương án Server-side (Cloudflare TURN).
- Safari không có API đo CPU/RAM của trang. Trên Safari, các bộ đếm tổng đôi khi ngừng tăng giữa chừng; khi đó dùng `timeline` 1 Hz trong JSON (xem báo cáo).
- Benchmark chỉ đo hiệu năng, không đánh giá độ chính xác lâm sàng hay việc đếm số lần tập.
