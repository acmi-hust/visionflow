# modules/sessions/

Phiên tập của bệnh nhân (#16): Pre-session → Live Studio → tổng kết, trên trang `/sessions?assignmentId=…` (chỉ bệnh nhân, layout `focus`). Bệnh nhân mở trang từ nút "Bắt đầu tập" trong "Bài tập của tôi".

| File | Nội dung |
| --- | --- |
| `SessionsPage.vue` | Trang và các bước `setup` → `live` → `summary`; gọi `sessions.create / updateConsent / complete` |
| `useSessionMedia.ts` | Camera, micro, vòng vẽ `requestAnimationFrame`, kiểm tra thiết bị, `AiEngine` |
| `components/PreSessionPanel.vue` | Thông tin bài tập, kiểm tra camera và micro, chế độ hiển thị, consent, nút bắt đầu |
| `components/LiveStudioPanel.vue` | Hiệp, lần trong hiệp, chế độ hiển thị, consent, nút kết thúc |
| `components/SessionSummary.vue` | Kết quả đã lưu: số lần, thời gian tập, tỉ lệ nhận rõ bàn tay |
| `components/ConsentFields.vue`, `DisplayModePicker.vue` | Hai consent tách riêng (BRD §3.5); 4 chế độ hiển thị |
| `sessionText.ts` | Câu hiển thị cho người tập |

Liên quan: contract `packages/shared/src/session.ts`, API `apps/api/src/modules/sessions/`, engine `engine/ai/` (#14, #15) và `engine/live/`.

## Luồng

| Bước | Giao diện | API |
| --- | --- | --- |
| Mở trang | Tải trước asset MediaPipe, tìm assignment theo `assignmentId` | `assignments.listForPatient` |
| Bật camera và micro | Hỏi quyền; không có micro thì chỉ dùng camera. Chạy engine 3 s không có bài tập: `aiFps` ≥ 10 là "sẵn sàng", thấp hơn là "hơi chậm" (vẫn cho bắt đầu) | |
| Bắt đầu buổi tập | Cấu hình engine theo `exerciseSnapshot` và `targetHand` của assignment | `sessions.create`: `livestreamConsent` true → `supervised`, `waiting`; false → `self_guided`, `active` |
| Trong buổi tập | Đổi consent bất cứ lúc nào | `sessions.updateConsent` (không đổi `mode`) |
| Kết thúc | Tự kết thúc khi đủ `repetitions × sets`, hoặc bấm "Kết thúc buổi tập" và xác nhận. Tắt camera và engine | `sessions.complete` với `resultMetrics` |
| Rời trang giữa buổi | Hỏi xác nhận; phiên không được lưu | |

`sessions.complete` từ chối `durationSeconds` dài hơn thời gian thực của phiên quá 5 s (`BAD_REQUEST`) và phiên đã đóng (`CONFLICT`). Phiên `supervised` chưa có `startTime` thì lấy `createdAt`. Sau `complete`, hồ sơ bệnh nhân và Tổng quan của bác sĩ tính phiên này (`completedSessionCount`, `completionRate`, `lastSessionAt`).

## Kiểm tra

Unit test, chạy từ thư mục gốc repo:

```bash
npx vitest run apps/api/src/modules/sessions apps/web/src/engine/live   # 5 file, 23 test
```

Test API dùng MongoDB trong bộ nhớ (`mongodb-memory-server`), không cần Docker.

Chạy cả luồng: dựng môi trường theo mục "Chạy trên máy" của `README.md` ở gốc repo (`docker compose`, `npm run seed`, `npm run dev`), mở `http://localhost:5173` trên Chrome. Mở bệnh nhân trong cửa sổ ẩn danh để hai tài khoản không dùng chung cookie.

| Bước | Tài khoản | Làm | Kết quả đúng |
| --- | --- | --- | --- |
| 1 | `doctor@visionflow.local` | Bệnh nhân → Demo Patient 1 → "Giao bài tập": Hand Open–Close, tay phải, 5 lần × 2 hiệp | Bài hiện trong "Bài tập đã giao" |
| 2 | `patient1@visionflow.local` | "Bài tập của tôi" → "Bắt đầu tập" → "Bật camera và micro" | Mức micro thay đổi khi nói; sau khoảng 3 s hiện "Thiết bị sẵn sàng" hoặc "hơi chậm" |
| 3 | bệnh nhân | Thử 4 chế độ hiển thị, chọn "Lưu chuyển động", "Bắt đầu buổi tập" | Khung tay vẽ theo tay, hình lật như soi gương; mỗi lần nắm rồi mở tay phải hiện "Hoàn thành lần N"; tay ra khỏi khung thì ngừng đếm |
| 4 | bệnh nhân | Tập đủ 10 lần | Tự chuyển sang tổng kết "10/10", camera tắt |
| 5 | bệnh nhân | Bắt đầu lại với "Chia sẻ hình và tiếng trực tiếp cho bác sĩ"; trong buổi tập bỏ chọn; "Kết thúc buổi tập" → "Kết thúc" | Có hộp xác nhận; tổng kết ghi số lần đã làm |
| 6 | bệnh nhân | Bắt đầu lại, chuyển sang mục khác giữa buổi | Hỏi xác nhận trước khi rời; không lưu kết quả |
| 7 | bác sĩ | Tải lại hồ sơ bệnh nhân và Tổng quan | Phiên đã hoàn thành tăng 2; mức hoàn thành TB và buổi tập gần nhất cập nhật |

Bản ghi trong MongoDB:

```bash
docker exec visionflow-mongodb-1 mongosh --quiet visionflow --eval \
  'db.exercise_sessions.find({}, {_id:0, mode:1, status:1, consent:1, startTime:1, endTime:1, resultMetrics:1}).forEach(printjson)'
```

Bước 4 cho `self_guided`, `completed`. Bước 5 cho `supervised`, `completed`, `livestreamConsent: false`, `startTime` bằng `createdAt`. Bước 6 để lại một phiên `waiting` hoặc `active`.

Không có webcam, hoặc cần kết quả lặp lại được: cho Chrome phát video thật làm camera, xem mục "Kiểm tra" trong `engine/ai/README.md`. Trình duyệt chỉ mở camera trên `localhost` hoặc HTTPS; mở bằng địa chỉ IP trong mạng LAN (điện thoại) cần HTTPS.

Chạy bằng Chrome headless với camera phát clip Mendeley `PD19_HM_R`, API và MongoDB local:

| Lượt | Lời gọi API | Số lần | `durationSeconds` | `validTrackingRatio` |
| --- | --- | --- | --- | --- |
| Tự tập, 5 × 2, tự kết thúc (3 lần chạy) | `create`, `complete` | 10/10 | 4.84–5.34 | 0.972–0.975 |
| Có chia sẻ, rút consent, kết thúc sớm (2 lần chạy) | `create`, `updateConsent`, `complete` | 8/10, 9/10 | 4.69–4.72 | 0.971 |

Chưa có: phía bác sĩ của phiên `supervised` (vào phiên, livestream), làm ở tuần 3.
