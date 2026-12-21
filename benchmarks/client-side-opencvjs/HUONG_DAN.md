# Benchmark AI Processing — BRD v1.2 mục 4.2

Bộ đo hiệu năng cho 3 phương án xử lý ảnh + AI (MediaPipe Hand Landmarker, 21 landmarks).
Thư mục này hiện có **Client-side OpenCV.js**. Phần `common/` được viết để 2 phương án còn lại
(Lightweight, Server-side) dùng lại, nhờ đó số liệu của 3 bên so sánh được với nhau.

Kết quả đo: [README.md](README.md) (trang hiện khi mở thư mục này trên GitHub). Tham chiếu: [BRD v1.2 §4.2](../../docs/project-14/BRD.md#42-ai-pipeline),
[Issue #3](https://github.com/acmi-hust/web-dev-tech/issues/3).

Video mẫu (`common/videos/*.mp4`, khoảng 26 MB) không nằm trong repo. Lấy bộ video từ nhóm, hoặc tạo lại
từ nguồn Wikimedia Commons theo `common/videos/SOURCES.md`, rồi đặt vào `common/videos/`.

```
benchmark/
├── common/                 ← DÙNG CHUNG cho cả 3 phương án
│   ├── METRICS.md          định nghĩa chỉ số + điều kiện test (post vào issue)
│   ├── metrics.js          lõi đo: đồng hồ chung, stage, FPS, p50/p95/p99, RAM, CSV
│   ├── presets.js          4 mẫu chuẩn (light/standard/standard-2tay/heavy) + sinh bộ quét
│   ├── harness.js/.css     khung chạy + UI: form, chạy bộ, bảng live, upload, xuất file
│   ├── source.js           camera / video mẫu + mốc "lúc chụp"
│   ├── webrtc-loopback.js  mô phỏng tải cuộc gọi WebRTC + đo băng thông
│   ├── mediapipe-hand.js   tạo HandLandmarker từ asset cục bộ (main thread & Worker)
│   ├── server.mjs          server tĩnh (nén br/gzip, COOP/COEP, nhận kết quả upload)
│   ├── report.mjs          gom kết quả → bảng Markdown theo mẫu issue + CSV gộp
│   ├── setup-assets.mjs    tải/copy asset vào vendor/ (ghim phiên bản)
│   └── videos/             video mẫu dùng chung
├── client-opencvjs/        ← phương án Client-side OpenCV.js
│   ├── main.js             pipeline: main thread / Worker, các tham số quét
│   ├── processor.js        xử lý 1 frame (OpenCV ops + AI + overlay), dùng chung main/Worker
│   ├── worker.js           module Worker + OffscreenCanvas
│   └── cv-loader.js        tải OpenCV.js (script tag / Worker)
├── tools/
│   ├── run-bench.mjs       LUỒNG TEST/BENCH TỰ ĐỘNG trên desktop (Chrome thật, GPU thật, đo CPU/GPU)
│   ├── cpu_sample.sh       lấy mẫu %CPU trình duyệt (Linux desktop / Android qua adb)
│   └── prepare_video.sh    chuẩn hoá clip quay tay thành video mẫu (cắt đoạn, giả lập thiếu sáng)
├── tests/unit.test.mjs     unit test cho phần dùng chung
├── README.md               báo cáo kết quả đo (sinh bằng npm run report:repo)
├── HUONG_DAN.md            hướng dẫn cài đặt, chạy và đo lại (file này)
├── vendor/                 (tự sinh) OpenCV.js, MediaPipe WASM, model — không commit
└── results/                (tự sinh) kết quả theo thiết bị, REPORT.md/.csv — không commit
```

## 1. Cài đặt và chạy

Yêu cầu: Node ≥ 18.

```bash
cd benchmark
npm install          # @mediapipe/tasks-vision 1.4.0 + @techstark/opencv-js 4.10.0
npm run setup        # copy/tải asset vào vendor/ (model hand_landmarker ~7.8 MB)
npm run serve        # http://localhost:8080/client-opencvjs/
```

Video mẫu: hiện có **bộ tạm 4 clip** lấy từ Wikimedia Commons (xem `common/videos/SOURCES.md`). Khi có
clip thật, quay 2–3 clip tay tập khoảng 30 s (đủ sáng / thiếu sáng / tay chuyển động nhanh), rồi chạy
`tools/prepare_video.sh clip.mov hand_sang_tot`. Gửi **đúng các file này** cho 2 nhóm kia.

### Mở trên điện thoại

Chỉ có **camera** là bắt buộc HTTPS. Nguồn video mẫu chạy được qua HTTP thường trong mạng LAN.

| Cách | Khi nào dùng |
|---|---|
| **Android + cáp USB**: bật USB debugging, mở `chrome://inspect` trên PC → *Port forwarding* `8080 → localhost:8080` → trên điện thoại mở `http://localhost:8080/client-opencvjs/` | Tốt nhất cho Android: được coi là secure context, không có độ trễ tunnel |
| **Tunnel**: `cloudflared tunnel --url http://localhost:8080` → mở URL `https://….trycloudflare.com` | iPhone, hoặc không có cáp. Đo thời gian load qua tunnel sẽ chậm hơn mạng LAN, cần ghi rõ |
| `npm run serve -- --https` (chứng chỉ tự ký) | Phương án dự phòng: phải bấm bỏ qua cảnh báo |
| `http://<IP-LAN>:8080` | Chỉ dùng nguồn video mẫu, không mở được camera |

Kết quả từ điện thoại tự gửi về `results/<tên-thiết-bị>/` trên máy chạy server.
Nếu gửi lỗi thì dùng nút **Tải JSONL/CSV**.

## 2. Luồng test tự động (desktop)

```bash
npm test             # unit test + smoke e2e (~1 phút): mọi chế độ chạy được, có kết quả, AI thấy tay
npm run bench:quick  # 4 preset × mọi video × profile dgpu, igpu (~27 phút)
npm run bench        # quick + quét đầy đủ 19 cấu hình trên video chính (~55 phút)
npm run bench -- --soak 15                  # + soak 15 phút ở cuối
npm run bench -- --profiles dgpu --clips hand_1tay_mudra.mp4 --duration 60
```

`tools/run-bench.mjs` làm các việc sau:
- Tự bật server, mở Chrome (headless, **GPU thật**), chạy từng bộ cấu hình, rồi sinh `results/REPORT.md`.
- Mỗi profile dùng một Chrome profile **mới**, nên lần tải đầu tiên là **tải nguội**.
- Đo từ **bên ngoài trang** mỗi giây: %CPU thật của cây tiến trình Chrome (đọc `/proc`) và %GPU NVIDIA
  (`nvidia-smi`). Số này đẩy vào kết quả thành gauge `cpu_chrome_pct` / `gpu_util_pct`, nên ô CPU/GPU trong
  báo cáo có số thật, không phải điền tay.
- Tự chụp màn hình giữa mỗi lượt đo preset, lưu vào `results/<thiết-bị>/screens/` để đính kèm issue.
- Trả lỗi (exit 1) nếu có cấu hình lỗi, thiếu kết quả, hoặc (riêng smoke) FPS = 0 hay AI không thấy tay.

Các profile (máy có Intel iGPU + NVIDIA dGPU):

| Profile | Thiết bị trong báo cáo | Ý nghĩa |
|---|---|---|
| `dgpu` | `desktop-dgpu` | GPU rời NVIDIA (PRIME offload) |
| `igpu` | `desktop-igpu` | GPU tích hợp Intel, đại diện laptop hoặc máy văn phòng |
| `igpu-cpu4x` | `desktop-igpu-cpu4x-gia-lap` | iGPU + CPU throttling 4×. Chỉ là **giả lập** máy yếu: throttling chỉ làm chậm main thread, Worker không bị ảnh hưởng, nên số đo **lệch có lợi cho Worker**. Không thay được máy thật. **Không chạy mặc định**; bật bằng `--profiles dgpu,igpu,igpu-cpu4x`. Báo cáo bỏ qua thư mục `*-gia-lap` trừ khi chạy `report.mjs --include-simulated` |
| `nogpu` | `desktop-nogpu` | SwiftShader, chỉ dùng để chẩn đoán |

Điện thoại vẫn phải đo tay theo mục 3, vì không giả lập được.

### 2b. Chạy lại khi có video mới

```bash
mv results results_bo_tam_$(date +%Y%m%d)       # cất kết quả cũ (report gom mọi file trong results/)
mkdir -p common/videos/_cu && mv common/videos/hand_*.mp4 common/videos/_cu/   # nếu muốn bỏ bộ tạm
tools/prepare_video.sh /duong/dan/clip.mov hand_that_1tay
npm test && npm run bench -- --primary hand_that_1tay.mp4
```
Thư mục và file bắt đầu bằng `_` sẽ bị bỏ qua khi chạy bench.

## 3. Quy trình đo cho mỗi thiết bị (điện thoại / máy khác)

1. **Tải nguội + 4 mẫu chuẩn**: mở trang trong **tab ẩn danh**, nhập tên thiết bị (ví dụ `Redmi-Note-9`),
   chọn nguồn là video mẫu, chọn bộ **"4 mẫu chuẩn"**, bấm **Chạy** (khoảng 3 phút).
   Thời gian tải nguội được tự ghi kèm kết quả.
2. **Quét đầy đủ**: chọn bộ **"3 mẫu + quét"** (23 cấu hình, khoảng 15 phút).
3. **Camera thật**: nguồn `camera`, bộ "1 cấu hình", độ phân giải 480, 1 tay.
4. **Lượt đo CPU riêng**: chạy lại "4 mẫu chuẩn", đồng thời đo CPU bằng công cụ ngoài
   (Chrome Task Manager `Shift+Esc`, `tools/cpu_sample.sh desktop|android 30`, hoặc Safari Web Inspector →
   Timelines). Ghi vào `results/<thiết-bị>/manual.json`:
   ```json
   { "cpu": "38% (cpu_sample.sh, 8 lõi)", "gpu": "N/A", "notes": "máy ấm sau 10 phút" }
   ```
5. **Soak 15 phút** (chạy cuối cùng): bộ "Soak", để xem máy nóng có tụt FPS không và RAM có tăng dần không.
6. **Chụp màn hình / quay video** bảng live khi đang chạy preset chuẩn.

Trong lúc đo: đóng DevTools, chỉ mở 1 tab, tắt tiết kiệm pin, không chuyển app.
Xem đầy đủ ở `common/METRICS.md` mục 8.

## 3b. Tổng hợp báo cáo

```bash
npm run report       # → results/REPORT.md (dán vào issue) + results/REPORT.csv
npm run report:repo  # → README.md: cùng nội dung, bỏ phụ lục ảnh, kèm dòng dẫn; bản đưa lên repo
```

`REPORT.md` gồm:
- Bảng đúng mẫu issue cho `preset:standard` (bảng so sánh chính), `standard-2tay`, `light`, `heavy`. Mỗi thiết bị một cột.
  Chỉ ghi số liệu, không chấm đạt/không đạt.
- Phụ lục: mọi cấu hình đã quét (ms theo công đoạn), và kết quả soak (phút đầu so với phút cuối).

## 4. Các tham số được quét (phương án OpenCV.js)

| Yếu tố | Mức | Ý nghĩa |
|---|---|---|
| `res` | 240 / **480** / 720 | cạnh ngắn của frame xử lý |
| `numHands` | **1** / 2 | preset `standard-2tay` = 480 px, 2 tay (mặc định của bản server-side) |
| `delegate` | **GPU** / CPU | MediaPipe |
| `webrtc` | **tắt** / bật | kèm cuộc gọi loopback |
| `thread` | **main** / worker | Worker + OffscreenCanvas |
| `ops` | **resize+clahe+blur+edge** / none / từng op (resize, gray, clahe, blur, edge) | thao tác OpenCV. `gray`, `clahe` (clip 2.5, lưới 8×8) giống filter của bản server-side; mặc định lấy CLAHE vì là filter nặng nhất |
| `overlay` | **opencv** / canvas2d | vẽ landmark bằng `cv.line/circle` hay Canvas 2D |
| `inferEvery` | **1** / 2 / 3 | chạy AI mỗi N frame (video vẫn chạy mọi frame) |
| *extra* | baseline không OpenCV (main / worker), OpenCV + worker + AI mỗi 2 frame | đối chứng |

Bộ lọc, edge, overlay và hiển thị chạy ở **độ phân giải đầy đủ**; chỉ ảnh đưa vào AI được thu nhỏ (`resizeScale` 0.5) và làm mờ.

Giá trị **in đậm** là cấu hình gốc. Bộ quét đổi từng yếu tố một so với cấu hình gốc (`preset:standard`).

Có thể chạy tự động bằng tham số URL, ví dụ:
`/client-opencvjs/?device=Pixel-6&suite=presets&source=hand_sang_tot.mp4&autorun=1`
(mọi tham số cấu hình đều truyền qua URL được, ví dụ `thread=worker&ops=resize,blur&durationSec=60`).

## 5. Dành cho 2 phương án còn lại: dùng chung khung đo

Tạo thư mục `client-lightweight/` hoặc `server-side/` có `index.html` giống hệt bản này, rồi trong `main.js`:

```js
import { createHarness } from '../common/harness.js';
import { now } from '../common/metrics.js';

class MyPipeline {
  constructor({ rec, load, log, stage }) { Object.assign(this, { rec, load, log, stage }); }
  async preload() { /* tải model…; this.load.set('model_ms', …) */ }
  async prepare(cfg, source) { /* tạo canvas hiển thị trong this.stage, cấu hình theo cfg */ }
  start(source) {
    source.onFrame(async ({ capture, clock, presentedFrames }) => {
      this.rec.sourceFrame(presentedFrames);
      const f = this.rec.beginFrame(capture, clock);
      // ... grab / pre: this.rec.span(f, 'pre.encode', ms)
      // server-side: đo round-trip, server trả về compute ms:
      //   this.rec.span(f, 'infer', serverMs); this.rec.span(f, 'net', rtt - serverMs);
      //   this.rec.bytes('ai', bytesUp, bytesDown);
      this.rec.inference(handsCount);
      // ... vẽ overlay: this.rec.span(f, 'post.overlay', ms)
      this.rec.endFrame(f, { aiCapture: captureOfFrameUsedForLandmarks });
    });
  }
  async stop() { /* dọn dẹp */ }
}

createHarness({ option: 'server-side', title: 'Server-side Processing',
  optionFields: [], optionBase: {}, optionSweep: {}, createPipeline: (ctx) => new MyPipeline(ctx) });
```

Như vậy UI, 3 preset, cách đếm FPS/latency, upload và `report.mjs` đều dùng chung,
và bảng của 3 phương án nằm cạnh nhau trong cùng một `REPORT.md`.
Nếu không dùng code chung thì phải đo theo `common/METRICS.md` và xuất đúng cột CSV của `flattenResult()`.

## 6. Giới hạn đã biết

- Chrome headless **mặc định** dùng SwiftShader (không có GPU), nên delegate GPU rất chậm. `run-bench.mjs` đã bật GPU thật (`--use-angle=gl`). Nếu tự chạy headless thì phải thêm cờ này.
- OpenCV.js 4.10 (bản build chính thức, **không SIMD**) cấp sẵn **128 MB** heap WASM.
  `mem_cv_heap_mb` là phần đã cấp, chưa chắc đã dùng hết. Bản tự build SIMD hoặc nhỏ hơn có thể thử bằng
  `OPENCV_JS_FILE=… npm run setup`.
- Chế độ Worker: OpenCV của main thread (tải lúc mở trang) vẫn nằm trong RAM (`mem_main_cv_idle_mb`).
  Muốn có RAM thuần kiến trúc Worker thì trừ phần này ra.
  Worker được tắt hẳn sau mỗi cấu hình để không ảnh hưởng RAM của các lượt sau.
- **Safari/iOS**:
  - không có `captureTime` (latency đo từ `presentationTime`, nên thấp hơn thực tế)
  - không có `performance.memory` và `measureUserAgentSpecificMemory` (RAM chỉ còn heap OpenCV + Web Inspector)
  - không có `video.captureStream` (WebRTC loopback chỉ chạy được với nguồn camera)
  - chế độ Worker cần Safari ≥ 16.4 (OffscreenCanvas), GPU delegate trong Worker cần ≥ 17
- Trang benchmark là trang **cô lập**: không có UI app hay socket thật. Số đo là mức **tốt nhất có thể**;
  bật `webrtc` để gần với tải thực tế hơn.
