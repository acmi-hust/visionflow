# engine/ai/

Đánh giá bài tập từ landmark MediaPipe. TypeScript thuần, không phụ thuộc Vue hay DOM, chạy được trong Web Worker.

```text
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

## Sử dụng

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
| Chạm đã có sẵn lúc bắt đầu hoặc lúc có lại tracking | Không đếm |
| Huỷ lần tập dang dở khi mất tracking quá `lostResetMs` | 2000 ms |

Khoảng cách tính trong không gian 3D, chia cho kích thước lòng bàn tay (cổ tay → MCP ngón giữa); x và z được nhân với tỉ lệ khung hình.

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
