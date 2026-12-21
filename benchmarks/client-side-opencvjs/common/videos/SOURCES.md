# Nguồn video mẫu (bộ tạm, 2026-12-19)

Đây là bộ video **tạm** lấy từ Wikimedia Commons để chạy benchmark trước. Khi có clip quay thật
(bệnh nhân / bài tập của dự án) thì thay bằng clip đó, rồi chạy lại `npm run bench`.
Mọi clip đã được chuẩn hoá bằng `tools/prepare_video.sh`: 1280x720, 30 fps, H.264 main, ≤ 5 Mbps, không tiếng.

| File | Nội dung | Dùng cho | Nguồn gốc | Tác giả · Giấy phép |
|---|---|---|---|---|
| `hand_1tay_mudra.mp4` | 1 bàn tay cận cảnh đổi thế tay liên tục (mudra), nền tối, có chữ chèn | **Video chính**: preset chuẩn + quét đầy đủ | [Single hand gestures lesson in Bharatanatyam dance (2018).webm](https://commons.wikimedia.org/wiki/File:Single_hand_gestures_lesson_in_Bharatanatyam_dance_(2018).webm), cắt đoạn 24 s → 54 s | ANTARA BHADRA – SRADDHANJALI · [CC BY 3.0](https://creativecommons.org/licenses/by/3.0) |
| `hand_2tay_dem_ngon.mp4` | 2 bàn tay cận cảnh, đếm ngón, đủ sáng (13 s, phát lặp) | 2 tay, cử động ngón | [Finger-counting in Dutch.webm](https://commons.wikimedia.org/wiki/File:Finger-counting_in_Dutch.webm) | S. Perquin · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `hand_2tay_rua_tay.mp4` | 2 tay chồng nhau, chuyển động nhanh, nhoè, có nước | Ca khó: che khuất + nhoè | [Hand Washing video.webm](https://commons.wikimedia.org/wiki/File:Hand_Washing_video.webm), 30 s đầu | xem trang file · [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0) |
| `hand_2tay_thieu_sang.mp4` | `hand_2tay_dem_ngon` đã **giả lập thiếu sáng** (giảm sáng, gamma 0.55, giảm bão hoà, nhiễu cảm biến) | Ca thiếu sáng | Phái sinh từ Finger-counting in Dutch.webm (`DARKEN=1`) | S. Perquin · CC BY-SA 4.0 (phái sinh) |

Lưu ý:
- Đây là video **không phải của dự án**, chỉ dùng nội bộ để đo hiệu năng. Nếu đưa lên repo chung thì giữ file này
  để ghi công tác giả (CC BY / BY-SA yêu cầu ghi nguồn; bản phái sinh BY-SA cũng phải theo BY-SA).
- Tình huống trong các clip khác app thật (bệnh nhân đối diện camera điện thoại). Số đo hiệu năng vẫn có giá trị,
  nhưng `hand_rate` (tỷ lệ AI thấy tay) chỉ để tham khảo.

Tạo lại từ file gốc:
```bash
START=24 tools/prepare_video.sh "Single_hand_gestures_lesson_in_Bharatanatyam_dance_(2018).webm" hand_1tay_mudra
tools/prepare_video.sh Finger-counting_in_Dutch.webm hand_2tay_dem_ngon
tools/prepare_video.sh Hand_Washing_video.webm hand_2tay_rua_tay
DARKEN=1 tools/prepare_video.sh Finger-counting_in_Dutch.webm hand_2tay_thieu_sang
```
