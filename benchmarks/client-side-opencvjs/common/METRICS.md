# Định nghĩa chỉ số benchmark (dùng chung 3 phương án)

> Áp dụng cho: Client-side OpenCV.js · Client-side Lightweight · Server-side Processing.
> Code đo dùng chung: `common/metrics.js`. Phương án nào không dùng được code chung thì **bắt buộc**
> đo theo đúng định nghĩa và xuất đúng cột CSV dưới đây, để bảng tổng hợp so sánh được.

## 1. Điều kiện test chung

| Hạng mục | Quy ước |
|---|---|
| Cấu hình so sánh chính | **preset `standard`**: cạnh ngắn 480 px, 1 tay |
| 3 mẫu phụ | `standard-2tay`: 480 px, 2 tay · `light`: 240 px, 1 tay · `heavy`: 720 px, 2 tay |
| Nguồn | video mẫu chung trong `common/videos/` (cùng file cho cả 3 bên) + 1 lượt camera thật |
| Thời lượng | khởi động 5 s (không tính) → đo 30 s → nghỉ 3 s |
| Model | MediaPipe Hand Landmarker `float16/1`, tasks-vision 1.4.0 (vendor/manifest.json) |
| Lặp lại | mỗi thiết bị: 4 preset; nếu có thời gian chạy thêm bộ quét đầy đủ + soak 15 phút |

"Độ phân giải" là **cạnh ngắn của frame đưa vào xử lý** (frame dọc trên điện thoại vẫn đúng).
Camera được yêu cầu 16:9 với chiều cao = res, frame thực tế ghi ở cột `proc_size`.

## 2. Đồng hồ và mốc thời gian

- Mọi mốc dùng **epoch ms** = `performance.timeOrigin + performance.now()`. Main thread và Worker
  dùng chung đồng hồ này nên trừ cho nhau được.
- **Lúc chụp (capture)** của frame được lấy từ `requestVideoFrameCallback`:
  - `captureTime`: thời điểm camera chụp frame (Chrome, khi dùng camera). Đây là mốc tốt nhất.
  - `presentationTime`: lúc frame được đưa ra compositor. Dùng cho video file và Safari, nên số đo
    **thấp hơn thực tế** một khoảng bằng độ trễ của camera.
  - Kết quả ghi lại đồng hồ nào đã dùng (`captureClock`).
- Server-side: đồng hồ server khác máy, nên **chỉ gửi thời lượng** (compute ms) về client. `net`
  được tính phía client bằng round-trip trừ đi compute.

## 3. Công đoạn (stage), đơn vị ms/frame

| Tên | Từ → đến | Ghi chú |
|---|---|---|
| `grab` | frame có sẵn → pixel nằm trong bộ nhớ xử lý | drawImage / getImageData / createImageBitmap. Con: `grab.draw`, `grab.bitmap` |
| `pre` | tiền xử lý ảnh | OpenCV: `pre.gray`, `pre.clahe`, `pre.resize`, `pre.blur`, `pre.edge`. Server: encode JPEG/WebP |
| `infer` | gọi model → có landmark | `detectForVideo`. Server: thời gian compute trên server |
| `net` | *(server-side)* round-trip − server compute | gồm upload frame và download kết quả |
| `post` | vẽ overlay + đưa ra màn hình | con: `post.overlay`, `post.show` |
| `transfer` | chuyển dữ liệu giữa các luồng | postMessage main ↔ Worker (2 chiều) |
| **`e2e`** | **lúc chụp → frame đó hiển thị xong** | chỉ số latency chính |
| `ai_age` | lúc hiển thị − lúc chụp của frame đã sinh ra landmark đang vẽ | khác `e2e` khi AI chạy thưa hoặc bất đồng bộ |

Công đoạn con `X.y` được tự động cộng vào `X`. Mỗi stage được báo cáo theo **n, mean, p50, p95, p99, max**.
Bảng chính dùng **p50 / p95**. Percentile tính theo nearest-rank.

## 4. FPS và frame bỏ

| Chỉ số | Cách đếm |
|---|---|
| `fps_source` | số frame nguồn tạo ra, lấy hiệu `presentedFrames` (đếm đúng cả frame bị lỡ callback) |
| `fps_video` | số frame **đã xử lý xong và hiển thị** mỗi giây. Đây là "Video FPS" trong bảng |
| `fps_infer` | số lần AI suy luận xong mỗi giây. Đây là "AI Inference FPS" |
| `dropped_pct` | (frame nguồn − frame hiển thị) / frame nguồn |
| `fps_*_min` | FPS thấp nhất trong các cửa sổ 1 giây. Dùng để phát hiện giật và máy nóng bị bóp hiệu năng |
| `hand_rate` | tỷ lệ lần suy luận phát hiện ≥ 1 tay. Kiểm tra AI có thực sự thấy tay không (không thấy tay thì chi phí khác hẳn) |

FPS = tổng số đếm / thời lượng đo. Ngoài ra còn ghi chuỗi theo từng giây (`series`) để vẽ biểu đồ.

## 5. Tài nguyên

| Chỉ số | Cách đo | Hỗ trợ |
|---|---|---|
| `busy_main_pct`, `busy_worker_pct` | tổng thời gian xử lý đồng bộ của pipeline trên luồng đó / thời gian thực | mọi trình duyệt. Đây là chỉ số thay thế cho CPU, đo từ bên trong trang |
| `longtask_pct` | tổng thời lượng các long task (> 50 ms) trên main thread / thời gian thực | Chrome |
| `mem_total_mb` | `performance.measureUserAgentSpecificMemory()`: JS + WASM + Worker + DOM của tab | Chrome, cần COOP/COEP (server đã bật) |
| `mem_js_heap_mb` | `performance.memory.usedJSHeapSize` | Chrome |
| `mem_cv_heap_mb` | dung lượng bộ nhớ WASM của OpenCV (đã cấp phát, chưa chắc đã dùng hết) | mọi trình duyệt |
| `cpu_chrome_pct` | %CPU thật của cả cây tiến trình trình duyệt (100% = 1 lõi), `cpu_chrome_norm_pct` = chia cho số lõi. Do `tools/run-bench.mjs` đo qua `/proc` rồi gửi vào trang | desktop Linux chạy tự động |
| CPU % (thiết bị khác) | **công cụ ngoài**: Chrome Task Manager, `tools/cpu_sample.sh`, Safari Web Inspector Timelines | ghi tay vào `results/<thiết-bị>/manual.json` |
| `gpu_util_pct` | `nvidia-smi` utilization, **toàn GPU** (gồm cả tiến trình khác) | desktop NVIDIA chạy tự động |
| GPU % | Task Manager hệ điều hành (desktop). Mobile ghi **N/A** | |
| `bw_ai_*_KBps` | byte của kênh AI (server-side: upload frame + tải kết quả) / thời gian | client-side ≈ 0 |
| `bw_rtc_*_KBps` | byte của cuộc gọi WebRTC (loopback) lấy từ `getStats` | khi bật `webrtc` |
| `battery_drop_pct` | `navigator.getBattery()` đầu và cuối lượt đo | Chrome Android |

## 6. Thời gian tải ban đầu và bundle

- `ready_ms`: từ lúc mở trang (navigation start) đến khi pipeline sẵn sàng, gồm cả **lần suy luận đầu tiên**
  (biên dịch shader / khởi tạo graph).
- Tách thành: `opencv_ms` (= `opencv_script_ms` tải script + `opencv_wasm_init_ms` khởi tạo WASM),
  `mediapipe_ms`, `first_infer_ms`, và `worker_*` nếu có Worker.
- Bundle lấy từ Resource Timing **tại thời điểm sẵn sàng**: `transferKB` (byte thật qua mạng, đã nén
  br/gzip) và `decodedKB` (sau giải nén).
- **Tải nguội**: mở trang lần đầu, hoặc trong tab ẩn danh, hoặc sau khi xoá cache. Báo cáo ghi rõ nguội/ấm,
  dựa trên `cached` của từng file. Mạng: ghi rõ Wi-Fi hay 4G, hoặc throttle "Fast 4G" trong DevTools.
- Safari có thể trả `transferSize = 0`. Khi đó xem `encodedKB`.

## 7. Định dạng xuất

- JSONL: mỗi dòng 1 kết quả, gồm toàn bộ `config`, `device`, `summary` (stats, series, events), `load`.
- CSV: `flattenResult()` trong `metrics.js`. Các cột chuẩn đứng trước, cột riêng của từng phương án
  đứng sau (`cfg_*`, các stage con).
- Gộp và sinh bảng cho issue: `node common/report.mjs`.

## 8. Điều kiện đo (tránh làm sai số)

- Đóng DevTools và remote inspect khi đo FPS/latency. Đo CPU% ở **một lượt riêng**.
- Chỉ mở 1 tab, đóng app chạy nền. Tắt chế độ tiết kiệm pin. Giữ nguyên trạng thái sạc trong cả bộ đo.
- Màn hình luôn sáng (trang tự xin Wake Lock). Tab bị ẩn khi đang đo sẽ được ghi lỗi, và cấu hình đó không hợp lệ.
- Nghỉ 2–3 phút giữa các bộ nặng. Chạy soak sau cùng.
- Không cập nhật trình duyệt giữa chừng. Phiên bản trình duyệt được tự ghi vào kết quả.

## Đối chiếu với bản server-side đã merge (`web-dev-tech/benchmarks/server-side-processing`, v6.3)

Hai bản đo cùng tên chỉ số nhưng định nghĩa khác nhau ở các điểm sau. Khi đặt cạnh nhau phải ghi chú.

| Chỉ số | Bản này (client-side) | Bản server-side | Ghi chú khi so sánh |
|---|---|---|---|
| Video FPS | frame camera đã **xử lý xong và hiển thị** / giây (≤ fps camera) | số lần vẽ lại canvas theo `requestAnimationFrame` (≈ tần số quét màn hình, thường 60) | không so trực tiếp |
| E2E | **lúc chụp → frame đó hiển thị xong** (gồm grab, xử lý, AI, vẽ) | WebSocket: sau khi nén xong → nhận kết quả (không gồm chụp/nén/vẽ). WebRTC: ping DataChannel + thời gian server | bản này chặt hơn; đặt cạnh được thì dùng dòng "pre + infer" ↔ "Server total" |
| AI FPS | số lần suy luận xong / giây, nguồn 30 fps không giới hạn | số kết quả nhận / giây, thường giới hạn `targetFps` 15 | AI FPS server-side ≤ 15 là trần cấu hình |
| CPU / RAM | phía **client** (tiến trình trình duyệt, GPU, bộ nhớ tab) | phía **server** (psutil) + JS heap client (chỉ Chrome) | ghi rõ client hay server |
| Băng thông | AI = 0; cuộc gọi đo riêng | uplink frame + downlink kết quả | |
| Percentile | nearest-rank | nearest-rank | giống nhau |

