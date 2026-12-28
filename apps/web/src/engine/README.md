# engine/

Code chạy theo từng frame: MediaPipe, Canvas, Web Worker, WebRTC (issue #10, #14, #15, #16).

**Quy tắc: code ở đây là TypeScript thuần, không import Vue.**

Vue theo dõi object trong `ref()`/`reactive()` bằng cách bọc chúng trong Proxy. Với 21 landmarks × 15–60 lần mỗi giây, việc này làm giảm FPS. Một số object của trình duyệt như `RTCPeerConnection` hoặc `MediaStream` còn có thể lỗi khi bị bọc.

Cách nối engine với Vue:

- Component giữ engine trong biến thường hoặc `shallowRef()`, không dùng `ref()`.
- Engine tự vẽ lên `<canvas>` và báo kết quả qua callback.
- Chỉ đưa vào `ref()` những giá trị nhỏ cần hiển thị, ví dụ số rep, và chỉ khi giá trị đó thay đổi.
- Component gọi hàm dừng của engine trong `onUnmounted()` để tắt camera và worker.

| Thư mục | Nội dung |
| --- | --- |
| `ai/` | #14, #15: MediaPipe trong Web Worker, chọn tay, evaluator, phản hồi (xem `ai/README.md`) |
| `live/` | #16: camera và micro (`media.ts`), 4 chế độ hiển thị (`displayModes.ts`), tiến độ hiệp/lần (`sessionProgress.ts`), `resultMetrics` của phiên (`sessionMetrics.ts`) |
