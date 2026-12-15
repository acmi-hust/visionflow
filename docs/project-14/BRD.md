# Business Requirements Document (BRD)

**Đề tài 14:** Hệ thống Streaming và xử lý ảnh realtime

**Học phần:** Lập trình Web  

**Thời gian thực hiện:** 5–6 tuần

**Phiên bản:** 1.0 – Proposal

## 1. Tổng quan dự án (Project Overview)

**Tên đề tài:** Xây dựng hệ thống Web Streaming và xử lý ảnh thời gian thực ứng dụng AI trong hỗ trợ theo dõi phục hồi chức năng từ xa ( Web-based Real-time Video Streaming and AI Image Processing System for Remote Rehabilitation Monitoring )

![Screenshot 2026-12-15 at 13.46.05.png](Business%20Requirements%20Document%20(BRD)/Screenshot_2026-12-15_at_13.46.05.png)

### Bối cảnh

Trong quá trình phục hồi chức năng tại nhà, bệnh nhân có thể gặp khó khăn khi tập luyện mà không có sự giám sát trực tiếp. Bác sĩ cũng khó theo dõi quá trình thực hiện bài tập và tiến độ vận động của từng bệnh nhân.

VisionFlow là nền tảng web cho phép bệnh nhân tập luyện qua camera, bác sĩ giám sát từ xa, AI phân tích chuyển động realtime và hệ thống lưu kết quả để xem lại sau phiên tập.

### Mục tiêu

- Livestream giữa bệnh nhân và bác sĩ qua Internet.
- Xử lý ảnh, filter và phân tích chuyển động bằng AI theo thời gian thực.
- Tạo, tùy chỉnh và giao bài tập cho từng bệnh nhân.
- Lưu và phát lại dữ liệu chuyển động dưới dạng skeleton thay vì video gốc.
- Quản lý lịch sử và theo dõi tiến độ tập luyện.
- Đáp ứng đầy đủ các tiêu chí đánh giá học phần Lập trình Web.

### Sản phẩm tham khảo

| Sản phẩm | Nội dung tham khảo |
| --- | --- |
| OBS Studio Web | Video streaming |
| Snap Camera | Filter và AI overlay realtime |
| Kemtai | AI-assisted rehabilitation, Custom Exercise, Skeletal Replay |

## 2. Người dùng và quy trình nghiệp vụ (Business Workflow)

### Đối tượng sử dụng

| Người dùng | Vai trò |
| --- | --- |
| Doctor – Bác sĩ / Chuyên viên | Quản lý bệnh nhân, tạo và giao bài tập, giám sát trực tiếp, xem lại kết quả |
| Patient – Bệnh nhân | Tiếp nhận bài tập, tập luyện với camera, nhận phản hồi AI và theo dõi tiến độ |
| Admin – Quản trị viên | Quản lý tài khoản, phân quyền và vận hành hệ thống |

### Hai chế độ hoạt động

- **Live Supervised Exercise:** Bệnh nhân cho phép bác sĩ tham gia phiên livestream 1:1 để theo dõi video và kết quả AI trực tiếp từ xa.
- **Self-guided Exercise:** Bệnh nhân tự tập với phản hồi AI mà không cần bác sĩ online. Bác sĩ có thể xem lại kết quả sau phiên tập.

### Quy trình nghiệp vụ

![image.png](Business%20Requirements%20Document%20(BRD)/image.png)

## 3. Yêu cầu chức năng (Functional Requirements)

| Module | Chức năng cần hoàn thành |
| --- | --- |
| User Management | Đăng nhập, đăng xuất, quản lý tài khoản và phân quyền |
| Patient Management | Quản lý danh sách bệnh nhân và hồ sơ tập luyện |
| Exercise Management | Quản lý thư viện, upload video, tùy chỉnh và giao bài tập |
| Live Studio | Thu nhận camera, tạo và tham gia phiên livestream 1:1, quản lý trạng thái kết nối |
| Realtime Image Processing | Resize, filter, skeleton overlay và chuyển đổi chế độ hiển thị |
| AI Motion Analysis | Hand tracking, trích xuất 21 landmarks, phân tích chuyển động, đếm số lần và phản hồi realtime |
| Session Management | Quản lý phiên tập độc lập và phiên có giám sát |
| Skeletal Replay | Ghi và phát lại dữ liệu skeleton theo thời gian |
| Progress Dashboard | Lịch sử, số phiên, thời lượng và mức độ hoàn thành bài tập |

### 3.1. AI-enhanced Live Streaming

Đây là chức năng cốt lõi của đề tài 14. Hệ thống truyền video qua WebRTC và truyền kết quả AI qua WebSocket.

Hỗ trợ bốn chế độ hiển thị:

| Chế độ | Nội dung |
| --- | --- |
| Original Video | Livestream video gốc |
| Processed Video | Livestream video đã áp dụng filter |
| AI Overlay | Video kết hợp skeleton và kết quả phân tích |
| Skeleton Only | Dừng truyền video gốc, chỉ truyền và hiển thị dữ liệu skeleton |

### 3.2. Custom Exercise Builder

Bác sĩ có thể tạo bài tập riêng và giao cho từng bệnh nhân.

| Thông tin cấu hình | Nội dung |
| --- | --- |
| Exercise Name | Tên bài tập |
| Description | Hướng dẫn thực hiện |
| Reference Video | Video hướng dẫn do bác sĩ upload |
| Exercise Type | Dạng động tác hệ thống hỗ trợ |
| Target Hand | Tay trái hoặc tay phải |
| Repetitions & Sets | Số lần và số hiệp |
| Hold Duration | Thời gian giữ tư thế |
| Evaluation Rules | Điều kiện đánh giá có sẵn |
| Assigned Patient | Bệnh nhân được giao bài tập |

Trong phạm vi học phần, AI đánh giá dựa trên những dạng động tác và quy tắc đã được hỗ trợ. Hệ thống chưa tự động học mọi động tác mới từ video upload.

### 3.3. Skeletal Replay

Thay vì lưu video gốc của bệnh nhân, hệ thống lưu dữ liệu chuyển động được trích xuất bởi AI:

- Tọa độ XYZ của 21 landmarks bàn tay.
- Timestamp, thông tin tay trái/phải và trạng thái tracking.
- Số lần thực hiện và kết quả phiên tập.

Bác sĩ có thể phát lại skeleton với các chức năng play, pause và tua theo timeline.

Tính năng giúp giảm dung lượng lưu trữ, hạn chế thu thập hình ảnh cá nhân và hỗ trợ xem lại chuyển động. Video hướng dẫn do bác sĩ upload được lưu riêng.

### 3.4. Phạm vi MVP

| Mức độ | Phạm vi |
| --- | --- |
| Bắt buộc – Must Have | Các module trên, livestream 1:1, filter, Skeletal Replay 2D và hai dạng bài tập minh họa |
| Nên có – Should Have | Bài tập thứ ba, nhận xét của bác sĩ, export JSON/CSV |
| Mở rộng – Could Have | Skeleton 3D, so sánh chuyển động với mẫu |
| Ngoài phạm vi | Huấn luyện AI mới, gọi video nhiều người, tự động hiểu bài tập bất kỳ, chẩn đoán và đánh giá lâm sàng |

Hai dạng bài tập minh họa bắt buộc:

- Nắm và mở bàn tay.
- Gập và duỗi ngón tay.

Sử dụng model AI có sẵn kết hợp rule-based analysis, không yêu cầu huấn luyện mô hình mới. Khi mất tracking, hệ thống tạm dừng đánh giá và đếm số lần thực hiện.

## 4. Kiến trúc kỹ thuật (System Architecture)

### 4.1. Kiến trúc tổng quan

![download (2).svg](Business%20Requirements%20Document%20(BRD)/download_(2).svg)

Hệ thống sử dụng kiến trúc **Modular Monolith**:

- **Client-side AI:** MediaPipe chạy trên thiết bị bệnh nhân, không cần GPU server
- **WebRTC:** Truyền video giữa hai thiết bị, trực tiếp hoặc qua TURN relay
- **WebSocket:** Truyền metadata AI, trạng thái và signaling.
- **FastAPI:** Xử lý nghiệp vụ, API, xác thực và phân quyền.
- **Storage:** Lưu dữ liệu skeleton và video hướng dẫn, không lưu video tập luyện gốc.

Kiến trúc này không yêu cầu GPU server riêng, giúp giảm chi phí và độ phức tạp triển khai.

### 4.2. AI Pipeline

![Screenshot 2026-12-15 at 13.46.59.png](Business%20Requirements%20Document%20(BRD)/Screenshot_2026-12-15_at_13.46.59.png)

### 4.3. Conceptual ERD

Cùng một bài tập có thể được cá nhân hóa cho nhiều bệnh nhân. Mỗi bệnh nhân có thể thực hiện nhiều phiên tập khác nhau.

![Screenshot 2026-12-15 at 14.11.41.png](Business%20Requirements%20Document%20(BRD)/Screenshot_2026-12-15_at_14.11.41.png)

Hệ thống tổ chức dữ liệu xoay quanh người dùng, bài tập, phiên tập luyện và dữ liệu chuyển động được trích xuất từ video. 

Dữ liệu nghiệp vụ được lưu trong *PostgreSQL.* Video hướng dẫn và chuỗi dữ liệu skeleton được lưu trong *Private File Storage*, liên kết với database thông qua metadata. Video tập luyện gốc của bệnh nhân không được lưu trữ.

| Thực thể | Dữ liệu quản lý |
| --- | --- |
| Users | Tài khoản và vai trò Doctor, Patient, Admin |
| Care Relationships | Quan hệ quản lý giữa bác sĩ và bệnh nhân |
| Exercises | Thông tin bài tập, video hướng dẫn và điều kiện đánh giá |
| Exercise Assignments | Bài tập được giao và thông số riêng cho từng bệnh nhân |
| Exercise Sessions | Phiên tập độc lập hoặc có giám sát, thời gian và kết quả thực hiện |
| Motion Records | Dữ liệu skeleton, timestamp và thông tin phục vụ replay |

![download (4).svg](Business%20Requirements%20Document%20(BRD)/download_(4).svg)

Mô hình trên thể hiện các thực thể và quan hệ nghiệp vụ chính. Thiết kế database chi tiết sẽ được thực hiện trong giai đoạn phát triển hệ thống.

### 4.4. Technology Stack

| Thành phần | Công nghệ dự kiến |
| --- | --- |
| Frontend | React, TypeScript, Tailwind CSS |
| Backend | FastAPI, Python |
| Database | PostgreSQL |
| Video Streaming | WebRTC, STUN/TURN |
| Realtime Communication | WebSocket |
| Image Processing | OpenCV.js / Canvas API |
| AI / Computer Vision | MediaPipe |
| Visualization | HTML Canvas, Recharts |
| Deployment | Docker Compose, Nginx |
| CI/CD | GitHub Actions |
| Security | OWASP ZAP, Trivy, ModSecurity WAF, Firewall |
| Monitoring | Prometheus, Grafana |
| Project Management | Trello, GitHub |

## 5. Giao diện dự kiến (User Interfaces)

| Màn hình | Nội dung chính |
| --- | --- |
| Doctor Dashboard | Danh sách bệnh nhân, bài tập, lịch sử và tiến độ |
| Patient Dashboard | Bài tập được giao, hướng dẫn và bắt đầu phiên tập |
| Exercise Builder | Upload video mẫu, cấu hình và giao bài tập |
| Live Studio | Livestream, filter, skeleton, phản hồi AI và số lần tập |
| Replay Studio | Phát lại skeleton, timeline và kết quả phiên tập |
| Admin Dashboard | Quản lý tài khoản và trạng thái hệ thống |

Mockup gồm Doctor Dashboard, Live Studio, Exercise Builder và Replay Studio:

![VisionFlow_Mockup.png](Business%20Requirements%20Document%20(BRD)/VisionFlow_Mockup.png)

## 6. Yêu cầu phi chức năng và tiêu chí đánh giá

### 6.1. Non-functional Requirements

| Yêu cầu | Nội dung |
| --- | --- |
| Usability | Giao diện trực quan, dễ thao tác |
| Responsive | Hỗ trợ desktop và mobile |
| Performance | Video và AI hoạt động realtime; đo FPS và latency |
| Security | HTTPS, xác thực, phân quyền, bảo vệ API, kiểm soát file upload |
| Privacy | Bệnh nhân đồng ý trước khi livestream; không lưu video tập luyện gốc; kiểm soát quyền truy cập và xóa dữ liệu |
| Availability | Website hoạt động online, giám sát trạng thái dịch vụ |
| Maintainability | Source code module hóa và có tài liệu triển khai |

Mục tiêu hiệu năng: tối thiểu một phiên livestream giữa hai mạng khác nhau, video 15–30 FPS tùy điều kiện, AI khoảng 10 FPS trở lên trên thiết bị kiểm thử. Các chỉ số cần được benchmark thực tế.

Dự án là nguyên mẫu hỗ trợ theo dõi tập luyện, không thay thế bác sĩ hoặc thực hiện đánh giá lâm sàng. Sử dụng dữ liệu demo có sự đồng ý của người tham gia.

### 6.2. Đối chiếu tiêu chí chấm điểm

| Tiêu chí | Điểm | Phương án đáp ứng và nghiệm thu |
| --- | --- | --- |
| **A. Chất lượng sản phẩm** | **35** |  |
| Giao diện đẹp | 5 | UI thống nhất, trực quan |
| Responsive | 5 | Kiểm thử desktop và mobile |
| Backend đa dạng | 20 | Quản lý người dùng, bệnh nhân, bài tập, session, upload, replay, analytics |
| Độ phức tạp công nghệ | 5 | WebRTC, WebSocket, realtime image processing |
| **B. Báo cáo và trình bày** | **20** |  |
| Báo cáo | 10 | Báo cáo 10–20 trang |
| Trả lời câu hỏi | 10 | Demo và giải thích kiến trúc, công nghệ |
| **C. Tổ chức nhóm** | **20** |  |
| Phân công đồng đều | 10 | Trello, task assignment, quản lý tiến độ |
| GitHub commit | 10 | Tất cả thành viên commit code hằng tuần  |
| **D. Bảo mật và vận hành** | **25** |  |
| Online + CI/CD | 5 | Website HTTPS, pipeline build/test/deploy |
| Rà quét lỗ hổng | 5 | OWASP ZAP, Trivy, khắc phục và quét lại |
| Firewall/WAF/Hardening | 10 | Cấu hình và kiểm thử bảo vệ máy chủ |
| Monitoring và cảnh báo | 5 | Logs, metrics, uptime và alerts |
| **Tổng điểm cơ bản** | **100** |  |
| **AI có ý nghĩa** | **+5 Bonus** | Quy trình sử dụng AI phù hợp (token,… ) . Hand tracking, motion analysis, feedback, skeletal replay |

Mục tiêu là đáp ứng toàn bộ rubric và cung cấp minh chứng nghiệm thu tương ứng. 

## 7. Kế hoạch triển khai (Implementation Roadmap)

| Tuần | Nội dung | Kết quả cần đạt |
| --- | --- | --- |
| 1 | UI/UX, kiến trúc, database, GitHub, Docker, thử nghiệm WebRTC và MediaPipe | Website khung online, kết nối thử hai thiết bị |
| 2 | Authentication, quản lý bệnh nhân, bài tập, livestream | Streaming và backend cơ bản |
| 3 | AI integration, filter, overlay, WebSocket, phân tích động tác | Livestream tích hợp AI realtime |
| 4 | Custom Exercise, Skeleton Recording, Replay, Dashboard | Hoàn thành MVP |
| 5 | Responsive, security scan, WAF, monitoring, testing và báo cáo | Sản phẩm sẵn sàng nghiệm thu |
| 6 | Benchmark, sửa lỗi, hoàn thiện tài liệu, luyện demo | Final Release |

![Screenshot 2026-12-15 at 13.47.27.png](Business%20Requirements%20Document%20(BRD)/Screenshot_2026-12-15_at_13.47.27.png)

### Tổ chức công việc

Chia thành ba mảng kỹ thuật có thể phát triển song song:

- **Frontend & Streaming:** React, UI/UX, WebRTC, Live Studio.
- **Backend & Business Logic:** FastAPI, database, authentication, quản lý bài tập và phiên tập.
- **AI & Data Processing:** MediaPipe, motion analysis, skeleton recording và replay.

CI/CD, bảo mật, kiểm thử, quản lý nhóm và commit GitHub được thực hiện xuyên suốt dự án.

### Rủi ro và phương án kiểm soát

| Rủi ro | Phương án |
| --- | --- |
| WebRTC không kết nối được giữa hai mạng | Thử nghiệm từ tuần 1, chuẩn bị STUN/TURN |
| AI làm giảm FPS | Giảm độ phân giải và tần suất inference |
| Nhận dạng động tác thiếu ổn định | Giới hạn hai dạng bài tập, sử dụng rule-based |
| Không đủ thời gian tích hợp | Thống nhất API và database từ đầu |
| Thiếu tiêu chí bảo mật và vận hành | Triển khai CI/CD, WAF và monitoring từ sớm |

**Điều kiện khả thi:** Nhóm có thể phát triển song song các mảng kỹ thuật, sử dụng AI có sẵn và có môi trường triển khai online phù hợp.

**Kết quả bàn giao:** Website online, source code GitHub, tài liệu hướng dẫn triển khai, báo cáo môn học và minh chứng kiểm thử, bảo mật, vận hành, quản lý nhóm.