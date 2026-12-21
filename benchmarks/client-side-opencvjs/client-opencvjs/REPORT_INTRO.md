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

<!-- limitations -->
- Hai cấu hình desktop chạy trên cùng một laptop, Chrome headless điều khiển bằng Puppeteer. Cấu hình "GPU tích hợp" chỉ đổi GPU mà trình duyệt dùng; CPU giữ nguyên.
- Trên GPU tích hợp, CPU và GPU dùng chung bộ nhớ và giới hạn công suất, nên số đo dao động giữa các lượt nhiều hơn trên GPU rời.
- Mỗi cấu hình được đo một lượt 30 giây (sau 5 giây khởi động); chưa lặp lại để tính độ lệch giữa các lượt.
- OpenCV.js dùng bản build `@techstark/opencv-js` không có WASM SIMD, heap cố định 128 MB.
- Video mẫu là bộ tạm lấy từ Wikimedia Commons (`common/videos/SOURCES.md`); `hand_2tay_thieu_sang.mp4` là bản làm tối nhân tạo của `hand_2tay_dem_ngon.mp4`. Tỉ lệ phát hiện tay chỉ có giá trị tham khảo vì bối cảnh quay khác ứng dụng thật.
