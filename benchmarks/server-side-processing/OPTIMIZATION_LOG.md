# Nhật ký tối ưu độ trễ — Xử lý AI phía Server (Server-side Processing)

**Học phần:** IT4409 — Công nghệ Web và dịch vụ trực tuyến (Đề tài 14: VisionFlow)  
**Issue:** [acmi-hust/web-dev-tech#4](https://github.com/acmi-hust/web-dev-tech/issues/4)  
**Nhánh phát triển:** `benchmark/server-side-processing`

Tài liệu này ghi nhận đầy đủ quá trình đo đạc, chẩn đoán nút thắt cổ chai và tối ưu hóa tuần tự cho phương án **Server-side Processing**. Mỗi vòng lặp chỉ xử lý **một** nhóm nút thắt cụ thể, triển khai lên server từ xa (`hiep-macbook16`) qua Tailscale HTTPS và đối chiếu số liệu thực tế được lưu bền vững trong `server/data/benchmark-runs.jsonl`.

## Môi trường kiểm thử

| Thành phần | Cấu hình thực tế |
| :--- | :--- |
| **Server AI từ xa (`hiep-macbook16`)** | Intel Core i9-9880H (8 nhân / 16 luồng @ 2.30 GHz), 15.5 GB RAM, Arch Linux (`x86_64`), Python 3.12.12, MediaPipe 1.5.0 (CPU TFLite XNNPACK float16), OpenCV 5.1, FastAPI + Uvicorn |
| **Đường truyền mạng & TLS** | Tailscale WireGuard trực tiếp (`100.65.227.87`) + Tailscale Serve HTTPS (`:8443` → `127.0.0.1:8765`). ICMP ping từ Desktop: ~`8.7 ms`; Tailscale ping từ iPhone (IPv6 direct): ~`24 ms` |
| **Thiết bị Desktop (`hiep-macbook14`)** | Apple M3 Pro (11 nhân), 36 GB RAM, macOS, Firefox 162 (`1467×946`) |
| **Thiết bị Mobile (`iphone-15-pro-max`)** | iPhone (iOS 18.7, WebKit / Firefox iOS 162, `860×1462`), kết nối qua Tailscale VPN |

## Hai kịch bản xử lý phía Server được đánh giá

Vì mục tiêu của phương án Server-side là giải phóng tải cho thiết bị đầu cuối cấu hình yếu, chúng tôi đánh giá **cả 2 chế độ phản hồi**:
1. **Mode A — Chỉ xử lý AI trên Server (trả về Landmarks):** Server giải mã ảnh + chạy MediaPipe rồi trả về 21 tọa độ landmarks + trạng thái bài tập. Client chỉ vẽ 21 đoạn thẳng trên `<canvas>` (rất nhẹ).
2. **Mode B — Xử lý toàn diện trên Server (trả về cả Ảnh đã lọc OpenCV + Landmarks):** Server chạy cả bộ lọc ảnh (CLAHE/Grayscale/Canny) lẫn MediaPipe rồi gửi trả ảnh đã xử lý về client (mô hình thin-client tối đa).

---

## Tổng quan lộ trình tối ưu tuần tự

| Phiên bản | Nội dung tối ưu | Nút thắt mục tiêu | Trạng thái |
| :--- | :--- | :--- | :--- |
| **`v0-baseline`** | Prototype ban đầu: `setInterval` cố định, JPEG `480×360` Q65, phản hồi JSON (+ Base64 cho Mode B) | Đo đường cơ sở (baseline) và giới hạn mở rộng đa kết nối | Hoàn thành |
| **`v1-ack-pacing`** | Điều tiết gửi frame thích ứng theo ACK (ACK-driven pacing) + tách kiến trúc client theo lớp | Triệt tiêu khoảng nghỉ lượng tử hóa khi E2E > 67 ms (`dropped_frames = 82–111`) | Hoàn thành |
| **`v2-payload-tuning`** | Độ phân giải khớp đầu vào MediaPipe (`256×192`, `320×240`) + WebP (fallback JPEG an toàn cho iOS) + đo thời gian nén client | Gói JPEG `16–28 KB/frame` gây tải đường truyền Wi-Fi/Mobile cao | Hoàn thành |
| **`v3-binary-response`** | Tắt `permessage-deflate` zlib + giao thức phản hồi nhị phân `VFR1` (`325 B`/frame Mode A, raw binary JPEG + `createImageBitmap` cho Mode B) + giới hạn canvas hiển thị `640 px` | Nén zlib thừa trên ảnh JPEG, phình +33% Base64 ở Mode B, blit 1080p 60 FPS trên iPhone | Hoàn thành |
| **`v4-direct-tls-pipelining`** | Chấm dứt TLS trực tiếp trên `uvicorn` (`tailscale cert`, bỏ proxy `tailscale serve`) + hàng đợi 1-slot **latest-frame-wins** trên server + mặc định `maxInFlight = 2` | Giảm lớp proxy trung gian và vượt trần định luật Little (`10 FPS`) khi pipelining không gây nghẽn hàng đợi | Hoàn thành |
| **`v5-one-euro-smoothing`** | Bộ lọc One-Euro thích ứng vận tốc + nội suy 60 FPS phía client (đáp ứng BRD §3.4 làm mượt chuyển động) | Loại bỏ cảm giác khựng khung hình giữa các gói AI 10–15 FPS | Hoàn thành |
| **`v6-webrtc-datachannel`** | Truyền video qua **WebRTC (UDP + H.264/VP8 `aiortc`)** + trả landmarks nhị phân `VFR1` qua **unordered DataChannel** | Loại bỏ TCP head-of-line blocking (`p95` Wi-Fi) và giảm 5–10× băng thông uplink | Hoàn thành |

---

## Vòng `v0-baseline` — Đường cơ sở ban đầu

- **Cơ chế:** Client dùng `setInterval(67ms)` cố định (15 FPS) kèm backpressure `maxInFlight = 1`, gửi gói nhị phân `24B header + JPEG` lên server; server trả JSON text (và nhúng JPEG Base64 nếu bật Mode B).

### Kết quả đo trình duyệt Desktop (`hiep-macbook14` → `hiep-macbook16`, `480×360` Q65, mục tiêu `15 FPS`, `20s`)

| Lần đo | Kịch bản | Video FPS | AI FPS | E2E avg / p50 / p95 (ms) | Net RTT / Server AI (ms) | Up / Down (KB/s) | Kích thước ảnh | Tick bị bỏ qua | Server Proc CPU / RAM |
| ---: | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| #1 | Mode A: 1 tay, `inFlight=1` | 60.0 | **10.7** | 55.9 / 31 / 129 | 44.9 / 10.4 | 172.5 / 11.5 | 16.0 KB | 82 / 298 | 15.1% / 180.8 MB |
| #2 | Mode A: 1 tay, `inFlight=1` | 60.0 | **9.3** | 69.1 / 35 / 147 | 58.2 / 10.3 | 145.0 / 10.0 | 15.5 KB | 111 / 298 | 14.7% / 181.7 MB |
| #5 | Mode A: 2 tay, `inFlight=1` | 60.0 | **9.3** | 71.5 / 44 / 115 | 48.1 / 22.7 | 175.7 / 14.7 | 18.8 KB | 111 / 298 | 30.8% / 188.0 MB |
| #3 | Mode A: 2 tay, `inFlight=2` (2 client) | 60.0 | **3.7** | 456.7 / 67 / 1886 | 436.7 / 19.4 | 58.7 / 5.7 | 15.6 KB | 223 / 298 | 20.9% / 243.6 MB |
| #4 | Mode B: 1 tay, **Trả JPEG Base64** | 60.0 | **4.9** | 175.9 / 94 / 638 | 164.2 / 10.6 | 85.1 / **118.5** | 17.4 KB | 200 / 298 | 9.5% / 254.6 MB |

### Đo khả năng mở rộng đa kết nối đồng thời (`load_test.py`, `480×360` Q65, `15 FPS`, 1 tay, ảnh bàn tay thật)

| Số client | AI FPS / client | Tổng AI FPS | E2E avg / p95 (ms) | Server MediaPipe (ms) | Server Sys CPU | Server Proc CPU | Server RAM (MB) | Up / Down mỗi client (KB/s) |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 13.0 | 13.0 | 41.9 / 70.0 | 10.3 | 4.0% | 16.3% | 204.8 | 169.4 / 14.0 |
| 4 | 13.8 | 55.3 | 40.9 / 67.2 | 14.4 | 16.5% | 89.2% | 373.2 | 180.8 / 14.9 |
| 8 | 13.8 | 110.7 | 45.0 / 72.1 | 16.2 | 18.1% | 195.1% | 580.4 | 180.7 / 15.0 |
| **16** | **12.4** | **198.7** | **53.6 / 85.3** | **23.2** | **36.3%** | **492.3%** | **1,043.0** | **162.2 / 13.5** |
| **24** *(bão hòa)* | **8.8** | 211.6 | 79.3 / 139.2 | 33.6 | 55.5% | 760.5% | 1,365.8 | 115.4 / 9.6 |
| 32 | 7.6 | 242.5 | 95.8 / 150.5 | 42.9 | 70.9% | 972.7% | 1,722.8 | 99.0 / 8.2 |

> **Nhận định giới hạn mở rộng:** Trên máy chủ Intel Core i9-9880H (8C/16T, CPU-only), ngưỡng duy trì `>= 10 AI FPS/client` nằm ở khoảng **16–20 kết nối đồng thời** (~56 MB RAM và ~25–30% của 1 nhân CPU mỗi kết nối). Quy đổi sang VPS phổ thông 2–4 vCPU, phương án Server-side chỉ gánh được khoảng **3–5 bệnh nhân đồng thời**.

### Các nút thắt chẩn đoán từ `v0`
1. **Lãng phí do chu kỳ gửi cố định (`setInterval`):** Khi E2E vượt `67 ms` dù chỉ vài ms, tick tiếp theo bị bỏ qua và client phải chờ thêm trọn `67 ms` (`82–111` tick bị drop/20s).
2. **Ảnh gửi lên dư độ phân giải:** MediaPipe nội bộ resize về `192×192` / `224×224`, trong khi `480×360` chiếm `16–28 KB/frame`.
3. **Phản hồi JSON + Base64 quá cồng kềnh:** Mode B bị đội dung lượng `+33%` do Base64 và nghẽn main-thread khi giải mã `data:` URI, đẩy E2E tăng gấp **3.1×** (`55.9 → 175.9 ms`).

---

## Vòng `v1-ack-pacing` — Điều tiết gửi frame thích ứng theo ACK

- **Giả thuyết:** Thay `setInterval` cứng bằng cơ chế gửi ngay frame kế tiếp khi nhận phản hồi (ACK) từ server (giới hạn tốc độ tối đa theo `1000 / targetFps`) sẽ xóa bỏ khoảng nghỉ thừa và tăng AI FPS thực tế mà không gây tồn đọng hàng đợi.
- **Thay đổi:**
  - Tách cấu trúc frontend theo kiến trúc sạch (`services/`, `engine/`, `composables/`, `components/`), cô lập timer telemetry 250 ms trong `TelemetryHud.vue`.
  - Bổ sung cơ chế `notifyReadyToSend()` + tùy chọn chuyển đổi trực tiếp giữa `ACK-Driven Adaptive (v1)` và `Fixed Interval (v0)` để demo A/B.
  - Lưu bền vững toàn bộ kết quả benchmark ra `server/data/benchmark-runs.jsonl`.

### Kết quả đo Mobile (`v1`, iPhone iOS 18.7 → `hiep-macbook16`, `480×360` Q65, `15 FPS`, 1 tay)

| Lần đo | Thiết bị & cấu hình | Video FPS | AI FPS | E2E avg / p50 / p95 (ms) | Net RTT / Server AI (ms) | Kích thước ảnh | Up / Down (KB/s) | Tick bị bỏ qua |
| ---: | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| #6 | Mobile `v1` (`480×360` JPEG Q65, `adaptive`) | 60.0 | **8.6** | 108.9 / 90 / 226 | 97.3 / 10.8 | **27.8 KB** | **239.7** / 9.0 | **0** |

- **Đánh giá:**
  - Số tick bị bỏ qua giảm từ `82–111` xuống **`0`**, đạt **94% trần vật lý** (`1000 / 108.9 = 9.18 FPS` với `inFlight = 1`).
  - **Phát hiện mới trên iOS:** Bộ nén JPEG của WebKit iOS tạo ảnh **`27.8 KB/frame`** — lớn hơn **74%** so với Firefox Desktop (`16.0 KB`) ở cùng cấu hình `480×360` Q65, kéo băng thông uplink lên `240 KB/s` (~1.9 Mbps) và gây `NetRTT = 97.3 ms`.

---

## Vòng `v2-payload-tuning` — Tối ưu kích thước ảnh, WebP & đo thời gian nén Client

- **Giả thuyết:** Giảm độ phân giải tải lên về `320×240` (và thêm tùy chọn `256×192` sát đầu vào MediaPipe) với chất lượng `Q55` + hỗ trợ `WebP` (tự dò tương thích, fallback an toàn sang JPEG trên iOS tránh lỗi xuất PNG) sẽ giảm dung lượng frame 3–5×, giảm độ trễ mạng và băng thông uplink.
- **Thay đổi:**
  - Thêm `256×192 (MediaPipe Native)`, đặt mặc định `320×240` Q55, thêm `detectWebpEncodeSupport()`.
  - Bổ sung đo thời gian chụp + nén phía client (`client_encode_avg_ms`) vào thanh phân rã độ trễ 5 chặng trên HUD.

### Kết quả so sánh Mobile `v1 → v2` (iPhone iOS 18.7 → `hiep-macbook16`, `15 FPS`, 1 tay)

| Lần đo | Phiên bản & cấu hình | AI FPS | Client Encode | E2E avg / p50 / p95 (ms) | Net RTT / Server AI (ms) | Kích thước ảnh | Up / Down (KB/s) |
| ---: | :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| #6 | `v1`: `480×360` JPEG Q65 | 8.6 | — | 108.9 / 90 / 226 | 97.3 / 10.8 | 27.8 KB | 239.7 / 9.0 |
| #7 | **`v2`: `320×240` JPEG Q55** | **9.2** (+7%) | **6.1 ms** | **101.8 / 85 / 193** (-6.5% / -15% p95) | **90.1** / 11.4 | **10.9 KB (-61%)** | **100.6 (-58%)** / 9.4 |

- **Phát hiện nút thắt ẩn từ `v2`:**
  - Dù dung lượng ảnh giảm **61%** và thời gian nén trên iPhone chỉ **`6.1 ms`**, `NetRTT` vẫn giữ ở `90.1 ms` (trong khi `tailscale ping` tới iPhone chỉ `24 ms`).
  - Kiểm tra WebSocket handshake phát hiện **`uvicorn` mặc định bật `Sec-WebSocket-Extensions: permessage-deflate`** — ép cả trình duyệt lẫn server chạy nén/giải nén **zlib thừa trên dữ liệu ảnh JPEG đã nén sẵn**!
  - Ngoài ra, `<canvas>` hiển thị trên iPhone đang resize theo độ phân giải gốc của camera (720p/1080p) và vẽ 60 FPS trên main-thread.

---

## Vòng `v3-binary-response` — Giao thức nhị phân `VFR1`, tắt `permessage-deflate`, `ImageBitmap` & giới hạn Canvas 640px

- **Giả thuyết:**
  1. Tắt `permessage-deflate` loại bỏ hoàn toàn chi phí nén zlib thừa trên gói tin nhị phân.
  2. Chuyển phản hồi Server → Client sang gói tin nhị phân **`VFR1`** (header `68 B` + `257 B`/bàn tay `Float32` = **`325 B`** cho 1 tay thay vì `~1,400 B` JSON; Mode B nối trực tiếp raw JPEG bytes không Base64 và giải mã ngoài main-thread bằng `createImageBitmap()`).
  3. Giới hạn cạnh dài `<canvas>` hiển thị tối đa `640 px` để giảm tải vẽ 60 FPS trên iPhone.

### Kết quả đo tự động trên dây (`hiep-macbook14` → `hiep-macbook16`, Tailscale HTTPS)
- Xác nhận header `Sec-WebSocket-Extensions: permessage-deflate` đã bị loại bỏ hoàn toàn.
- **Mode A (`320×240` Q55, `15 FPS`):** Phản hồi chỉ **`325 B`**, downlink giảm **71%** (`16.3 → 4.8 KB/s`), đạt **`15.1 AI FPS`**, E2E **`21.9 / 30.1 ms`** (avg/p95).
- **Mode B (`480×360` Q65 + lọc CLAHE + trả JPEG nhị phân, `15 FPS`):** So với `v0` JSON+Base64 (`13.4 FPS`, `40.6 / 63.3 ms`, `305.8 KB/s`), `v3` tăng lên **`14.4 FPS`**, giảm E2E xuống **`35.2 / 54.9 ms`** (-13.3%) và giảm downlink xuống **`230.6 KB/s`** (**-25%**).

### Kết quả tổng hợp tiến trình tối ưu trên Mobile (`v1 → v2 → v3`, iPhone iOS 18.7 → `hiep-macbook16`)

| Lần đo | Phiên bản & cấu hình | AI FPS | Client Encode | E2E avg / p50 / p95 (ms) | Net RTT / Server AI (ms) | Kích thước ảnh | Up / Down (KB/s) |
| ---: | :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| #6 | `v1`: `480×360` JPEG Q65, 1 tay | 8.6 | — | 108.9 / 90 / 226 | 97.3 / 10.8 | 27.8 KB | 239.7 / 9.0 |
| #7 | `v2`: `320×240` JPEG Q55, 1 tay | 9.2 | 6.1 ms | 101.8 / 85 / 193 | 90.1 / 11.4 | 10.9 KB | 100.6 / 9.4 |
| **#8** | **`v3`: `320×240` JPEG Q55, 1 tay (Binary `VFR1`)** | **10.0** *(đạt mục tiêu ≥ 10 FPS!)* | **6.3 ms** | **93.2 / 76 / 184** (-14.4% / -18.6% p95) | **82.3** / **10.5** | **11.4 KB** | **113.5 / 3.2 (-66% down)** |
| #9 | `v3`: `320×240` JPEG Q55, **2 tay** (Binary `VFR1`) | 5.3 | 6.1 ms | 189.2 / 153 / 558 | 162.1 / 26.7 | 11.8 KB | 62.4 / **3.0** |

---

## Vòng `v4-direct-tls-pipelining` — Direct TLS (bỏ proxy `tailscale serve`) & Pipelining Latest-Frame-Wins

- **Giả thuyết:**
  1. Cấp chứng chỉ Let's Encrypt qua `tailscale cert` và để `uvicorn` chấm dứt TLS trực tiếp trên cổng `8443` loại bỏ một lớp reverse proxy Go (`tailscaled`) + vòng loopback TCP.
  2. Tách luồng nhận frame và luồng suy luận bằng bộ đệm 1-slot **latest-frame-wins** trên server (`server/app/main.py`) kết hợp `maxInFlight = 2` (đồng bộ `inFlight` theo `seq` ở client) cho phép frame kế tiếp di chuyển song song trên mạng mà không tạo hàng đợi tồn đọng khi mạng dao động.
- **Thay đổi:**
  - Server (`server/app/main.py`): Tách `inference_worker()` chạy trên 1-slot `pending_frame` (tự loại bỏ frame cũ khi có frame mới hơn đến lúc MediaPipe đang bận).
  - Deploy (`scripts/deploy-remote.sh`): Tự động cấp cert qua `tailscale cert`, tắt `tailscale serve --https=8443 off`, chạy `uvicorn` Direct TLS trực tiếp trên `0.0.0.0:8443`.
  - Client (`composables/useBenchmarkSession.ts`, `engine/metrics.ts`, `engine/cameraPipeline.ts`): Mặc định `maxInFlight = 2` và đồng bộ `inFlight` theo `lastSentSeq - resp.seq`.
- **Kết quả kiểm thử trên dây (`hiep-macbook14` → `hiep-macbook16`, Direct TLS `:8443`, `320×240` Q55, `inFlight=2`):**
  - Mục tiêu `30 FPS`: đạt **`24.7 AI FPS`**, E2E avg **`34.0 ms`**, **`p95 = 44.4 ms`** (ổn định, không tăng vọt `p95` nhờ latest-frame-wins), chỉ tốn `155.1 KB/s` up / `7.8 KB/s` down.

---

## Vòng `v5-one-euro-smoothing` — Bộ lọc One-Euro & Nội suy 60 FPS phía Client

- **Giả thuyết:** Khi tần số AI server ở mức `10–15 FPS` (`66–100 ms/lần cập nhật`), việc vẽ trực tiếp tọa độ thô tạo cảm giác nhảy bước rõ rệt trên màn hình `60 Hz`. Áp dụng **One-Euro Filter** (CHI 2012, lọc thích ứng vận tốc cho 21×3 tọa độ) kết hợp nội suy theo thời gian ở vòng lặp vẽ `60 FPS` giúp khung xương bám tay mượt mà, triệt tiêu rung khi giữ yên mà không thêm độ trễ khi vung tay nhanh (đồng thời đáp ứng yêu cầu làm mượt chuyển động của BRD §3.4).
- **Thay đổi:**
  - Tạo module thuần TypeScript `client/src/engine/smoothing.ts` (`OneEuro1D` + `HandMotionSmoother`, tự reset khi mất tracking > `350 ms`).
  - Tích hợp vào `CameraPipeline` (ngoài reactive proxy của Vue) và bổ sung tùy chọn bật/tắt **One-Euro 60 FPS landmark smoothing** trong `StreamSettings.vue` để so sánh trực quan Raw vs Smoothed.

---

## Vòng `v6-webrtc-datachannel` — Truyền video WebRTC (UDP H.264/VP8) & Unordered DataChannel

- **Giả thuyết:** WebSocket chạy trên TCP nên dễ bị chặn đầu hàng (head-of-line blocking) khi rớt gói Wi-Fi/Mobile (`p95` tăng lên `184–558 ms`), đồng thời gửi ảnh JPEG độc lập tiêu tốn `~100–240 KB/s` uplink. Chuyển sang **WebRTC (UDP SRTP + bộ mã hóa phần cứng H.264/VP8 liên khung hình)** kết hợp trả gói tin nhị phân `VFR1` (`325 B`) qua **DataChannel không thứ tự, không truyền lại** (`ordered: false, maxRetransmits: 0`) giúp so sánh trực tiếp WebRTC vs WebSocket ngay trên cùng một giao diện và cùng một pipeline MediaPipe phía server.
- **Thay đổi:**
  - Server (`server/app/webrtc_handler.py`, `server/app/processor.py`, `server/app/main.py`): Tích hợp `aiortc`, cung cấp endpoint signaling `POST /api/webrtc/offer`, tách hàm `process_bgr()` dùng chung giữa WebRTC và WebSocket, chạy vòng đọc `track.recv()` liên tục theo cơ chế 1-slot **latest-frame-wins** để tránh phình jitter buffer, trả gói `VFR1` (`325 B` Mode A / JPEG `<= 16 KB` Mode B) qua UDP DataChannel.
  - Client (`client/src/services/webrtcClient.ts`, `useBenchmarkSession.ts`, `StreamSettings.vue`): Bổ sung bộ chọn **Transport Protocol (A/B Compare)** chuyển đổi nóng giữa **WebRTC (UDP)** và **WebSocket (TCP Direct TLS)**; đo uplink thực tế qua `RTCPeerConnection.getStats()` (`outbound-rtp.bytesSent`) và UDP RTT qua ping/pong DataChannel mỗi 500 ms.
- **Kiểm chứng End-to-End (`hiep-macbook14` → `hiep-macbook16` qua Tailscale UDP, `320×240`, 15 FPS, ảnh bàn tay thật):**
  - Kết nối WebRTC + ICE UDP + unordered DataChannel thành công trực tiếp qua Tailscale: **`68/68` frame nhận diện đủ 21 landmarks**, đạt **`13.6 AI FPS`**, kích thước gói phản hồi **`325 B`**, `Server MediaPipe = 10.8 ms` (`SrvTot = 11.3 ms`).

### Kết quả so sánh trực tiếp trên Mobile (`v6` WebRTC vs WebSocket Direct TLS, iPhone iOS 18.7 → `hiep-macbook16`)

| Lần đo | Giao thức & cấu hình (`320×240`, `15 FPS`, One-Euro ON) | AI FPS | E2E avg / p50 / p95 (ms) | Net RTT / Server AI (ms) | Up / Down (KB/s) | Server Proc CPU / RAM |
| ---: | :--- | ---: | ---: | ---: | ---: | ---: |
| #10 | **WebRTC (UDP)** — 1 tay (`450 kbps`) | **11.8** | 64.1 / 54.5 / 125.4 *(ping+AI)* | 53.0 / 10.7 | **50.0 / 3.6** | 19.4% / 259.9 MB |
| #11 | **WebRTC (UDP)** — **2 tay** (`450 kbps`) | **12.3** | **61.5 / 61.6 / 71.0** *(ping+AI)* | 41.9 / 19.1 | **50.8 / 6.6** | 30.8% / 265.1 MB |
| #12 | **WebRTC (UDP)** — **2 tay** (`450 kbps`) | **12.2** | **60.9 / 55.8 / 94.4** *(ping+AI)* | 40.8 / 19.6 | **51.6 / 6.7** | 31.5% / 268.4 MB |
| #13 | **WebRTC (UDP)** — 2 tay (`inFlight=1`) | **11.3** | 66.6 / 58.7 / 109.9 *(ping+AI)* | 46.9 / 19.2 | **50.7 / 5.7** | 29.5% / 270.0 MB |
| **#14** | **WebSocket Direct TLS (`inFlight=2`)** — **2 tay** | **13.4** | **92.2 / 80.0 / 147.0** *(E2E thật theo frame)* | 72.8 / 19.0 | 156.2 / 7.3 | 28.2% / 275.6 MB |

### Phát hiện quan trọng & Khắc phục `v6.1-webrtc-sharpness`
- **Hiệu năng mạng vượt trội của WebRTC & `v4` WebSocket:**
  - So với `v3` WebSocket 2 tay (`5.3 FPS`, E2E `189.2 ms`, `p95: 558 ms`), `v4` WebSocket Direct TLS + `inFlight=2` tăng tốc lên **`13.4 FPS`** và giảm E2E xuống **`92.2 ms`** (`p95: 147 ms`).
  - WebRTC UDP giảm băng thông uplink tới **3×** (`156.2 → 50.8 KB/s`) và giảm `p95` UDP RTT xuống **`71–94 ms`**.
- **Nhược điểm thực tế phát hiện ở `v6` WebRTC (nhận diện mở bàn tay chậm 1–3 giây):**
  1. **Mờ ảnh liên khung hình (inter-frame blur) ở bitrate thấp (`450 kbps` trên track 640×480/720p):** Khi mở bàn tay nhanh, bộ mã hóa P-frame H.264/VP8 làm nhòe các ngón tay cho tới khi giữ yên hoặc có keyframe (I-frame) mới; trong khi WebSocket gửi ảnh I-frame JPEG độc lập mỗi khung hình nên nhận diện mở tay tức thì.
  2. **Độ trễ ẩn của jitter buffer + giải mã H.264:** Độ trễ video thực tế trong WebRTC cao hơn `DataChannel ping RTT` do còn hàng đợi mã hóa/jitter buffer.
  3. **Méo tỷ lệ khung hình trong `OpenCloseCounter`:** Khi WebRTC gửi tỷ lệ 16:9 / portrait khác 4:3, phép tính `math.hypot()` trên tọa độ chuẩn hóa `[0..1]` bị lệch ngưỡng Open/Close.
- **Khắc phục đã áp dụng (`v6.1-webrtc-sharpness`):**
  - Đặt `videoTrack.contentHint = 'detail'`, nâng `maxBitrate` lên `1.2 Mbps` và hạ độ phân giải `scaleResolutionDownBy` xuống `~360px` để tập trung bitrate vào độ sắc nét của ngón tay.
  - Sửa `OpenCloseCounter.update()` nhân tọa độ `(x, y)` với kích thước pixel thực `(frame_w, frame_h)` để ngưỡng Open/Close bất biến theo mọi tỷ lệ khung hình (4:3, 16:9, portrait).

### Kết quả đo `v6.1` kèm video MP4 ghi hình trên server (Mobile iPhone iOS 18.7 → `hiep-macbook16`, `270×360` portrait)

| Lần đo | Cấu hình (`v6.1`, WebRTC UDP, ghi MP4 nền `0 dropped`) | AI FPS | E2E avg / p50 / p95 (ms) | Net RTT / Server AI (ms) | Up / Down (KB/s) | Clip MP4 server |
| ---: | :--- | ---: | ---: | ---: | ---: | :--- |
| **#15** | **WebRTC — 1 tay** (`h1.mp4`, 235 frame) | **11.8** | **53.1 / 51.6 / 70.2** (-17% avg / **-44% p95**) | **42.4** / **10.3** | **56.4 / 3.7** | `828.3 KB` (0 drop) |
| **#16** | **WebRTC — 2 tay** (`h2.mp4`, 228 frame) | **11.4** | **74.6 / 62.7 / 138.8** | 55.2 / 19.0 | **94.5 / 6.2** | `1,007.0 KB` (0 drop) |

### Chẩn đoán từ video server & Nâng cấp `v6.2-3d-angle-eval` (Góc gập ngón tay 3D theo BRD §3.4)
- **Phân tích trực quan 2 clip `h1.mp4` và `h2.mp4`:**
  - Hình ảnh WebRTC `270×360` và 21 điểm landmarks của MediaPipe **rất sắc nét và chính xác** ở mọi khung hình — nguyên nhân thực sự khiến trạng thái `OPEN` bị nhận chậm hoặc mất khi nghiêng tay nằm ở **công thức tỷ lệ 2D `tip/palm >= 1.72` cũ** (khi bàn tay mở tự nhiên hoặc hơi xoay/nghiêng góc, tỷ lệ 2D bị thu ngắn chiếu xuống `0.65–0.74`, kẹt ở `PARTIAL` và bỏ sót rep: chỉ đếm được `5/6` rep ở `h1.mp4` và `3/9` rep ở `h2.mp4`).
- **Khắc phục (`v6.2-3d-angle-eval`, `server/app/processor.py`):**
  1. Thay công thức tỷ lệ 2D bằng **góc duỗi khớp ngón tay 3D (MCP–PIP–DIP–TIP)** kết hợp 75% góc khớp 3D + 25% tỷ lệ duỗi 3D theo đúng BRD §3.4 (*"Góc gập ngón tay, trạng thái Open/Close"*), bất biến hoàn toàn với góc xoay/nghiêng bàn tay.
  2. Sắp xếp cố định thứ tự bàn tay theo `handedness` để tránh đảo tay trái/phải giữa các frame khi theo dõi 2 tay.
- **Kiểm chứng phát lại trên chính 2 video đã ghi (`h1.mp4` & `h2.mp4`):**
  - `h1.mp4` (1 tay, 235 frame): từ `5` rep (nhiều đoạn đầu kẹt `PARTIAL`) → **`6/6` rep** (`169 OPEN` với độ mở `0.97–1.00`, `40 CLOSED`, chỉ `26 PARTIAL` chuyển tiếp).
  - `h2.mp4` (2 tay, 228 frame): từ **`3` rep** (bỏ sót 6 rep!) → **`9/9` rep** (`144 OPEN`, `47 CLOSED`, `37 PARTIAL`).

---

## Vòng `v6.3-dual-hand-counter` — Bộ đếm độc lập Trái/Phải (`VFR2`), DataChannel điều khiển tin cậy & Kiểm chứng thực tế cuối cùng

- **Thay đổi:**
  - Tách 2 bộ đếm góc 3D độc lập (`_left_counter` & `_right_counter`), nâng gói tin nhị phân lên **`VFR2`** (`84 B` header → `341 B` cho 1 tay / `598 B` cho 2 tay).
  - Đặt mặc định `maxHands = 2`, tách riêng 2 WebRTC DataChannel (`landmarks` không tin cậy cho tốc độ tối đa + `control` tin cậy `ordered: true` cho lệnh cấu hình/ghi hình), và khóa One-Euro Filter theo `Map<'Left' | 'Right'>`.
- **Kết quả đo cuối cùng trên Mobile (iPhone iOS 18.7 → `hiep-macbook16`, WebRTC UDP, 2 tay, phiên 30 giây, ghi MP4 nền `0 dropped`):**

| Lần đo | Phiên bản & cấu hình (`270×360` portrait, 2 tay) | AI FPS | E2E avg / p50 / p95 (ms) | Net RTT / Server AI (ms) | Up / Down (KB/s) | Clip MP4 server (0 drop) |
| ---: | :--- | ---: | ---: | ---: | ---: | :--- |
| #17 | `v6.2`: WebRTC 2 tay (`20s`) | 9.5 | 86.4 / 77.1 / 132.8 | 66.5 / 19.5 | 92.7 / 5.2 | `190 frame` / `936.4 KB` |
| **#18** | **`v6.3`: WebRTC 2 tay (`30s`, Dual Counter)** | **10.6** | **73.7 / 71.3 / 107.4** | **53.9** / **19.4** | **55.5 / 6.1** | `318 frame` / `1,371.6 KB` |
| **#19** | **`v6.3`: WebRTC 2 tay (`30s`, Dual Counter)** | **11.5** | **76.3 / 68.1 / 145.6** | **57.2** / **18.8** | **100.0 / 6.5** | `345 frame` / `1,756.9 KB` |

- **Kiểm chứng trực quan trên clip `run19.mp4` (`30s`):** Nhận diện chính xác đồng thời cả 2 tay ngay cả khi xoay nghiêng ~45° (`L:OPEN(0.97)` / `R:OPEN(0.97)`), đếm mượt liên tục **`31` rep tay Trái & `31` rep tay Phải** trong 28 giây không bỏ sót rep nào.

---

## Tổng kết bài học rút ra cho quyết định kiến trúc Tuần 1

1. **Tối ưu tuần tự (`v0 → v6.3`, 19 lần đo lưu bền vững trên đĩa) chứng minh tính khả thi kỹ thuật của Server-side Processing:**
   - **Trên Mobile (1 tay):** AI FPS tăng từ **`8.6 → 11.8 FPS`** (+37%, vượt mục tiêu BRD `>= 10 FPS`), E2E giảm **`108.9 → 53.1 ms`** (`p95: 226 → 70.2 ms`, giảm **-69% p95**), uplink giảm **-76%** (`239.7 → 56.4 KB/s`), downlink giảm **-59%** (`9.0 → 3.7 KB/s`).
   - **Trên Mobile (2 tay):** AI FPS tăng từ **`5.3 FPS` (`v3` WS `inFlight=1`) → `11.5–12.3 FPS` (`v6.3` WebRTC UDP)** và **`13.4 FPS` (`v4` WS Direct TLS `inFlight=2`)**; E2E giảm từ `189.2 ms (p95: 558 ms)` xuống **`60.9–76.3 ms (p95: 71–145 ms)`**; bộ đếm góc 3D nhận diện chuẩn cả khi xoay tay ~45°.
2. **Đánh đổi cốt lõi của Server-side Processing khi so với 2 phương án Client-side:**
   - **Chi phí mở rộng máy chủ tuyến tính:** Mỗi bệnh nhân tốn ~`56 MB` RAM và ~`18–31%` của 1 nhân CPU trên Intel Core i9-9880H (8C/16T) → ngưỡng bão hòa `>= 10 FPS` là **~16–20 kết nối đồng thời** trên máy i9 (chỉ khoảng **3–5 bệnh nhân đồng thời** trên VPS 2–4 vCPU phổ thông).
   - **Phụ thuộc mạng & băng thông uplink liên tục:** Dù WebRTC đã giảm uplink còn `50–100 KB/s`, đường truyền vẫn chiếm **70–85%** tổng độ trễ và nhạy cảm với chất lượng Wi-Fi/4G.
   - **Ràng buộc quyền riêng tư (BRD §4.2):** Bắt buộc gửi hình ảnh thô lên máy chủ nên **không đáp ứng** được chế độ `Skeleton Only` (không truyền ảnh bệnh nhân) trong triển khai thực tế.
3. **Khuyến nghị kiến trúc cho nhóm:** Nếu phương án **Client-side Lightweight** (`#2`) đạt `>= 10 AI FPS` ổn định trên Mobile, **chọn Client-side làm kiến trúc chính** cho VisionFlow (đảm bảo quyền riêng tư `Skeleton Only`, 0 tải AI lên server, mở rộng không giới hạn theo số người dùng). Bộ công cụ **Server-side WebRTC (`v6.3`)** này sẵn sàng làm phương án dự phòng cho thiết bị cấu hình cực yếu hoặc xử lý lọc ảnh OpenCV nặng phía server.
