# Báo cáo Benchmark — Client-side Lightweight (MediaPipe + Canvas + Web Worker)

**Học phần:** IT4409 — Đề tài 14: VisionFlow
**Issue:** [acmi-hust/web-dev-tech#2](https://github.com/acmi-hust/web-dev-tech/issues/2)
**Nhánh:** `benchmark/client-side-lightweight`
**Ngày đo:** 21/12/2026

## 1. Môi trường kiểm thử

| Thành phần | Cấu hình |
|---|---|
| **Desktop** | MacBook Pro 13" M2 (2022): CPU 8 nhân, GPU tích hợp 10 nhân (không có GPU rời), 16 GB RAM, macOS 14.8.8. Chrome 159 (camera thật); Chromium 160 qua Playwright (benchmark tự động) |
| **Mobile** | iPhone 16 Pro Max (chip A18 Pro, GPU tích hợp), iOS 18.7, Safari 26.2, camera trước 1280×720 |
| **Thư viện** | `@mediapipe/tasks-vision` 0.10.21 (WASM), model `hand_landmarker.task` float16, Canvas 2D + OffscreenCanvas |
| **Delegate** | MediaPipe cho chọn nơi chạy model: `CPU` (WASM + XNNPACK) hoặc `GPU` (WebGL2 trên GPU tích hợp của chip). Cả hai đều chạy trên thiết bị, không cần GPU rời |
| **Cấu hình chính** | `ai-worker`: xử lý 640×360, 15 FPS, `numHands: 2`, chọn tay tập theo handedness, delegate CPU |
| **Phân phối asset** | Tự host (`?local=1`). iPhone truy cập qua Cloudflare quick tunnel (HTTPS) |

## 2. Phạm vi prototype (theo Issue #2)

- [x] `getUserMedia` + MediaPipe Hand Landmarker (21 landmark), **2 tay + chọn tay tập theo handedness**.
- [x] Filter: resize khung hình về 640×360 trước khi chạy AI; grayscale ở mode `ai-worker-filter`.
- [x] Vẽ skeleton overlay bằng Canvas 2D (tay tập màu xanh, tay còn lại màu xám).
- [x] Web Worker + OffscreenCanvas, ImageBitmap chuyển quyền sở hữu (transfer), tối đa 1 frame đang xử lý.
- [x] Chạy đồng thời với cuộc gọi WebRTC (video + micro thật), landmark gửi qua DataChannel.
- [x] Đo trên desktop (Chrome) và mobile (iPhone Safari) với **camera thật**, kèm baseline đối chứng.

## 3. Tiêu chí đạt (đặt trước khi đo)

| Nội dung | Tiêu chí | Desktop | iPhone |
|---|---|---|---|
| AI đủ nhanh | AI ≥ 10 FPS, video ≥ 15 FPS, bắt đúng tay ≥ 90% | ✅ 14.8 / 30 / 94.8% | ✅ 15.0 / 30 / 100% |
| Ổn định khi chạy lâu | 5 phút: AI 60 s cuối ≥ 10 FPS và ≥ 80% so với 60 s đầu | — | ✅ 15.0 FPS, 108% |
| Chạy cùng cuộc gọi | AI ≥ 10 FPS, bên nhận ≥ 15 FPS | ✅ 14.6 / 30 | ✅ 15 / 30 |
| Nhãn tay đúng | Nhãn handedness khớp tay thật trên camera | ✅ 99.9% (M0) | ✅ (P0, xác minh trực tiếp) |

## 4. Bảng chỉ số (mẫu chung của 3 phương án)

| Chỉ số | Desktop (Mac M2, Chrome, camera thật) | Mobile (iPhone 16 Pro Max, Safari) | Ghi chú |
|---|---|---|---|
| **Video FPS** (mục tiêu 15–30) | **30** (baseline 30); UI 60 FPS | **30** (baseline 30); UI 60 FPS | AI trong worker không làm giảm FPS video hay UI so với baseline |
| **AI Inference FPS** (mục tiêu ≥ 10) | **14.8** (target 15); 1 tay 15.0; khi đang gọi 14.6 | **15.0** (chạm target, 0% frame bị bỏ); 1 tay 15.0; khi đang gọi 15 | Inference p50: Mac 36.8–38.4 ms, iPhone **31–32 ms** (2 tay); 1 tay 26.2 / 21 ms. Trần trên Mac khoảng 16 FPS với 2 tay (A1) |
| **End-to-end latency** (camera chụp → vẽ xong overlay) | **p50 48.7 / p95 55.3 ms**; 1 tay 32.6 / 43.3; khi gọi p95 70.6 | **p50 42–44 / p95 44–54 ms**; 1 tay 25 / 44; khi gọi khoảng 55 | Đo bằng `requestVideoFrameCallback.captureTime`, **không đi qua mạng**. Landmark đến bác sĩ cộng thêm độ trễ mạng một chiều |
| **CPU / GPU** | CPU của tab: baseline **5.7%** → có AI **40–58%** (100% = 1 core). Delegate GPU (GPU tích hợp M2) **chậm hơn** delegate CPU (inference 44 vs 37 ms) | Safari không có API đo CPU. Delegate GPU (GPU tích hợp A18 Pro) **chậm hơn** delegate CPU (41 vs 31 ms, có lúc tụt 7–8 FPS) | Chọn **delegate CPU + Worker**. AI trên main thread làm UI giật (Mac: rAF 44.7 FPS so với 60, 8 long task / 438 ms) |
| **Memory** | Tab: baseline **52 MB** → có AI **64–149 MB** | Không đo được trên Safari | Hai lần chụp Task Manager trong lúc đo cho 64 MB và 149 MB |
| **Network bandwidth** | **Uplink cho AI: 0.** Landmark qua DataChannel: **20 KB/s** ở 15 FPS (439/439 gói). Video cuộc gọi khoảng 1.7 Mbps | **Uplink cho AI: 0.** DataChannel **20 KB/s** (448/448 gói). Video cuộc gọi 2.3 Mbps | Payload JSON; chuyển sang float32 nhị phân (như `VFR2` của Server-side) ước tính còn khoảng 4 KB/s |
| **Load time / bundle** | **≈ 17 MB** (wasm 9.1 + model 7.5 + JS 0.3). Lần đầu (giả lập): 8.2 s @ 20 Mbps, 18.1 s @ 9 Mbps, 101 s @ 1.6 Mbps | Lần đầu (tab Riêng tư): **Wi-Fi 3.6 s, 4G 4.9 s**. Reload: Wi-Fi 2.8 s, 4G 1.9 s. Lần chạy sau trong cùng trang: 0.1 s | Cần cache dài hạn hoặc Service Worker, và tải trước ở màn Pre-session Setup |
| **Khả năng mở rộng** | Không tốn tài nguyên server cho AI | Như desktop | Server chỉ còn signaling/TURN; không giới hạn bởi CPU server |
| **Ưu / nhược điểm** | Xem mục 7 | | |

## 5. Chi tiết thí nghiệm

### 5.1 Desktop, camera thật (Chrome 159)

| ID | Cấu hình | AI FPS | Inference p50 / p95 (ms) | E2E p50 / p95 (ms) | Đúng tay | Khác |
|---|---|---|---|---|---|---|
| M0 | Target Right, 2 tay | 14.9 | 36.8 / 37.7 | 47.9 / 53.8 | **99.9%** | Kiểm tra nhãn tay |
| M1 | `baseline` | — | — | — | — | Video 30, UI 60, 0 long task; CPU 5.7%, 52 MB |
| M2 ×3 | `ai-worker`, 2 tay, CPU | 14.9 / 14.8 / 14.8 | 36.8–38.4 / 38.1–46.1 | 43.6–49.3 / 54.5–58.3 | 98.7 / 94.8 / 87.4% | CPU 40–58%, 64–149 MB |
| M3 | 1 tay | 15.0 | 26.2 / 27.1 | 32.6 / 43.3 | 99.1% | |
| M4 | Delegate GPU | 14.9 | 44.2 / 45.7 | 53.5 / 59.8 | 100% | Chậm hơn CPU |
| M5 | `ai-worker-filter` | 14.9 | 36.5 / 37.8 | 44.0 / 54.0 | 99.3% | Filter gần như không tốn thêm |
| M6 | `ai-main` | 15.0 | 36.7 / 38.5 | 47.7 / 52.9 | 98.0% | **UI 44.7 FPS, 8 long task (438 ms)** |
| M7 | `rtc-ai-worker` + micro | 14.6 | 36.5 / 38.3 | 43.8 / 70.6 | 100% | Bên nhận 30 FPS, 0 rớt, 1.7 Mbps, DataChannel 439/439 |

### 5.2 iPhone 16 Pro Max, camera thật (Safari 26.2)

| ID | Cấu hình | AI FPS | Inference p50 / p95 (ms) | E2E p50 / p95 (ms) | Đúng tay | Khác |
|---|---|---|---|---|---|---|
| P0 | Target Right | — | — | — | ✅ | Xác minh trực tiếp |
| P1 | `baseline` | — | — | — | — | Video 30, UI 60 |
| P2 | `ai-worker`, 2 tay, CPU, Left | **15.0** | **32 / 35** | **44 / 54** | **100%** | 0% frame bị bỏ |
| P2' | như P2, Target `any` | 15.0 | 31 / 32 | 42 / 44 | 100% | |
| P3 | 1 tay | 15.0 | 21 / 23 | 25 / 44 | 95.3% | |
| P4 | Delegate GPU | 14.4 | 41 / 52 | 58 / 73 | 100% | Chậm hơn CPU, tụt 7–8 FPS ở giây 20–21 |
| P5 | `ai-worker-filter` | 15 (timeline) | — | khoảng 38 (timeline) | — | Bộ đếm tổng lỗi, xem 5.4 |
| P6 | `ai-main` | — | — | — | — | **Bỏ qua**: M6 trên Mac đã cho thấy main thread làm UI giật; cấu hình chọn là worker |
| P7 | `rtc-ai-worker` + micro (delegate GPU) | 15 (timeline) | — | khoảng 55 (timeline) | — | Bên nhận **30 FPS**, 0 rớt, 2.3 Mbps, micro 2 chiều, DataChannel 448/448, RTT p95 2 ms |
| P8 | 5 phút, 2 tay, CPU | **14.7** trung bình | — | 38–60 (không tăng dần) | — | 60 s đầu 13.8 → 60 s cuối **15.0 (108%)**; chạy pin, máy không nóng |
| L1 | Load lần đầu, Wi-Fi (tab Riêng tư) | 14.9 | | | | `init_ms` **3557** (wasm 1.6 s, model 0.7 s, JS 0.7 s) |
| L2 | Reload, Wi-Fi | 14.8 | | | | `init_ms` **2778** |
| L3 | Load lần đầu, 4G (tab Riêng tư mới) | 14.8 | | | | `init_ms` **4915** (model 2.8 s) |
| L4 | Reload, 4G | 15 (timeline) | | | | `init_ms` **1906** |

**P8 — độ ổn định:** video giữ 30 FPS suốt 300 s. Lần tụt duy nhất (7–10 FPS trong khoảng 10 s, giây 45–56) trùng lúc số tay nhận được dao động giữa 0, 1 và 2. Khả năng cao MediaPipe phải chạy lại bước dò bàn tay (palm detection). Lần tụt không lặp lại về sau, nên không phải do nhiệt.

**L1–L4 — thời gian load trên iPhone:** `init_ms` tính từ lúc tạo worker đến khi MediaPipe sẵn sàng (gồm tải và biên dịch wasm, tải model). Asset được phục vụ từ Mac qua Cloudflare quick tunnel, nên con số phụ thuộc cả mạng của máy phục vụ, không phải CDN thật. Trên mạng thật, lần đầu chỉ mất **3.6–4.9 s**, nhanh hơn nhiều so với kịch bản giả lập 9 Mbps (18 s). Reload vẫn mất 1.9–2.8 s, nhiều khả năng do Safari kiểm tra lại cache và phải biên dịch lại wasm; các lần chạy sau trong cùng trang chỉ khoảng 0.1 s. Tỉ lệ "đúng tay" ở L1–L4 thấp vì lúc đó chỉ đo load, không đưa tay tập vào khung hình.

### 5.3 Benchmark tự động (Chromium + video bài tập NHS 720p30)

| ID | Nội dung | Kết quả chính |
|---|---|---|
| A1 | Sweep độ phân giải × FPS, 2 tay | 360p/15: 13.5–15 FPS; trần khoảng 16 FPS (2 tay), khoảng 25 FPS (1 tay) |
| A2 | Chọn tay: `numHands` 2 vs 1 | 2 tay + handedness: tìm thấy tay tập ở **99.5–100%** frame; `numHands: 1` chỉ bắt tay đang nghỉ (**0%**) |
| A3 | Delegate CPU vs GPU, worker vs main (Chromium có giao diện) | Delegate GPU không tăng FPS; CPU của các tiến trình Chromium giảm từ khoảng 61% xuống 49% |
| A4 | Băng thông DataChannel | 13.8 KB/s @ 10 FPS, 19.8 KB/s @ 15 FPS |
| A5 | Load lần đầu, giả lập mạng (Chromium) | 17 MB: 0.1 s (localhost), 8.2 s (20 Mbps/40 ms), 18.1 s (9 Mbps/60 ms), 101 s (1.6 Mbps/150 ms) |

### 5.4 Lưu ý về số liệu
- **Lỗi bộ đếm trên Safari:** ở P2 lần 1, P5, P7, L4 các bộ đếm tổng bằng 0; ở P8 chỉ đếm được khoảng 30 s đầu, trong khi `timeline` 1 Hz (đếm trong cùng callback) vẫn đủ. Với các lần này, FPS lấy từ `timeline`. Kết luận dựa trên P2 (đủ số liệu) và timeline P8.
- **Long task trên Safari:** Safari không hỗ trợ `PerformanceObserver` loại `longtask`, nên chỉ số long task chỉ có trên Chrome.
- **E2E** tính từ lúc camera chụp đến lúc vẽ xong overlay trên máy bệnh nhân. Số E2E WebRTC của Server-side đo bằng `ping RTT + server AI`, nên hai cách đo không hoàn toàn tương đương.
- **WebRTC loopback** (M7/P7): máy vừa mã hóa vừa giải mã, nên đây là cận trên của tải phía bệnh nhân.

## 6. So sánh với Server-side (Issue #4) trên iPhone

| | Client-side Lightweight | Server-side (WebRTC `v6.3`) |
|---|---|---|
| AI FPS, 2 tay | **15.0** | 10.6–12.3 |
| AI FPS, 1 tay | **15.0** | 11.8 |
| E2E | **p50 42–44 / p95 44–54 ms** (capture→overlay) | avg 61–76 / p95 71–146 ms (ping+AI) |
| Uplink cho AI | **0** | 50–100 KB/s |
| Tải server mỗi bệnh nhân | **0** | khoảng 18–31% của 1 core, khoảng 56 MB |
| Skeleton Only (BRD §4.2) | ✅ ảnh không rời thiết bị | ❌ phải gửi ảnh thô |
| Lần tải đầu | ⚠️ khoảng 17 MB | Nhẹ |
| Phụ thuộc thiết bị | ⚠️ Có | Không (client nhẹ) |

## 7. Ưu / nhược điểm

**Ưu điểm**
- Đạt **15 AI FPS với 2 tay** trên cả laptop và iPhone, kể cả khi đang gọi WebRTC; ổn định 5 phút trên iPhone mà không nóng máy.
- E2E thấp và đều (p95 dưới 55 ms) vì không đi qua mạng.
- **0 tải AI trên server**: chi phí không tăng theo số bệnh nhân.
- Đáp ứng quyền riêng tư `Skeleton Only`: chỉ gửi landmark (khoảng 20 KB/s, còn tối ưu được).
- Worker giữ UI mượt (60 FPS như baseline); AI trên main thread gây giật rõ.

**Nhược điểm**
- Lần tải đầu khoảng **17 MB**: thực đo trên iPhone mất 3.6 s (Wi-Fi) và 4.9 s (4G); trên mạng yếu 1.6 Mbps (giả lập) mất khoảng 100 s → cần cache hoặc Service Worker và tải trước ở Pre-session Setup.
- Hiệu năng phụ thuộc thiết bị bệnh nhân. Mới đo trên 2 thiết bị Apple đời mới; chưa có Android hay máy yếu.
- Delegate GPU (WebGL) không nhanh hơn delegate CPU trên cả 2 thiết bị; nhận 2 tay làm inference chậm khoảng 1.4–1.5 lần so với 1 tay.
- Không đo được CPU/RAM trên Safari.

## 8. Kết luận và khuyến nghị

1. **Client-side Lightweight đạt mọi tiêu chí đặt trước trên Desktop và iPhone.** Theo điều kiện nêu ở Issue #4 (client-side đạt ≥ 10 AI FPS ổn định trên mobile), đề xuất **chọn Client-side Lightweight làm kiến trúc chính**.
2. **Cấu hình đề xuất:** Web Worker + delegate CPU (WASM), xử lý 640×360 @ 15 FPS, `numHands: 2` và chọn tay tập (Left/Right, theo bài tập được giao) qua nhãn handedness; DataChannel chỉ gửi landmark của tay tập.
3. **Server-side (`v6.3`) giữ làm dự phòng** cho thiết bị không đạt ≥ 10 AI FPS. Nên thêm bước tự kiểm tra FPS ở màn Pre-session Setup để chọn chế độ.
4. **Việc cho tuần sau:** cache/tải trước model; đổi payload landmark sang nhị phân; tái sử dụng One-Euro smoothing và bộ đếm góc 3D (Issue #4) bên trong worker; đo thêm trên Android hoặc máy yếu.
