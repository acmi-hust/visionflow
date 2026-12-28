# engine/ai/

AI Motion Engine (#14) và đánh giá bài tập từ landmark MediaPipe (#15). TypeScript thuần, không phụ thuộc Vue. MediaPipe và evaluator chạy trong Web Worker; trên main thread chỉ có `AiEngine` (lấy frame, làm mượt để vẽ).

```text
AiEngine.ts                     API cho Vue: start, configure, onResult, onFrame, sampleForRender, stats, stop
worker.ts                       Web Worker: MediaPipe Hand Landmarker + FrameProcessor
protocol.ts                     Message giữa main thread và worker
frameProcessor.ts               Gán tay trái/phải, một evaluator mỗi tay, dựng HandFrame
handSelection.ts                Gán tay theo nhãn handedness của MediaPipe
smoothing.ts                    One-Euro + nội suy 60 FPS để vẽ, port từ PR #5
assets.ts                       Đường dẫn và cache asset MediaPipe, preloadAssets()
landmarks.ts                    Chỉ số landmark, hình học 3D
evaluators/
  index.ts                      createEvaluator, DEFAULT_RULES
  feedback.ts                   Câu phản hồi cho người tập từ kết quả evaluator
  thumbOpposition.ts            Thumb Opposition (#15)
  handOpenClose.ts              Hand Open–Close, port từ PR #5
  trackingGate.ts               Lọc frame không đủ tin cậy, dùng chung
  types.ts
scoring/
  sessionScorer.ts              Điểm thực hiện bài tập 0–100 từ kết quả evaluator
testing/
  syntheticHand.ts              Bàn tay tổng hợp cho test
  realHands.ts, fixtures/       Landmark MediaPipe trích từ video thật (nguồn: fixtures/README.md)
```

## AI Motion Engine

```ts
const engine = new AiEngine()
engine.configure({ exerciseType, rules: evaluationRules, targetHand }) // từ exerciseSnapshot của assignment; null = chỉ tracking
await engine.start(video, { delegate: 'CPU' }) // video đang phát camera; engine không tắt camera
const off = engine.onResult((evaluation) => { /* tay tập: repCount, nextFinger, events… */ })
engine.onFrame((frame) => { /* LandmarkFrame: mọi tay nhìn thấy, gửi DataChannel / lưu replay */ })
// trong requestAnimationFrame: vẽ engine.sampleForRender()
engine.stats() // delegate, initMs, aiFps, inferMsP50, droppedFrames
engine.stop()
```

Một frame:

1. `requestVideoFrameCallback` trên main thread, 15 FPS theo các mốc cố định cách nhau 66.7 ms. Worker chưa trả frame trước thì bỏ frame mới (`droppedFrames`), không xếp hàng.

`configure` gọi trước `start` thì `start` gửi cấu hình một lần; gọi trong lúc chạy thì gửi ngay và đếm lại từ 0.
2. `createImageBitmap` thu nhỏ còn cạnh dài 640 px (640×360 với camera 16:9), giữ tỉ lệ; bitmap được chuyển (transfer) sang worker.
3. Worker: `detectForVideo` với `numHands: 2`, gán tay trái/phải, cập nhật evaluator của từng tay, trả `HandFrame[]` và kết quả của tay tập (`targetHand`).
4. Main thread: `onResult`, `onFrame`; `LandmarkSmoother` lọc One-Euro rồi nội suy giữa hai kết quả để vẽ ở tốc độ màn hình.

| Quyết định | Lý do |
| --- | --- |
| Đưa khung gốc (không lật gương) vào MediaPipe; chỉ lật khi vẽ | Trên khung không lật, nhãn `Left`/`Right` là tay thật của người tập (video Mendeley: 643/645 frame có 2 tay, 0 frame 2 tay cùng nhãn) |
| `numHands: 2`, chọn tay theo nhãn | Với 1 tay MediaPipe giữ tay rõ hơn, thường là tay đang nghỉ (PR #6, A2: 0% frame có tay tập) |
| Delegate CPU mặc định | Nhanh hơn GPU trên Mac M2 (37 so với 44 ms) và iPhone 16 Pro Max (31 so với 41 ms), PR #6. GPU không khởi động được thì tự về CPU |
| One-Euro chỉ dùng để vẽ | Ngưỡng của evaluator đo trên landmark thô (mục Quy tắc đếm) |
| Mỗi tay một evaluator | Đếm độc lập trái/phải; `HandFrame.repCount` của từng tay |
| Mốc gửi cố định, nhận khung sớm hơn mốc tối đa 8 ms, cách lần gửi trước ít nhất 0.75 nhịp | Khung video đến theo nhịp làm tươi màn hình (16.7 ms). Tính nhịp từ lần gửi trước làm khung đến sớm vài ms bị bỏ, khoảng cách thành 83 ms: đo trên Chrome, 43 / 159 khoảng cách là 83 ms, 13–14 kết quả/s |
| Module worker, `worker.format: 'es'` (vite.config.ts) | MediaPipe nạp WASM loader bằng `import()` trong module worker (`wasm/vision_wasm_module_internal.js`) |

### Asset MediaPipe

`scripts/mediapipe-assets.ts` chạy trước `dev` và `build`: chép WASM từ `node_modules/@mediapipe/tasks-vision` và tải `hand_landmarker.task` (float16, 7.8 MB) vào `public/mediapipe/` (không commit, khoảng 22 MB). Đổi phiên bản `@mediapipe/tasks-vision` thì đổi `MEDIAPIPE_VERSION` trong `assets.ts`; script dừng nếu hai giá trị khác nhau.

`preloadAssets()` tải cả ba file vào Cache Storage (`mediapipe-<phiên bản>`), gọi ở màn Pre-session. Worker đọc từ cache, nên lần mở phiên sau không tải lại; cache của phiên bản cũ bị xoá khi preload.

### Đo trên Chrome headless (Linux, CPU)

Clip Mendeley `PD19_HM_R` (480×660, 30 FPS, 11.8 s), delegate CPU, `hand_open_close`, tay phải. Ở 30 FPS, evaluator đếm 22 lần trên clip này.

Bản `vite build`, trước khi sửa nhịp gửi và làm mượt:

| Lần | Preload | `start()` | Kết quả | AI FPS | Inference p50 | Frame bị bỏ | repCount |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Lần đầu | 540 ms | 178 ms | 160 | 13.3 | 44.0 ms | 3 | 13 |
| Có cache | 5 ms | 176 ms | 161 | 12.5 | 43.9 ms | 2 | 14 |

Vite dev server, cùng clip:

| Bản | Lần | Frame gửi | Frame gửi / s | Khoảng cách 83–84 ms | Frame bị bỏ | repCount |
| --- | --- | --- | --- | --- | --- | --- |
| Trước khi sửa | 1 | 159 | 13.52 | 54 / 158 | 3 | 17 |
| Trước khi sửa | 2 | 160 | 13.61 | 43 / 159 | 2 | 14 |
| Mốc gửi cố định, làm mượt theo thời gian | 1 | 171 | 14.53 | 40 / 170 | 9 | 21 |
| Mốc gửi cố định, làm mượt theo thời gian | 2 | 174 | 14.81 | 28 / 173 | 7 | 22 |
| Mốc gửi cố định, làm mượt theo thời gian | 3 | 174 | 14.83 | 37 / 173 | 4 | 21 |

Sau một khung đến trễ, lần gửi kế tiếp có thể chỉ cách 50 ms để giữ mốc; nếu worker còn bận thì khung đó bị bỏ, nên số frame bị bỏ tăng nhẹ.

Delegate GPU trên Chrome headless không có GPU thật (WebGL giả lập bằng CPU) cho inference khoảng 300 ms; số đo GPU trên thiết bị thật xem PR #6.

### Kiểm tra

Unit test, chạy từ thư mục gốc repo (`vitest.config.ts` ở gốc đặt biến môi trường):

```bash
npx vitest run apps/web/src/engine/ai    # engine, evaluator, chấm điểm: 9 file, 84 test
```

Chạy engine với camera trong trình duyệt, không cần API, database hay trang giao diện. Vite dev server cho import thẳng file nguồn:

```bash
npm run dev -w @visionflow/web           # lần đầu tải model MediaPipe, cần mạng
```

Mở `http://localhost:5173/login` trên Chrome, dán vào Console (F12):

```js
const { AiEngine } = await import('/src/engine/ai/AiEngine.ts')
const { preloadAssets } = await import('/src/engine/ai/assets.ts')
const { DEFAULT_RULES, feedbackFor } = await import('/src/engine/ai/evaluators/index.ts')
await preloadAssets()

const video = Object.assign(document.createElement('video'), { muted: true, playsInline: true })
video.srcObject = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720 } })
document.body.append(video)
await video.play()

const engine = new AiEngine()
engine.configure({ exerciseType: 'hand_open_close', rules: DEFAULT_RULES.hand_open_close, targetHand: 'right' })
await engine.start(video)
engine.onResult((r) => { if (r?.events.length) console.log(r.repCount, feedbackFor(r).text) })
const timer = setInterval(() => console.log(engine.stats()), 3000)
// dừng: clearInterval(timer); engine.stop(); video.srcObject.getTracks().forEach((t) => t.stop())
```

| Kiểm tra | Kết quả đúng |
| --- | --- |
| Nắm rồi mở tay phải | Console in số lần và "Hoàn thành lần N" |
| Đưa tay ra khỏi khung | "Đưa bàn tay vào khung hình", không đếm |
| `engine.stats()` | `aiFps` gần 15; `inferMsP50`, `droppedFrames`, `delegate` thực tế |
| `engine.sampleForRender()` | Landmark đã làm mượt của từng tay đang thấy |
| `exerciseType: 'thumb_opposition'` với `DEFAULT_RULES.thumb_opposition` | Đếm chạm ngón theo thứ tự trỏ → giữa → áp út → út |
| `targetHand: 'left'`; `start(video, { delegate: 'GPU' })` | Đếm tay trái; chạy GPU (không khởi động được thì `delegate` về `CPU`) |

Thay webcam bằng video thật để có kết quả lặp lại được: Chrome phát một file MJPEG làm camera. Clip tay phải từ video Mendeley `19 3.5HM-2Rys9S.MP4` (nguồn: `testing/fixtures/README.md`):

```bash
ffmpeg -i "19 3.5HM-2Rys9S.MP4" -t 11.8 -vf "crop=480:660:535:0" -q:v 3 pd19r.mjpeg
google-chrome --use-fake-device-for-media-stream --use-fake-ui-for-media-stream \
              --use-file-for-fake-video-capture="$PWD/pd19r.mjpeg" http://localhost:5173/login
```

Chrome headless, Linux, CPU, đoạn lệnh trên với clip này, 2 lần chạy:

| Lần | `initMs` | `aiFps` | `inferMsP50` | Số lần sau một lượt clip |
| --- | --- | --- | --- | --- |
| 1 | 142 ms | 14.5–15.1 | 39.9–43.2 ms | 22 |
| 2 | 140 ms | 13.4–14.8 | 38.9–42.9 ms | 20 |

Evaluator đếm 22 lần trên clip này khi nhận đủ 30 FPS (mục Quy tắc đếm). Chrome phát clip lặp vòng; ở điểm nối, cổ tay nhảy vị trí nên engine dừng đếm một frame ("Giữ bàn tay ổn định") rồi đếm tiếp.

## Evaluator


```ts
const evaluator = createEvaluator(exercise.exerciseType, exercise.evaluationRules, { aspectRatio: 640 / 360 })
const result = evaluator.update({ landmarks, score, timestampMs }) // landmarks = null khi không thấy tay
```

Mỗi tay một evaluator. `result.events` chỉ có ở frame xảy ra sự kiện:

| Sự kiện | Ý nghĩa |
| --- | --- |
| `touch` | Chạm đúng ngón tiếp theo |
| `wrong_finger` | Chạm sai thứ tự, chuỗi không tiến |
| `rep` | Hoàn thành một lần tập |
| `tracking_lost`, `tracking_resumed` | Mất / có lại tracking |
| `sequence_reset` | Mất tracking quá `lostResetMs`, chuỗi đang làm bắt đầu lại |

`repCount` và `trackingValid` tương ứng với các trường cùng tên trong `HandFrame` (`@visionflow/shared`).

`feedbackFor(result)` trả câu hiển thị cho người tập (`tone`: `info` / `success` / `warning`). Câu có `fromEvent: true` chỉ xuất hiện ở một frame; giao diện nên giữ nó khoảng 1–2 s.

## Quy tắc đếm

| Cơ chế | Mặc định |
| --- | --- |
| Hysteresis: bắt đầu chạm khi khoảng cách ≤ `enterThreshold`, kết thúc khi ≥ `exitThreshold` | 0.30 / 0.45 |
| Chỉ tính chạm ở đầu ngón: (ngón cái → TIP) / (ngón cái → PIP) ≤ `maxTipRatio`; loại ngón cái vắt ngang ngón đang co (nắm tay) | 0.7 |
| Đang chạm một đầu ngón thì chỉ chuyển sang ngón bên cạnh khi đã rời ngón hiện tại (> `enterThreshold`) | |
| Thời gian chạm tối thiểu `minHoldMs` | 60 ms |
| Dừng đếm khi không thấy tay, `score < minTrackingScore`, landmark không hợp lệ | `minTrackingScore` 0.5 |
| Dừng đếm khi cổ tay dịch chuyển quá `maxJumpPalms` lòng bàn tay trong một frame | 1 |
| Số frame ổn định cần có trước khi đếm lại `resumeFrames` | 3 |
| Chạm đã có sẵn lúc bắt đầu hoặc lúc có lại tracking, kể cả khi trượt sang đầu ngón bên cạnh trước khi ngón cái rời xa | Không đếm |
| Huỷ lần tập dang dở khi mất tracking quá `lostResetMs` | 2000 ms |

Khoảng cách tính trong không gian 3D, chia cho kích thước lòng bàn tay (cổ tay → MCP ngón giữa); x và z được nhân với tỉ lệ khung hình.

Hand Open–Close:

| Cơ chế | Mặc định |
| --- | --- |
| Độ mở = 0.75 × độ thẳng ngón (góc khớp 3D) + 0.25 × độ duỗi (đầu ngón → cổ tay) | |
| Mở khi độ mở ≥ `enterThreshold`, nắm khi ≤ `exitThreshold`; một lần = mở → nắm → mở | 0.72 / 0.35 |
| Làm mượt độ mở theo thời gian: `alpha = 1 − exp(−dt / smoothingMs)` | `smoothingMs` 42 (bằng trọng số 0.55 mỗi frame của PR #5 ở 30 FPS) |

Số lần nắm – mở trên clip Mendeley theo FPS. Các số trong một ô là các cách lấy mẫu lệch nhau một frame 30 FPS. Ở 30 FPS, số lần không được đếm đã đối chiếu bằng mắt: lần mở đầu tiên, lần mở không hết, clip kết thúc giữa lần mở.

| Clip | FPS | EMA theo frame, 0.55 (trước) | EMA theo thời gian, 42 ms |
| --- | --- | --- | --- |
| `PD19_HM_R` | 30 | 22 | 22 |
| `PD19_HM_R` | 15 | 13, 18 | 22, 21 |
| `PD19_HM_R` | 10 | 6, 8, 5 | 22, 18, 21 |
| `PD19_HM_L` | 30 | 23 | 23 |
| `PD19_HM_L` | 15 | 13, 13 | 23, 23 |
| `PD19_HM_L` | 10 | 4, 5, 7 | 22, 19, 21 |

Làm mượt theo thời gian lọc được lần nắm ngắn hơn khoảng 33 ms. Ở 15 FPS một frame đã dài 66 ms, nên một frame nắm đơn lẻ được tính là nắm, giống hai frame liên tiếp ở 30 FPS.

Ngưỡng mặc định trùng với `apps/api/src/db/seed.ts`. Số đo trên landmark thật để đối chiếu với ngưỡng Thumb Opposition (15 FPS, cùng cách đo với evaluator):

| Trường hợp | Nguồn | Khoảng cách (lòng bàn tay) | TIP / PIP |
| --- | --- | --- | --- |
| Ngón cái chạm ngón trỏ khi gõ ngón | HUBU-FIS, 32 video, 926 lần chạm | p10 0.10, p50 0.19, p90 0.32; 86% ≤ 0.30, 99% ≤ 0.45 | p50 0.35, p90 0.61 |
| Mở giữa hai lần chạm | HUBU-FIS, 937 đỉnh | p10 0.65, p50 1.23 | |
| Nắm tay | Mendeley, 171 frame độ mở ≤ 0.35 | nhỏ nhất 0.08, p10 0.20, p50 0.44 | p10 0.46, p50 1.08 |
| Xoè tay | Mendeley, 65 frame độ mở ≥ 0.72 | nhỏ nhất 0.57, p10 0.62 | |

Lần chạm là cực tiểu của khoảng cách ngón cái – ngón trỏ có độ nổi ≥ 0.3 và ≤ 0.6; đỉnh mở là cực đại có độ nổi ≥ 0.3. Khi gõ ngón, các ngón còn lại co vào lòng bàn tay: ở 23% lần chạm có một đầu ngón khác gần ngón cái hơn đầu ngón trỏ. HUBU-FIS quay nghiêng; Mendeley là một người, nhìn thẳng. Nguồn dữ liệu: `testing/fixtures/README.md`.

## Chấm điểm

`SessionScorer` nhận kết quả evaluator từng frame và trả điểm thực hiện bài tập 0–100. Đây là điểm tập luyện, không phải thang đánh giá lâm sàng (BRD: chẩn đoán và đánh giá lâm sàng nằm ngoài phạm vi).

```ts
const scorer = new SessionScorer(exercise.exerciseType, { targetReps: repetitions * sets })
scorer.push(evaluator.update(input), input.timestampMs) // mỗi frame
const { score, components, reps } = scorer.summary()
```

Một động tác là một lần chạm (Thumb Opposition) hoặc một lần tập (Open–Close).

| Thành phần | Giá trị đo | Điểm 0 → 100 | Trọng số |
| --- | --- | --- | --- |
| Hoàn thành `completion` | số lần tập / `targetReps` | 0 → 1 | 25 |
| Chính xác `accuracy` (chỉ Thumb Opposition) | chạm đúng / tổng số chạm | 0 → 1 | 20 |
| Biên độ `amplitude` | trung vị độ mở ngón cái giữa hai lần chạm; Open–Close: biên độ độ mở mỗi lần | 0.45 → 1.2; Open–Close 0.4 → 0.8 | 25 |
| Đều nhịp `rhythm` | hệ số biến thiên của khoảng thời gian giữa các động tác | 0.6 → 0.15 | 15 |
| Duy trì `sustain` | biên độ trung bình 1/3 cuối / 1/3 đầu | 0.5 → 0.9 | 15 |

Giữa hai mốc, điểm nội suy tuyến tính và chặn trong 0–100. Đều nhịp và duy trì cần ít nhất 6 động tác. Thành phần chưa đo được không tính vào tổng; điểm là `null` khi tỉ lệ frame hợp lệ dưới `minValidTracking` (0.5). `weights` và `anchors` ghi đè được qua tuỳ chọn.

`reps` cho điểm từng lần tập (biên độ và chính xác trong lần đó).
