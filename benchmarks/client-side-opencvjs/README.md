# Báo cáo benchmark AI pipeline trên trình duyệt

Thời gian đo: 2026-12-21 · Lập báo cáo: 2026-12-21 · Số lượt đo: 75

Cài đặt, chạy bench và đo lại: [HUONG_DAN.md](HUONG_DAN.md) · Định nghĩa chỉ số: [common/METRICS.md](common/METRICS.md) · Tham chiếu: [BRD v1.2 §4.2](../../docs/project-14/BRD.md#42-ai-pipeline), [Issue #3](https://github.com/acmi-hust/web-dev-tech/issues/3)

## Phương án `client-opencvjs`

### Phạm vi

Đo hiệu năng phương án **Client-side OpenCV.js** (BRD v1.2 §4.2): MediaPipe Hand Landmarker (21 điểm) chạy cùng OpenCV.js hoàn toàn trong trình duyệt, không gửi hình lên server. Báo cáo chỉ trình bày số đo, không đối chiếu ngưỡng đạt/không đạt.

### Pipeline đo

Cấu hình mặc định, thực thi tuần tự trên main thread cho mỗi frame:

| # | Bước | Kích thước ảnh |
|---|---|---|
| 1 | Lấy frame: `drawImage` vào canvas, `getImageData`, chép vào `cv.Mat` | đầy đủ |
| 2 | CLAHE trên kênh L của không gian Lab (clip 2.5, lưới 8×8) | đầy đủ |
| 3 | Resize `INTER_AREA` cho đầu vào AI | đầy đủ → ½ |
| 4 | Gaussian blur 5×5 | ½ |
| 5 | MediaPipe `HandLandmarker.detectForVideo` (delegate GPU) | ½ |
| 6 | Canny (60/140), cộng biên lên ảnh hiển thị | đầy đủ |
| 7 | Vẽ khung xương bằng OpenCV, `putImageData` ra canvas hiển thị | đầy đủ |

Tham số CLAHE và Canny giống bản Server-side Processing trên repo. Các bước 2, 4 và 6 không bắt buộc với MediaPipe; chúng có mặt để đo chi phí của OpenCV.js khi xử lý ảnh trên trình duyệt.

### Môi trường đo

| Thiết bị | Phần cứng | Hệ điều hành · trình duyệt | GPU (WebGL) | Cách chạy | Số lượt đo |
|---|---|---|---|---|---|
| iPhone XS Max | Apple A12 Bionic, RAM 4 GB (ra mắt 2018) | iOS 18.4.1 · Safari 18.4 | Apple GPU | Thủ công, camera trước | 4 |
| Laptop — GPU rời | Intel Core i9-14900HX (24 nhân / 32 luồng), RAM 32 GB, NVIDIA GeForce RTX 5070 Laptop GPU | Ubuntu 24.04 · Chrome 151 (headless) | NVIDIA GeForce RTX 5070 Laptop GPU | Tự động (Puppeteer), video mẫu | 36 |
| Laptop — GPU tích hợp | Cùng máy trên; trình duyệt dùng GPU Intel tích hợp (Raptor Lake-S) qua ANGLE/OpenGL | Ubuntu 24.04 · Chrome 151 (headless) | Intel iGPU | Tự động (Puppeteer), video mẫu | 35 |

Phần mềm: OpenCV.js @techstark/opencv-js 4.10.0-release.1 · MediaPipe tasks-vision 1.4.0, mô hình `hand_landmarker.task` (float16).

Mỗi cấu hình: khởi động 5 s, đo 30 s, nghỉ 3 s giữa hai cấu hình. Nguồn chính cho bảng so sánh: `hand_1tay_mudra.mp4`; thiết bị không có lượt đo bằng nguồn này dùng lượt đo camera (đánh dấu "camera" ở tiêu đề cột).

| Cấu hình | Độ phân giải xử lý (cạnh ngắn) | Số tay tối đa |
|---|---|---|
| `light` | 240p | 1 |
| `standard` | 480p | 1 |
| `standard-2tay` | 480p | 2 |
| `heavy` | 720p | 2 |

Định nghĩa chỉ số (chi tiết: `common/METRICS.md`):

- **Video FPS**: số frame đã xử lý xong và hiển thị trong một giây. "min" là giá trị thấp nhất theo từng cửa sổ 1 giây.
- **AI inference FPS**: số lần MediaPipe trả kết quả trong một giây.
- **Độ trễ end-to-end**: từ thời điểm frame được chụp (`captureTime` của `requestVideoFrameCallback`) đến khi frame đó, kèm kết quả AI, được vẽ xong. Percentile theo phương pháp nearest-rank.
- **Thời gian xử lý**: `grab` lấy frame, `pre` tiền xử lý OpenCV, `infer` suy luận MediaPipe, `post` vẽ và hiển thị; giá trị p50.
- **CPU**: "main thread bận" là tỉ lệ thời gian main thread chạy pipeline; "CPU Chrome" đo từ ngoài trình duyệt qua `/proc` (chỉ có ở lượt chạy tự động). **GPU**: `nvidia-smi`, chỉ có với GPU NVIDIA.
- **Bộ nhớ**: "toàn tab" từ `performance.measureUserAgentSpecificMemory()` (cần cross-origin isolation, chỉ Chromium); "OpenCV heap" là heap WASM của OpenCV.js.
- **Tải ban đầu**: từ lúc mở trang đến khi pipeline sẵn sàng, lần tải không có cache.

### Kết quả theo cấu hình

#### `standard`: 480p, 1 tay (cấu hình so sánh chính)

| Chỉ số | iPhone XS Max<br><sub>480x854 · camera</sub> | Laptop — GPU rời<br><sub>854x480</sub> | Laptop — GPU tích hợp<br><sub>854x480</sub> |
|---|---|---|---|
| Video FPS: trung bình (min theo giây) | 13.3 (12.8) | 29.8 (28.2) | 21.6 (19.6) |
| AI inference FPS: trung bình (min theo giây) | 13.3 (12.8) | 29.8 (28.2) | 21.6 (19.6) |
| Độ trễ end-to-end p50 / p95 (ms) | 134 / 154 | 39 / 59 | 62 / 78 |
| Thời gian xử lý mỗi frame, p50 (ms) | grab 6.7 · pre 27.3 · infer 39.2 · post 0.2<br>pre + infer: 66.5 | grab 6.9 · pre 13.7 · infer 6.5 · post 0.2<br>pre + infer: 20.2 | grab 8.1 · pre 16.2 · infer 19.5 · post 0.2<br>pre + infer: 35.6 |
| CPU / GPU | main thread bận 98%<br>GPU: không đo | main thread bận 88%<br>long task 0%<br>CPU Chrome 116% (100% = 1 luồng; 3.6% của 32 luồng)<br>GPU 22%, max 26% (nvidia-smi) | main thread bận 99%<br>long task 26%<br>CPU Chrome 86% (100% = 1 luồng; 2.7% của 32 luồng)<br>GPU: không đo |
| Bộ nhớ | toàn tab: không có API<br>OpenCV heap 128 MB | toàn tab 205 MB<br>JS heap max 102 MB<br>OpenCV heap 128 MB | toàn tab 209 MB<br>JS heap max 119 MB<br>OpenCV heap 128 MB |
| Băng thông mạng | AI: 0 (xử lý cục bộ) | AI: 0 (xử lý cục bộ) | AI: 0 (xử lý cục bộ) |
| Tải ban đầu / dung lượng | 11715 ms (không cache)<br>tải 11.4 MB, giải nén 31.9 MB<br>OpenCV 814 ms · MediaPipe 1064 ms · suy luận đầu tiên 10434 ms | 2373 ms (không cache)<br>tải 11.4 MB, giải nén 31.9 MB<br>OpenCV 372 ms · MediaPipe 742 ms · suy luận đầu tiên 972 ms | 771 ms (không cache)<br>tải 11.4 MB, giải nén 31.9 MB<br>OpenCV 341 ms · MediaPipe 420 ms · suy luận đầu tiên 230 ms |
| Ghi chú | bước lâu nhất: infer 39.2 ms | bước lâu nhất: pre 13.7 ms | bước lâu nhất: infer 19.5 ms; frame bị bỏ 28% |

#### `standard-2tay`: 480p, 2 tay

| Chỉ số | iPhone XS Max<br><sub>480x854 · camera</sub> | Laptop — GPU rời<br><sub>854x480</sub> | Laptop — GPU tích hợp<br><sub>854x480</sub> |
|---|---|---|---|
| Video FPS: trung bình (min theo giây) | 9.4 (8.6) | 27.9 (25.8) | 13.7 (10.3) |
| AI inference FPS: trung bình (min theo giây) | 9.4 (8.6) | 27.9 (25.8) | 13.7 (10.3) |
| Độ trễ end-to-end p50 / p95 (ms) | 200 / 228 | 48 / 68 | 85 / 118 |
| Thời gian xử lý mỗi frame, p50 (ms) | grab 7.1 · pre 30.3 · infer 70.0 · post 0.3<br>pre + infer: 100.2 | grab 6.1 · pre 13.9 · infer 12.2 · post 0.2<br>pre + infer: 26.1 | grab 9.9 · pre 22.5 · infer 36.1 · post 0.3<br>pre + infer: 58.6 |
| CPU / GPU | main thread bận 98%<br>GPU: không đo | main thread bận 95%<br>long task 2%<br>CPU Chrome 117% (100% = 1 luồng; 3.6% của 32 luồng)<br>GPU 23%, max 40% (nvidia-smi) | main thread bận 99%<br>long task 98%<br>CPU Chrome 93% (100% = 1 luồng; 2.9% của 32 luồng)<br>GPU: không đo |
| Bộ nhớ | toàn tab: không có API<br>OpenCV heap 128 MB | toàn tab 211 MB<br>JS heap max 131 MB<br>OpenCV heap 128 MB | toàn tab 209 MB<br>JS heap max 110 MB<br>OpenCV heap 128 MB |
| Băng thông mạng | AI: 0 (xử lý cục bộ) | AI: 0 (xử lý cục bộ) | AI: 0 (xử lý cục bộ) |
| Tải ban đầu / dung lượng | 11715 ms (không cache)<br>tải 11.4 MB, giải nén 31.9 MB<br>OpenCV 814 ms · MediaPipe 1064 ms · suy luận đầu tiên 10434 ms | 2373 ms (không cache)<br>tải 11.4 MB, giải nén 31.9 MB<br>OpenCV 372 ms · MediaPipe 742 ms · suy luận đầu tiên 972 ms | 771 ms (không cache)<br>tải 11.4 MB, giải nén 31.9 MB<br>OpenCV 341 ms · MediaPipe 420 ms · suy luận đầu tiên 230 ms |
| Ghi chú | bước lâu nhất: infer 70.0 ms | bước lâu nhất: pre 13.9 ms | bước lâu nhất: infer 36.1 ms; frame bị bỏ 54% |

#### `light`: 240p, 1 tay

| Chỉ số | iPhone XS Max<br><sub>240x426 · camera</sub> | Laptop — GPU rời<br><sub>426x240</sub> | Laptop — GPU tích hợp<br><sub>426x240</sub> |
|---|---|---|---|
| Video FPS: trung bình (min theo giây) | 18.2 (15.9) | 29.9 (28.3) | 22.2 (20.0) |
| AI inference FPS: trung bình (min theo giây) | 18.2 (15.9) | 29.9 (28.3) | 22.2 (20.0) |
| Độ trễ end-to-end p50 / p95 (ms) | 94 / 120 | 32 / 57 | 61 / 77 |
| Thời gian xử lý mỗi frame, p50 (ms) | grab 3.5 · pre 10.6 · infer 37.7 · post 0.2<br>pre + infer: 48.3 | grab 7.2 · pre 7.0 · infer 7.1 · post 0.1<br>pre + infer: 14.2 | grab 10.7 · pre 11.2 · infer 21.1 · post 0.3<br>pre + infer: 32.3 |
| CPU / GPU | main thread bận 97%<br>GPU: không đo | main thread bận 71%<br>long task 1%<br>CPU Chrome 108% (100% = 1 luồng; 3.4% của 32 luồng)<br>GPU 19%, max 27% (nvidia-smi) | main thread bận 98%<br>long task 34%<br>CPU Chrome 103% (100% = 1 luồng; 3.2% của 32 luồng)<br>GPU: không đo |
| Bộ nhớ | toàn tab: không có API<br>OpenCV heap 128 MB | toàn tab 202 MB<br>JS heap max 94 MB<br>OpenCV heap 128 MB | toàn tab 203 MB<br>JS heap max 113 MB<br>OpenCV heap 128 MB |
| Băng thông mạng | AI: 0 (xử lý cục bộ) | AI: 0 (xử lý cục bộ) | AI: 0 (xử lý cục bộ) |
| Tải ban đầu / dung lượng | 11715 ms (không cache)<br>tải 11.4 MB, giải nén 31.9 MB<br>OpenCV 814 ms · MediaPipe 1064 ms · suy luận đầu tiên 10434 ms | 2373 ms (không cache)<br>tải 11.4 MB, giải nén 31.9 MB<br>OpenCV 372 ms · MediaPipe 742 ms · suy luận đầu tiên 972 ms | 771 ms (không cache)<br>tải 11.4 MB, giải nén 31.9 MB<br>OpenCV 341 ms · MediaPipe 420 ms · suy luận đầu tiên 230 ms |
| Ghi chú | bước lâu nhất: infer 37.7 ms | bước lâu nhất: grab 7.2 ms | bước lâu nhất: infer 21.1 ms; frame bị bỏ 26% |

#### `heavy`: 720p, 2 tay

| Chỉ số | iPhone XS Max<br><sub>720x1280 · camera</sub> | Laptop — GPU rời<br><sub>1280x720</sub> | Laptop — GPU tích hợp<br><sub>1280x720</sub> |
|---|---|---|---|
| Video FPS: trung bình (min theo giây) | 7.1 (6.4) | 20.2 (18.4) | 12.2 (10.5) |
| AI inference FPS: trung bình (min theo giây) | 7.1 (6.4) | 20.2 (18.4) | 12.2 (10.5) |
| Độ trễ end-to-end p50 / p95 (ms) | 265 / 300 | 66 / 85 | 97 / 120 |
| Thời gian xử lý mỗi frame, p50 (ms) | grab 13.1 · pre 59.3 · infer 67.1 · post 0.8<br>pre + infer: 126.4 | grab 7.4 · pre 26.6 · infer 13.4 · post 0.3<br>pre + infer: 40.0 | grab 8.2 · pre 33.7 · infer 36.0 · post 0.3<br>pre + infer: 69.6 |
| CPU / GPU | main thread bận 98%<br>GPU: không đo | main thread bận 99%<br>long task 48%<br>CPU Chrome 118% (100% = 1 luồng; 3.7% của 32 luồng)<br>GPU 19%, max 33% (nvidia-smi) | main thread bận 99%<br>long task 99%<br>CPU Chrome 87% (100% = 1 luồng; 2.7% của 32 luồng)<br>GPU: không đo |
| Bộ nhớ | toàn tab: không có API<br>OpenCV heap 128 MB | toàn tab 222 MB<br>JS heap max 185 MB<br>OpenCV heap 128 MB | toàn tab 218 MB<br>JS heap max 132 MB<br>OpenCV heap 128 MB |
| Băng thông mạng | AI: 0 (xử lý cục bộ) | AI: 0 (xử lý cục bộ) | AI: 0 (xử lý cục bộ) |
| Tải ban đầu / dung lượng | 11715 ms (không cache)<br>tải 11.4 MB, giải nén 31.9 MB<br>OpenCV 814 ms · MediaPipe 1064 ms · suy luận đầu tiên 10434 ms | 2373 ms (không cache)<br>tải 11.4 MB, giải nén 31.9 MB<br>OpenCV 372 ms · MediaPipe 742 ms · suy luận đầu tiên 972 ms | 771 ms (không cache)<br>tải 11.4 MB, giải nén 31.9 MB<br>OpenCV 341 ms · MediaPipe 420 ms · suy luận đầu tiên 230 ms |
| Ghi chú | bước lâu nhất: infer 67.1 ms | bước lâu nhất: pre 26.6 ms; frame bị bỏ 33% | bước lâu nhất: infer 36.0 ms; frame bị bỏ 59% |

### Phân rã thời gian xử lý mỗi frame

Thời gian từng bước của pipeline mặc định (ms, p50); trong ngoặc là tỉ trọng trên tổng các bước. Cột "Ảnh" cho biết bước chạy trên ảnh kích thước đầy đủ hay ảnh thu nhỏ ½ đưa vào AI.

#### `standard`: 480p, 1 tay

| Bước | Ảnh | iPhone XS Max<br><sub>480x854 · camera</sub> | Laptop — GPU rời<br><sub>854x480</sub> | Laptop — GPU tích hợp<br><sub>854x480</sub> |
|---|---|---|---|---|
| Lấy frame (drawImage, getImageData → Mat) <sub>`grab.draw`</sub> | đầy đủ | 6.7 <sub>(9%)</sub> | 6.9 <sub>(26%)</sub> | 8.1 <sub>(19%)</sub> |
| CLAHE (RGBA → Lab, cân bằng kênh L, Lab → RGBA) <sub>`pre.clahe`</sub> | đầy đủ | 13.4 <sub>(18%)</sub> | 7.3 <sub>(27%)</sub> | 7.3 <sub>(17%)</sub> |
| Resize cho đầu vào AI <sub>`pre.resize`</sub> | đầy đủ → ½ | 4.7 <sub>(6%)</sub> | 2.0 <sub>(7%)</sub> | 1.9 <sub>(4%)</sub> |
| Gaussian blur <sub>`pre.blur`</sub> | ½ | 1.4 <sub>(2%)</sub> | 0.7 <sub>(3%)</sub> | 0.7 <sub>(2%)</sub> |
| MediaPipe HandLandmarker (gồm Mat → ImageData) <sub>`infer`</sub> | ½ | 39.2 <sub>(53%)</sub> | 6.5 <sub>(24%)</sub> | 19.5 <sub>(44%)</sub> |
| Canny, cộng biên lên ảnh hiển thị <sub>`pre.edge`</sub> | đầy đủ | 7.8 <sub>(11%)</sub> | 3.5 <sub>(13%)</sub> | 6.1 <sub>(14%)</sub> |
| Vẽ khung xương <sub>`post.overlay`</sub> | đầy đủ | 0.1 <sub>(0%)</sub> | 0.1 <sub>(0%)</sub> | 0.1 <sub>(0%)</sub> |
| putImageData ra canvas hiển thị <sub>`post.show`</sub> | đầy đủ | 0.1 <sub>(0%)</sub> | 0.1 <sub>(0%)</sub> | 0.2 <sub>(0%)</sub> |
| **Tổng** | | **73.5** | **27.1** | **43.8** |
| FPS tối đa theo thời gian xử lý (1000 / tổng) | | 13.6 | 36.9 | 22.8 |
| Video FPS đo được | | 13.3 | 29.8 | 21.6 |

<details><summary><code>standard-2tay</code>: 480p, 2 tay</summary>

| Bước | Ảnh | iPhone XS Max<br><sub>480x854 · camera</sub> | Laptop — GPU rời<br><sub>854x480</sub> | Laptop — GPU tích hợp<br><sub>854x480</sub> |
|---|---|---|---|---|
| Lấy frame (drawImage, getImageData → Mat) <sub>`grab.draw`</sub> | đầy đủ | 7.1 <sub>(7%)</sub> | 6.1 <sub>(19%)</sub> | 9.9 <sub>(14%)</sub> |
| CLAHE (RGBA → Lab, cân bằng kênh L, Lab → RGBA) <sub>`pre.clahe`</sub> | đầy đủ | 14.3 <sub>(13%)</sub> | 7.4 <sub>(23%)</sub> | 8.1 <sub>(12%)</sub> |
| Resize cho đầu vào AI <sub>`pre.resize`</sub> | đầy đủ → ½ | 4.7 <sub>(4%)</sub> | 2.0 <sub>(6%)</sub> | 1.9 <sub>(3%)</sub> |
| Gaussian blur <sub>`pre.blur`</sub> | ½ | 1.5 <sub>(1%)</sub> | 0.7 <sub>(2%)</sub> | 0.7 <sub>(1%)</sub> |
| MediaPipe HandLandmarker (gồm Mat → ImageData) <sub>`infer`</sub> | ½ | 70.0 <sub>(65%)</sub> | 12.2 <sub>(38%)</sub> | 36.1 <sub>(53%)</sub> |
| Canny, cộng biên lên ảnh hiển thị <sub>`pre.edge`</sub> | đầy đủ | 9.8 <sub>(9%)</sub> | 3.6 <sub>(11%)</sub> | 11.4 <sub>(17%)</sub> |
| Vẽ khung xương <sub>`post.overlay`</sub> | đầy đủ | 0.1 <sub>(0%)</sub> | 0.1 <sub>(0%)</sub> | 0.1 <sub>(0%)</sub> |
| putImageData ra canvas hiển thị <sub>`post.show`</sub> | đầy đủ | 0.1 <sub>(0%)</sub> | 0.1 <sub>(0%)</sub> | 0.2 <sub>(0%)</sub> |
| **Tổng** | | **107.5** | **32.2** | **68.4** |
| FPS tối đa theo thời gian xử lý (1000 / tổng) | | 9.3 | 31.1 | 14.6 |
| Video FPS đo được | | 9.4 | 27.9 | 13.7 |

</details>

<details><summary><code>light</code>: 240p, 1 tay</summary>

| Bước | Ảnh | iPhone XS Max<br><sub>240x426 · camera</sub> | Laptop — GPU rời<br><sub>426x240</sub> | Laptop — GPU tích hợp<br><sub>426x240</sub> |
|---|---|---|---|---|
| Lấy frame (drawImage, getImageData → Mat) <sub>`grab.draw`</sub> | đầy đủ | 3.5 <sub>(7%)</sub> | 7.2 <sub>(34%)</sub> | 10.7 <sub>(25%)</sub> |
| CLAHE (RGBA → Lab, cân bằng kênh L, Lab → RGBA) <sub>`pre.clahe`</sub> | đầy đủ | 5.0 <sub>(10%)</sub> | 3.8 <sub>(18%)</sub> | 4.9 <sub>(11%)</sub> |
| Resize cho đầu vào AI <sub>`pre.resize`</sub> | đầy đủ → ½ | 1.7 <sub>(3%)</sub> | 0.9 <sub>(4%)</sub> | 1.0 <sub>(2%)</sub> |
| Gaussian blur <sub>`pre.blur`</sub> | ½ | 0.5 <sub>(1%)</sub> | 0.3 <sub>(2%)</sub> | 0.3 <sub>(1%)</sub> |
| MediaPipe HandLandmarker (gồm Mat → ImageData) <sub>`infer`</sub> | ½ | 37.7 <sub>(73%)</sub> | 7.1 <sub>(34%)</sub> | 21.1 <sub>(49%)</sub> |
| Canny, cộng biên lên ảnh hiển thị <sub>`pre.edge`</sub> | đầy đủ | 3.1 <sub>(6%)</sub> | 1.8 <sub>(9%)</sub> | 4.9 <sub>(11%)</sub> |
| Vẽ khung xương <sub>`post.overlay`</sub> | đầy đủ | 0.1 <sub>(0%)</sub> | 0.1 <sub>(0%)</sub> | 0.2 <sub>(0%)</sub> |
| putImageData ra canvas hiển thị <sub>`post.show`</sub> | đầy đủ | 0.1 <sub>(0%)</sub> | 0.1 <sub>(0%)</sub> | 0.1 <sub>(0%)</sub> |
| **Tổng** | | **51.8** | **21.3** | **43.2** |
| FPS tối đa theo thời gian xử lý (1000 / tổng) | | 19.3 | 47.0 | 23.2 |
| Video FPS đo được | | 18.2 | 29.9 | 22.2 |

</details>

<details><summary><code>heavy</code>: 720p, 2 tay</summary>

| Bước | Ảnh | iPhone XS Max<br><sub>720x1280 · camera</sub> | Laptop — GPU rời<br><sub>1280x720</sub> | Laptop — GPU tích hợp<br><sub>1280x720</sub> |
|---|---|---|---|---|
| Lấy frame (drawImage, getImageData → Mat) <sub>`grab.draw`</sub> | đầy đủ | 13.1 <sub>(9%)</sub> | 7.4 <sub>(16%)</sub> | 8.2 <sub>(11%)</sub> |
| CLAHE (RGBA → Lab, cân bằng kênh L, Lab → RGBA) <sub>`pre.clahe`</sub> | đầy đủ | 33.6 <sub>(24%)</sub> | 16.5 <sub>(35%)</sub> | 15.8 <sub>(20%)</sub> |
| Resize cho đầu vào AI <sub>`pre.resize`</sub> | đầy đủ → ½ | 1.2 <sub>(1%)</sub> | 0.7 <sub>(1%)</sub> | 0.7 <sub>(1%)</sub> |
| Gaussian blur <sub>`pre.blur`</sub> | ½ | 3.7 <sub>(3%)</sub> | 1.7 <sub>(4%)</sub> | 1.6 <sub>(2%)</sub> |
| MediaPipe HandLandmarker (gồm Mat → ImageData) <sub>`infer`</sub> | ½ | 67.1 <sub>(48%)</sub> | 13.4 <sub>(28%)</sub> | 36.0 <sub>(46%)</sub> |
| Canny, cộng biên lên ảnh hiển thị <sub>`pre.edge`</sub> | đầy đủ | 21.2 <sub>(15%)</sub> | 7.5 <sub>(16%)</sub> | 15.1 <sub>(19%)</sub> |
| Vẽ khung xương <sub>`post.overlay`</sub> | đầy đủ | 0.1 <sub>(0%)</sub> | 0.1 <sub>(0%)</sub> | 0.1 <sub>(0%)</sub> |
| putImageData ra canvas hiển thị <sub>`post.show`</sub> | đầy đủ | 0.6 <sub>(0%)</sub> | 0.3 <sub>(1%)</sub> | 0.3 <sub>(0%)</sub> |
| **Tổng** | | **140.7** | **47.5** | **77.6** |
| FPS tối đa theo thời gian xử lý (1000 / tổng) | | 7.1 | 21.0 | 12.9 |
| Video FPS đo được | | 7.1 | 20.2 | 12.2 |

</details>

### Chi phí riêng của từng thao tác OpenCV

Mỗi dòng là một lượt đo độc lập ở 480p, 1 tay, main thread, chỉ bật thao tác ghi ở cột đầu. Giá trị trong ô: Video FPS · thời gian của thao tác (ms, p50) · thời gian suy luận (ms, p50). Khi không bật resize, blur và suy luận chạy trên ảnh kích thước đầy đủ, nên thời gian blur lớn hơn ở bảng phân rã.

| Cấu hình | Laptop — GPU rời | Laptop — GPU tích hợp |
|---|---|---|
| Không dùng OpenCV (MediaPipe + Canvas 2D) <sub>`extra:baseline-khong-opencv`</sub> | 30.0 · – · 14.6 | 29.9 · – · 22.9 |
| OpenCV, không lọc (chỉ lấy và hiển thị frame) <sub>`sweep:ops=none`</sub> | 29.9 · – · 9.6 | 26.6 · – · 19.6 |
| Chỉ chuyển xám <sub>`sweep:ops=gray`</sub> | 29.9 · 1.0 · 8.8 | 21.9 · 1.3 · 25.0 |
| Chỉ resize <sub>`sweep:ops=resize`</sub> | 30.0 · 3.5 · 7.4 | 25.1 · 3.9 · 18.4 |
| Chỉ blur <sub>`sweep:ops=blur`</sub> | 29.9 · 4.4 · 7.7 | 23.0 · 5.2 · 20.4 |
| Chỉ Canny <sub>`sweep:ops=edge`</sub> | 29.3 · 4.9 · 8.7 | 24.6 · 8.1 · 18.1 |
| Chỉ CLAHE <sub>`sweep:ops=clahe`</sub> | 29.9 · 7.8 · 7.3 | 21.8 · 9.5 · 20.2 |
| Đầy đủ (resize + CLAHE + blur + Canny) <sub>`sweep:base`</sub> | 29.9 · pre 14.2 · 6.3 | 21.3 · pre 16.4 · 20.2 |

### Độ ổn định khi chạy liên tục

Trung bình phút đầu → trung bình phút cuối.

| Thiết bị | Cấu hình | Video FPS | E2E p50 (ms) | JS heap (MB) | Pin |
|---|---|---|---|---|---|
| Laptop — GPU rời | 15 phút · 1280x720 · 2 tay | 20.8 → 19.0 | 64 → 69 | 118 → 99 | đang sạc |

### Kết quả theo nguồn hình

Giá trị trong ô: Video FPS / AI FPS · E2E p95 · tỉ lệ lần suy luận phát hiện được tay.

| Nguồn | Cấu hình | iPhone XS Max | Laptop — GPU rời | Laptop — GPU tích hợp |
|---|---|---|---|---|
| camera | light | 18.2 / 18.2 · 120 ms · 90% | – | – |
| camera | standard | 13.3 / 13.3 · 154 ms · 97% | – | – |
| camera | standard-2tay | 9.4 / 9.4 · 228 ms · 85% | – | – |
| camera | heavy | 7.1 / 7.1 · 300 ms · 93% | – | – |
| hand_1tay_mudra.mp4 | light | – | 29.9 / 29.9 · 57 ms · 100% | 22.2 / 22.2 · 77 ms · 100% |
| hand_1tay_mudra.mp4 | standard | – | 29.8 / 29.8 · 59 ms · 100% | 21.6 / 21.6 · 78 ms · 100% |
| hand_1tay_mudra.mp4 | standard-2tay | – | 27.9 / 27.9 · 68 ms · 100% | 13.7 / 13.7 · 118 ms · 100% |
| hand_1tay_mudra.mp4 | heavy | – | 20.2 / 20.2 · 85 ms · 100% | 12.2 / 12.2 · 120 ms · 100% |
| hand_2tay_dem_ngon.mp4 | light | – | 29.8 / 29.8 · 56 ms · 100% | 22.4 / 22.4 · 78 ms · 100% |
| hand_2tay_dem_ngon.mp4 | standard | – | 29.8 / 29.8 · 59 ms · 100% | 20.2 / 20.2 · 82 ms · 100% |
| hand_2tay_dem_ngon.mp4 | standard-2tay | – | 28.2 / 28.2 · 67 ms · 100% | 12.9 / 12.9 · 116 ms · 100% |
| hand_2tay_dem_ngon.mp4 | heavy | – | 18.0 / 18.0 · 86 ms · 100% | 10.9 / 10.9 · 123 ms · 100% |
| hand_2tay_rua_tay.mp4 | light | – | 29.6 / 29.6 · 58 ms · 64% | 20.9 / 20.9 · 86 ms · 60% |
| hand_2tay_rua_tay.mp4 | standard | – | 29.8 / 29.8 · 58 ms · 66% | 20.6 / 20.6 · 83 ms · 63% |
| hand_2tay_rua_tay.mp4 | standard-2tay | – | 28.9 / 28.9 · 65 ms · 64% | 16.6 / 16.6 · 111 ms · 57% |
| hand_2tay_rua_tay.mp4 | heavy | – | 20.2 / 20.2 · 85 ms · 61% | 13.9 / 13.9 · 116 ms · 54% |
| hand_2tay_thieu_sang.mp4 | light | – | 29.8 / 29.8 · 53 ms · 100% | 23.4 / 23.4 · 77 ms · 100% |
| hand_2tay_thieu_sang.mp4 | standard | – | 29.7 / 29.7 · 60 ms · 100% | 20.3 / 20.3 · 82 ms · 100% |
| hand_2tay_thieu_sang.mp4 | standard-2tay | – | 27.8 / 27.8 · 68 ms · 100% | 12.9 / 12.9 · 115 ms · 100% |
| hand_2tay_thieu_sang.mp4 | heavy | – | 18.0 / 18.0 · 87 ms · 100% | 10.7 / 10.7 · 124 ms · 100% |

### Hạn chế của phép đo

- Hai cấu hình desktop chạy trên cùng một laptop, Chrome headless điều khiển bằng Puppeteer. Cấu hình "GPU tích hợp" chỉ đổi GPU mà trình duyệt dùng; CPU giữ nguyên.
- Trên GPU tích hợp, CPU và GPU dùng chung bộ nhớ và giới hạn công suất, nên số đo dao động giữa các lượt nhiều hơn trên GPU rời.
- Mỗi cấu hình được đo một lượt 30 giây (sau 5 giây khởi động); chưa lặp lại để tính độ lệch giữa các lượt.
- OpenCV.js dùng bản build `@techstark/opencv-js` không có WASM SIMD, heap cố định 128 MB.
- Video mẫu là bộ tạm lấy từ Wikimedia Commons (`common/videos/SOURCES.md`); `hand_2tay_thieu_sang.mp4` là bản làm tối nhân tạo của `hand_2tay_dem_ngon.mp4`. Tỉ lệ phát hiện tay chỉ có giá trị tham khảo vì bối cảnh quay khác ứng dụng thật.
- iPhone XS Max: đo bằng camera trước thay cho `hand_1tay_mudra.mp4`. Nội dung hình (tay, nền, ánh sáng, khung dọc) khác video mẫu; số pixel xử lý tương đương.
- iPhone XS Max: trình duyệt không cung cấp API đo bộ nhớ toàn tab; CPU và GPU không đo được từ bên ngoài.
- iPhone XS Max: chưa chạy bộ quét, nên không có số ở mục chi phí riêng của từng thao tác.

### Phụ lục A. Toàn bộ cấu hình đã đo

Thời gian tính bằng ms, giá trị p50.

#### iPhone XS Max

| cấu hình | nguồn | ảnh xử lý | Video FPS | AI FPS | E2E p50/p95 | grab | pre | infer | post | transfer | main % | worker % | CPU % | RAM tab (MB) | bỏ frame % | có tay % |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| preset:light | camera | 240x426 | 18.2 | 18.2 | 94/120 | 3.5 | 10.6 | 37.7 | 0.2 | – | 97 | – | – | – | 6 | 90 |
| preset:standard | camera | 480x854 | 13.3 | 13.3 | 134/154 | 6.7 | 27.3 | 39.2 | 0.2 | – | 98 | – | – | – | 3 | 97 |
| preset:standard-2tay | camera | 480x854 | 9.4 | 9.4 | 200/228 | 7.1 | 30.3 | 70.0 | 0.3 | – | 98 | – | – | – | 1 | 85 |
| preset:heavy | camera | 720x1280 | 7.1 | 7.1 | 265/300 | 13.1 | 59.3 | 67.1 | 0.8 | – | 98 | – | – | – | 11 | 93 |

#### Laptop — GPU rời

| cấu hình | nguồn | ảnh xử lý | Video FPS | AI FPS | E2E p50/p95 | grab | pre | infer | post | transfer | main % | worker % | CPU % | RAM tab (MB) | bỏ frame % | có tay % |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| preset:light | hand_1tay_mudra.mp4 | 426x240 | 29.9 | 29.9 | 32/57 | 7.2 | 7.0 | 7.1 | 0.1 | – | 71 | – | 108 | 202 | 1 | 100 |
| preset:standard | hand_1tay_mudra.mp4 | 854x480 | 29.8 | 29.8 | 39/59 | 6.9 | 13.7 | 6.5 | 0.2 | – | 88 | – | 116 | 205 | 0 | 100 |
| preset:standard-2tay | hand_1tay_mudra.mp4 | 854x480 | 27.9 | 27.9 | 48/68 | 6.1 | 13.9 | 12.2 | 0.2 | – | 95 | – | 117 | 211 | 7 | 100 |
| preset:heavy | hand_1tay_mudra.mp4 | 1280x720 | 20.2 | 20.2 | 66/85 | 7.4 | 26.6 | 13.4 | 0.3 | – | 99 | – | 118 | 222 | 33 | 100 |
| preset:light | hand_2tay_dem_ngon.mp4 | 426x240 | 29.8 | 29.8 | 30/56 | 6.4 | 6.8 | 6.6 | 0.1 | – | 66 | – | 100 | 202 | 1 | 100 |
| preset:standard | hand_2tay_dem_ngon.mp4 | 854x480 | 29.8 | 29.8 | 41/59 | 7.0 | 15.8 | 6.2 | 0.2 | – | 91 | – | 115 | 210 | 1 | 100 |
| preset:standard-2tay | hand_2tay_dem_ngon.mp4 | 854x480 | 28.2 | 28.2 | 50/67 | 6.3 | 15.9 | 10.5 | 0.2 | – | 97 | – | 116 | 210 | 6 | 100 |
| preset:heavy | hand_2tay_dem_ngon.mp4 | 1280x720 | 18.0 | 18.0 | 71/86 | 8.3 | 31.5 | 12.9 | 0.3 | – | 99 | – | 119 | 222 | 40 | 100 |
| preset:light | hand_2tay_rua_tay.mp4 | 426x240 | 29.6 | 29.6 | 31/58 | 6.6 | 6.8 | 7.0 | 0.1 | – | 69 | – | 105 | 202 | 1 | 64 |
| preset:standard | hand_2tay_rua_tay.mp4 | 854x480 | 29.8 | 29.8 | 41/58 | 7.0 | 14.3 | 6.4 | 0.2 | – | 88 | – | 113 | 209 | 1 | 66 |
| preset:standard-2tay | hand_2tay_rua_tay.mp4 | 854x480 | 28.9 | 28.9 | 43/65 | 6.3 | 14.3 | 9.7 | 0.2 | – | 92 | – | 114 | 211 | 4 | 64 |
| preset:heavy | hand_2tay_rua_tay.mp4 | 1280x720 | 20.2 | 20.2 | 66/85 | 7.9 | 27.8 | 11.9 | 0.3 | – | 99 | – | 121 | 226 | 33 | 61 |
| preset:light | hand_2tay_thieu_sang.mp4 | 426x240 | 29.8 | 29.8 | 30/53 | 6.4 | 6.4 | 6.5 | 0.1 | – | 64 | – | 103 | 202 | 1 | 100 |
| preset:standard | hand_2tay_thieu_sang.mp4 | 854x480 | 29.7 | 29.7 | 42/60 | 6.8 | 15.5 | 6.4 | 0.2 | – | 92 | – | 118 | 205 | 1 | 100 |
| preset:standard-2tay | hand_2tay_thieu_sang.mp4 | 854x480 | 27.8 | 27.8 | 49/68 | 6.3 | 16.3 | 10.6 | 0.2 | – | 98 | – | 119 | 206 | 7 | 100 |
| preset:heavy | hand_2tay_thieu_sang.mp4 | 1280x720 | 18.0 | 18.0 | 71/87 | 8.3 | 31.8 | 13.1 | 0.3 | – | 99 | – | 122 | 219 | 40 | 100 |
| sweep:base | hand_1tay_mudra.mp4 | 854x480 | 29.9 | 29.9 | 40/58 | 6.9 | 14.2 | 6.3 | 0.2 | – | 88 | – | 112 | 208 | 0 | 100 |
| sweep:res=240 | hand_1tay_mudra.mp4 | 426x240 | 29.9 | 29.9 | 27/49 | 6.7 | 6.0 | 7.1 | 0.1 | – | 66 | – | 101 | 203 | 0 | 100 |
| sweep:res=720 | hand_1tay_mudra.mp4 | 1280x720 | 22.3 | 22.3 | 62/76 | 8.3 | 26.1 | 8.0 | 0.3 | – | 99 | – | 121 | 221 | 26 | 100 |
| sweep:numHands=2 | hand_1tay_mudra.mp4 | 854x480 | 28.1 | 28.1 | 46/68 | 6.2 | 13.9 | 12.1 | 0.2 | – | 95 | – | 114 | 210 | 6 | 100 |
| sweep:delegate=CPU | hand_1tay_mudra.mp4 | 854x480 | 24.0 | 24.0 | 58/73 | 7.6 | 14.0 | 18.4 | 0.2 | – | 99 | – | 127 | 236 | 20 | 100 |
| sweep:webrtc=true | hand_1tay_mudra.mp4 | 854x480 | 26.5 | 26.5 | 34/72 | 7.8 | 14.1 | 6.4 | 0.2 | – | 80 | – | 133 | 206 | 12 | 100 |
| sweep:thread=worker | hand_1tay_mudra.mp4 | 854x480 | 20.6 | 20.6 | 38/61 | 5.8 | 16.5 | 8.5 | 0.2 | 0.3 | – | 67 | 104 | 359 | 31 | 100 |
| sweep:ops=none | hand_1tay_mudra.mp4 | 854x480 | 29.9 | 29.9 | 27/52 | 11.9 | – | 9.6 | 0.3 | – | 68 | – | 113 | 207 | 0 | 100 |
| sweep:ops=resize | hand_1tay_mudra.mp4 | 854x480 | 30.0 | 30.0 | 31/54 | 10.1 | 3.5 | 7.4 | 0.2 | – | 68 | – | 106 | 210 | 0 | 100 |
| sweep:ops=gray | hand_1tay_mudra.mp4 | 854x480 | 29.9 | 29.9 | 32/54 | 11.0 | 1.0 | 8.8 | 0.3 | – | 67 | – | 109 | 208 | 0 | 100 |
| sweep:ops=clahe | hand_1tay_mudra.mp4 | 854x480 | 29.9 | 29.9 | 35/55 | 7.2 | 7.8 | 7.3 | 0.2 | – | 75 | – | 102 | 209 | 0 | 100 |
| sweep:ops=blur | hand_1tay_mudra.mp4 | 854x480 | 29.9 | 29.9 | 28/53 | 9.1 | 4.4 | 7.7 | 0.2 | – | 70 | – | 104 | 208 | 0 | 100 |
| sweep:ops=edge | hand_1tay_mudra.mp4 | 854x480 | 29.3 | 29.3 | 33/62 | 8.5 | 4.9 | 8.7 | 0.2 | – | 73 | – | 107 | 208 | 2 | 100 |
| sweep:overlay=canvas2d | hand_1tay_mudra.mp4 | 854x480 | 29.8 | 29.8 | 39/58 | 6.8 | 13.2 | 6.5 | 0.1 | – | 87 | – | 111 | 206 | 1 | 100 |
| sweep:inferEvery=2 | hand_1tay_mudra.mp4 | 854x480 | 29.5 | 14.7 | 34/56 | 6.9 | 13.5 | 7.9 | 0.2 | – | 80 | – | 107 | 206 | 1 | 100 |
| sweep:inferEvery=3 | hand_1tay_mudra.mp4 | 854x480 | 29.9 | 10.0 | 34/56 | 7.3 | 13.5 | 9.2 | 0.2 | – | 77 | – | 107 | 208 | 0 | 100 |
| extra:baseline-khong-opencv | hand_1tay_mudra.mp4 | 854x480 | 30.0 | 30.0 | 21/34 | 0.7 | – | 14.6 | 0.0 | – | 45 | – | 101 | 207 | 0 | 100 |
| extra:baseline-khong-opencv-worker | hand_1tay_mudra.mp4 | 854x480 | 25.5 | 25.5 | 21/36 | 1.0 | – | 15.2 | 0.0 | 0.5 | – | 38 | 100 | 359 | 15 | 100 |
| extra:opencv-day-du-worker-ai-1/2 | hand_1tay_mudra.mp4 | 854x480 | 20.0 | 10.0 | 38/62 | 6.7 | 17.2 | 11.0 | 0.2 | 0.4 | – | 62 | 102 | 359 | 33 | 100 |

#### Laptop — GPU tích hợp

| cấu hình | nguồn | ảnh xử lý | Video FPS | AI FPS | E2E p50/p95 | grab | pre | infer | post | transfer | main % | worker % | CPU % | RAM tab (MB) | bỏ frame % | có tay % |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| preset:light | hand_1tay_mudra.mp4 | 426x240 | 22.2 | 22.2 | 61/77 | 10.7 | 11.2 | 21.1 | 0.3 | – | 98 | – | 103 | 203 | 26 | 100 |
| preset:standard | hand_1tay_mudra.mp4 | 854x480 | 21.6 | 21.6 | 62/78 | 8.1 | 16.2 | 19.5 | 0.2 | – | 99 | – | 86 | 209 | 28 | 100 |
| preset:standard-2tay | hand_1tay_mudra.mp4 | 854x480 | 13.7 | 13.7 | 85/118 | 9.9 | 22.5 | 36.1 | 0.3 | – | 99 | – | 93 | 209 | 54 | 100 |
| preset:heavy | hand_1tay_mudra.mp4 | 1280x720 | 12.2 | 12.2 | 97/120 | 8.2 | 33.7 | 36.0 | 0.3 | – | 99 | – | 87 | 218 | 59 | 100 |
| preset:light | hand_2tay_dem_ngon.mp4 | 426x240 | 22.4 | 22.4 | 58/78 | 9.3 | 11.9 | 20.4 | 0.2 | – | 98 | – | 100 | 203 | 25 | 100 |
| preset:standard | hand_2tay_dem_ngon.mp4 | 854x480 | 20.2 | 20.2 | 66/82 | 7.7 | 18.9 | 20.5 | 0.2 | – | 99 | – | 86 | 207 | 32 | 100 |
| preset:standard-2tay | hand_2tay_dem_ngon.mp4 | 854x480 | 12.9 | 12.9 | 92/116 | 7.8 | 26.6 | 41.1 | 0.3 | – | 99 | – | 86 | 211 | 57 | 100 |
| preset:heavy | hand_2tay_dem_ngon.mp4 | 1280x720 | 10.9 | 10.9 | 110/123 | 8.0 | 39.9 | 41.1 | 0.3 | – | 99 | – | 87 | 222 | 63 | 100 |
| preset:light | hand_2tay_rua_tay.mp4 | 426x240 | 20.9 | 20.9 | 63/86 | 10.7 | 11.7 | 22.2 | 0.2 | – | 97 | – | 105 | 202 | 30 | 60 |
| preset:standard | hand_2tay_rua_tay.mp4 | 854x480 | 20.6 | 20.6 | 64/83 | 8.2 | 17.5 | 18.4 | 0.2 | – | 99 | – | 87 | 210 | 31 | 63 |
| preset:standard-2tay | hand_2tay_rua_tay.mp4 | 854x480 | 16.6 | 16.6 | 76/111 | 8.5 | 19.5 | 31.2 | 0.2 | – | 99 | – | 89 | 211 | 45 | 57 |
| preset:heavy | hand_2tay_rua_tay.mp4 | 1280x720 | 13.9 | 13.9 | 87/116 | 7.9 | 31.3 | 35.2 | 0.3 | – | 99 | – | 88 | 222 | 54 | 54 |
| preset:light | hand_2tay_thieu_sang.mp4 | 426x240 | 23.4 | 23.4 | 51/77 | 8.9 | 10.8 | 19.6 | 0.2 | – | 98 | – | 102 | 202 | 22 | 100 |
| preset:standard | hand_2tay_thieu_sang.mp4 | 854x480 | 20.3 | 20.3 | 66/82 | 7.7 | 18.9 | 20.2 | 0.2 | – | 99 | – | 89 | 208 | 32 | 100 |
| preset:standard-2tay | hand_2tay_thieu_sang.mp4 | 854x480 | 12.9 | 12.9 | 92/115 | 7.9 | 26.9 | 40.8 | 0.3 | – | 99 | – | 92 | 211 | 57 | 100 |
| preset:heavy | hand_2tay_thieu_sang.mp4 | 1280x720 | 10.7 | 10.7 | 112/124 | 8.3 | 40.7 | 41.5 | 0.4 | – | 99 | – | 92 | 218 | 64 | 100 |
| sweep:base | hand_1tay_mudra.mp4 | 854x480 | 21.3 | 21.3 | 63/78 | 8.2 | 16.4 | 20.2 | 0.2 | – | 99 | – | 84 | 208 | 29 | 100 |
| sweep:res=240 | hand_1tay_mudra.mp4 | 426x240 | 22.7 | 22.7 | 59/76 | 10.3 | 10.7 | 20.6 | 0.3 | – | 98 | – | 101 | 203 | 24 | 100 |
| sweep:res=720 | hand_1tay_mudra.mp4 | 1280x720 | 16.7 | 16.7 | 74/88 | 8.2 | 27.9 | 21.3 | 0.3 | – | 99 | – | 89 | 214 | 44 | 100 |
| sweep:numHands=2 | hand_1tay_mudra.mp4 | 854x480 | 13.8 | 13.8 | 85/117 | 9.6 | 22.3 | 36.5 | 0.3 | – | 99 | – | 90 | 208 | 54 | 100 |
| sweep:delegate=CPU | hand_1tay_mudra.mp4 | 854x480 | 24.8 | 24.8 | 57/72 | 7.3 | 13.4 | 17.3 | 0.2 | – | 99 | – | 109 | 236 | 17 | 100 |
| sweep:webrtc=true | hand_1tay_mudra.mp4 | 854x480 | 20.2 | 20.2 | 64/82 | 11.1 | 17.0 | 17.3 | 0.2 | – | 99 | – | 108 | 210 | 33 | 100 |
| sweep:thread=worker | hand_1tay_mudra.mp4 | 854x480 | 13.6 | 13.6 | 64/91 | 10.0 | 23.3 | 19.8 | 0.3 | 0.4 | – | 73 | 90 | 359 | 55 | 100 |
| sweep:ops=none | hand_1tay_mudra.mp4 | 854x480 | 26.6 | 26.6 | 44/71 | 13.2 | – | 19.6 | 0.5 | – | 91 | – | 97 | 207 | 11 | 100 |
| sweep:ops=resize | hand_1tay_mudra.mp4 | 854x480 | 25.1 | 25.1 | 52/73 | 12.6 | 3.9 | 18.4 | 0.5 | – | 94 | – | 99 | 207 | 16 | 100 |
| sweep:ops=gray | hand_1tay_mudra.mp4 | 854x480 | 21.9 | 21.9 | 61/76 | 17.8 | 1.3 | 25.0 | 0.7 | – | 97 | – | 111 | 211 | 27 | 100 |
| sweep:ops=clahe | hand_1tay_mudra.mp4 | 854x480 | 21.8 | 21.8 | 63/81 | 11.8 | 9.5 | 20.2 | 0.4 | – | 98 | – | 93 | 212 | 27 | 100 |
| sweep:ops=blur | hand_1tay_mudra.mp4 | 854x480 | 23.0 | 23.0 | 59/76 | 14.1 | 5.2 | 20.4 | 0.5 | – | 97 | – | 101 | 214 | 23 | 100 |
| sweep:ops=edge | hand_1tay_mudra.mp4 | 854x480 | 24.6 | 24.6 | 48/78 | 9.0 | 8.1 | 18.1 | 0.3 | – | 95 | – | 90 | 213 | 17 | 100 |
| sweep:overlay=canvas2d | hand_1tay_mudra.mp4 | 854x480 | 24.3 | 24.3 | 58/76 | 7.7 | 14.6 | 15.8 | 0.2 | – | 99 | – | 86 | 212 | 19 | 100 |
| sweep:inferEvery=2 | hand_1tay_mudra.mp4 | 854x480 | 27.3 | 13.7 | 45/71 | 7.5 | 13.9 | 18.6 | 0.2 | – | 90 | – | 87 | 209 | 9 | 100 |
| sweep:inferEvery=3 | hand_1tay_mudra.mp4 | 854x480 | 28.0 | 9.3 | 39/69 | 7.9 | 14.3 | 17.5 | 0.2 | – | 86 | – | 90 | 209 | 7 | 100 |
| extra:baseline-khong-opencv | hand_1tay_mudra.mp4 | 854x480 | 29.9 | 29.9 | 30/43 | 0.7 | – | 22.9 | 0.1 | – | 71 | – | 88 | 207 | 0 | 100 |
| extra:baseline-khong-opencv-worker | hand_1tay_mudra.mp4 | 854x480 | 20.2 | 20.2 | 36/49 | 1.1 | – | 25.6 | 0.1 | 0.5 | – | 53 | 93 | 359 | 33 | 100 |
| extra:opencv-day-du-worker-ai-1/2 | hand_1tay_mudra.mp4 | 854x480 | 17.6 | 8.8 | 44/69 | 7.7 | 18.6 | 18.3 | 0.2 | 0.4 | – | 66 | 86 | 359 | 41 | 100 |
