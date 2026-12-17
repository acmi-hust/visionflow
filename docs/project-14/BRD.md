# Business Requirements Document (BRD)

**Đề tài 14:** Hệ thống Streaming và xử lý ảnh realtime

**Học phần:** Lập trình Web  

**Thời gian thực hiện:** 5–6 tuần

**Phiên bản:** 1.2

## 1. Tổng quan dự án (Project Overview)

**Tên đề tài:** Xây dựng hệ thống Web Streaming và xử lý ảnh thời gian thực ứng dụng AI trong hỗ trợ theo dõi phục hồi chức năng từ xa ( Web-based Real-time Video Streaming and AI Image Processing System for Remote Rehabilitation Monitoring )

![Screenshot 2026-12-15 at 13.46.05.png](Business%20Requirements%20Document%20(BRD)/Screenshot_2026-12-15_at_13.46.05.png)

### Bối cảnh

Trong quá trình phục hồi chức năng tại nhà, bệnh nhân có thể gặp khó khăn khi tập luyện mà không có sự giám sát trực tiếp. Bác sĩ cũng khó theo dõi quá trình thực hiện bài tập và tiến độ vận động của từng bệnh nhân.

VisionFlow là nền tảng web hỗ trợ theo dõi phục hồi chức năng từ xa, cho phép bệnh nhân tập luyện qua camera, trao đổi trực tiếp với bác sĩ thông qua cuộc gọi realtime, nhận phản hồi từ AI và lưu kết quả vận động để xem lại sau phiên tập.

### Mục tiêu

- Hỗ trợ livestream và giao tiếp bằng âm thanh hai chiều giữa bệnh nhân và bác sĩ qua Internet.
- Xử lý ảnh, filter và phân tích chuyển động bằng AI theo thời gian thực.
- Tạo, tùy chỉnh và giao bài tập cho từng bệnh nhân.
- Lưu và phát lại dữ liệu chuyển động dưới dạng skeleton thay vì video gốc.
- Quản lý lịch sử và theo dõi tiến độ tập luyện.
- Bảo vệ quyền riêng tư của bệnh nhân thông qua cơ chế đồng ý chia sẻ dữ liệu, phân quyền truy cập và kiểm soát việc lưu trữ dữ liệu cá nhân.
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
| Doctor – Bác sĩ / Chuyên viên | Quản lý bệnh nhân được phụ trách, tạo và giao bài tập, trao đổi trực tiếp trong phiên tập, xem lại kết quả và theo dõi tiến độ |
| Patient – Bệnh nhân | Tiếp nhận bài tập, chủ động cho phép chia sẻ camera/microphone, tập luyện, nhận phản hồi AI, xem và quản lý dữ liệu cá nhân |
| Admin – Quản trị viên | Tạo và quản lý tài khoản, gán bác sĩ phụ trách bệnh nhân, phân quyền và vận hành hệ thống |

### Hai chế độ hoạt động

**Live Supervised Exercise – Tập luyện có giám sát trực tiếp**

Bệnh nhân và bác sĩ tham gia phiên tập 1:1 qua Internet. Bác sĩ quan sát video, skeleton và kết quả phân tích AI theo thời gian thực, đồng thời trao đổi với bệnh nhân thông qua âm thanh hai chiều để hướng dẫn và điều chỉnh động tác.

Bệnh nhân có quyền bật/tắt microphone, dừng chia sẻ video, chuyển sang chế độ Skeleton Only hoặc kết thúc phiên tập.

**Self-guided Exercise – Tập luyện độc lập**

Bệnh nhân tự thực hiện bài tập được giao mà không cần bác sĩ online. AI theo dõi chuyển động và phản hồi theo các điều kiện đã cấu hình. Kết quả và dữ liệu skeleton được lưu để bệnh nhân và bác sĩ có quyền truy cập xem lại sau phiên tập.

### Quy trình nghiệp vụ

```mermaid
flowchart TD
    A[Admin tạo tài khoản] --> B[Gán bác sĩ phụ trách bệnh nhân]
    B --> C[Bác sĩ tạo và giao bài tập]
    C --> D[Bệnh nhân xem hướng dẫn]
    D --> E{Chọn chế độ tập}
    E -->|Có giám sát| F[Kiểm tra quyền tham gia phòng]
    F --> G{Bệnh nhân đồng ý chia sẻ}
    G -->|Đồng ý| H[Livestream và gọi thoại hai chiều]
    G -->|Từ chối| I[Tự tập nếu đồng ý xử lý AI]
    E -->|Tự tập| I
    H --> J[AI phân tích và phản hồi realtime]
    I --> J
    J --> K[Lưu skeleton và kết quả theo consent]
    K --> L[Xem replay và tiến độ]
    L --> M[Bác sĩ điều chỉnh bài tập]
```

## 3. Yêu cầu chức năng (Functional Requirements)

| Module | Chức năng cần hoàn thành |
| --- | --- |
| User Management | Đăng nhập, đăng xuất, tạo tài khoản và phân quyền Doctor, Patient, Admin |
| Patient Management | Gán bác sĩ phụ trách, quản lý danh sách bệnh nhân và hồ sơ tập luyện |
| Exercise Management | Quản lý thư viện, upload video hướng dẫn, tùy chỉnh và giao bài tập |
| Live Studio | Livestream 1:1, giao tiếp âm thanh hai chiều, quản lý phòng và trạng thái kết nối |
| Realtime Image Processing | Resize, filter, skeleton overlay và chuyển đổi chế độ hiển thị |
| AI Motion Analysis | Hand tracking, trích xuất 21 landmarks, làm mượt chuyển động, đếm số lần và phản hồi realtime |
| Session Management | Quản lý phiên tập độc lập và phiên có giám sát |
| Skeletal Replay | Ghi, lưu trữ và phát lại dữ liệu skeleton theo thời gian |
| Progress Dashboard | Lịch sử, số phiên, thời lượng và mức độ hoàn thành bài tập |
| Privacy & Data Management | Quản lý consent, quyền truy cập và xóa dữ liệu phiên tập |

### 3.1. AI-enhanced Live Streaming

Đây là chức năng cốt lõi của đề tài 14, cho phép bác sĩ theo dõi và tương tác trực tiếp với bệnh nhân trong quá trình tập luyện từ xa.

Hệ thống hỗ trợ:

- Livestream video từ bệnh nhân đến bác sĩ theo mô hình 1:1.
- Giao tiếp âm thanh hai chiều để bác sĩ hướng dẫn bệnh nhân trong phiên tập.
- Bật/tắt microphone, dừng chia sẻ video và kết thúc cuộc gọi.
- Hiển thị kết quả AI, số lần thực hiện và trạng thái tracking theo thời gian thực.
- Kiểm tra quyền truy cập trước khi cho phép người dùng tham gia phòng livestream.

Hỗ trợ bốn chế độ hiển thị:

| Chế độ | Nội dung |
| --- | --- |
| Original Video | Livestream video gốc |
| Processed Video | Livestream video đã áp dụng filter |
| AI Overlay | Video kết hợp skeleton và kết quả phân tích |
| Skeleton Only | Dừng truyền hình ảnh bệnh nhân, chỉ truyền dữ liệu skeleton và kết quả AI; âm thanh có thể tiếp tục nếu bệnh nhân cho phép |

Video và audio được truyền qua WebRTC. WebRTC DataChannel được ưu tiên sử dụng để truyền skeleton và kết quả AI realtime. WebSocket phục vụ signaling, quản lý phòng và trạng thái kết nối. *Realtime Chat và video chiều từ bác sĩ đến bệnh nhân là các chức năng mở rộng nếu tiến độ cho phép.*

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

Video hướng dẫn được xử lý sang định dạng MP4 (H.264) và tạo thumbnail để đảm bảo khả năng phát trên các trình duyệt và thiết bị khác nhau. Bác sĩ có thể theo dõi trạng thái xử lý video trước khi sử dụng bài tập.

Khi giao bài tập, hệ thống lưu lại nội dung, video hướng dẫn, quy tắc đánh giá và các thông số được cá nhân hóa tại thời điểm giao. Việc chỉnh sửa bài tập mẫu sau đó không tự động làm thay đổi bài tập đã giao cho bệnh nhân.

### 3.3. Skeletal Replay

Thay vì lưu video gốc của bệnh nhân, hệ thống lưu dữ liệu chuyển động được trích xuất bởi AI:

- Tọa độ XYZ của 21 landmarks bàn tay.
- Timestamp, thông tin tay trái/phải và trạng thái tracking.
- Số lần thực hiện và kết quả phiên tập.

Sau khi phiên tập kết thúc, dữ liệu skeleton được hậu xử lý để tổng hợp các chỉ số vận động, nén dữ liệu và chuẩn bị cho chức năng replay.

Người dùng có quyền truy cập có thể xem lại chuyển động, thời gian thực hiện, số lần hoàn thành và các chỉ số được hệ thống ghi nhận.

Dữ liệu skeleton vẫn được xem là dữ liệu cá nhân cần được bảo vệ, mặc dù không chứa hình ảnh video gốc của bệnh nhân. Bệnh nhân có quyền yêu cầu xóa dữ liệu phiên tập và skeleton tương ứng.

### 3.4. Phạm vi MVP

| Mức độ | Phạm vi |
| --- | --- |
| Must Have – Bắt buộc | Các module nghiệp vụ chính, livestream 1:1, audio hai chiều, filter, AI Motion Analysis, Custom Exercise, Skeletal Replay 2D, consent, phân quyền và quản lý dữ liệu cá nhân |
| Should Have – Nên có | Realtime Chat, video hai chiều, bài tập thứ ba, nhận xét của bác sĩ, export JSON/CSV |
| Could Have – Mở rộng | Skeleton 3D, so sánh chuyển động với mẫu, phân tích vận động nâng cao |
| Out of Scope – Ngoài phạm vi | Huấn luyện AI mới, gọi video nhiều người, tự động hiểu bài tập bất kỳ, chẩn đoán và đánh giá lâm sàng |

Hai dạng bài tập minh họa bắt buộc:

- Hand Open - Close : Nắm và mở bàn tay theo chu kỳ
    
    Phương pháp đánh giá dự kiến: Góc gập ngón tay, trạng thái Open/Close
    

![image.png](Business%20Requirements%20Document%20(BRD)/image.png)

- Thumb Opposition : Chạm đầu ngón cái vào đầu các ngón tay theo thứ tự
    
    Phương pháp đánh giá dự kiến: Khoảng cách chuẩn hoá giữa các landmarks, kiểm tra thứ tự ngón tay 
    
    ![image.png](Business%20Requirements%20Document%20(BRD)/image%201.png)
    

Hệ thống sử dụng model AI có sẵn kết hợp rule-based analysis. Áp dụng kỹ thuật làm mượt landmarks, kiểm tra trạng thái chuyển tiếp và chống đếm lặp để hạn chế sai số do rung hoặc nhiễu tracking.

Khi mất tracking, hệ thống tạm dừng đánh giá và không tiếp tục đếm số lần thực hiện.

### 3.5. Privacy & Personal Data Management

Hệ thống đảm bảo bệnh nhân có quyền kiểm soát việc chia sẻ, lưu trữ và sử dụng dữ liệu cá nhân trong quá trình tập luyện.

| Yêu cầu | Mô tả |
| --- | --- |
| Consent Management | Bệnh nhân xác nhận đồng ý trước khi chia sẻ video, audio và lưu dữ liệu vận động |
| Access Control | Chỉ bệnh nhân và bác sĩ được phân quyền mới có thể truy cập hồ sơ tập luyện tương ứng |
| Live Room Authorization | Kiểm tra quyền tham gia phòng livestream; không cho phép người dùng ngoài phiên truy cập trái phép |
| Privacy Mode | Bệnh nhân có thể dừng truyền video, chuyển sang Skeleton Only hoặc tắt microphone |
| Data Minimization | Chỉ thu thập thông tin cần thiết phục vụ tập luyện; không lưu video và audio gốc của bệnh nhân |
| Data Deletion | Bệnh nhân có thể yêu cầu xóa phiên tập, kết quả và file skeleton tương ứng |
| Private Storage | Dữ liệu được lưu trữ riêng tư, không cung cấp đường dẫn công khai |

**Nguyên tắc xử lý dữ liệu:**

- Sự đồng ý chia sẻ video/audio trực tiếp và sự đồng ý lưu dữ liệu skeleton được quản lý riêng.
- Nếu bệnh nhân không đồng ý livestream, bệnh nhân có thể lựa chọn tập độc lập nếu đồng ý xử lý AI.
- Nếu bệnh nhân không đồng ý lưu dữ liệu vận động, hệ thống chỉ cung cấp phản hồi realtime và không lưu skeleton để replay.
- Khi bệnh nhân rút lại sự đồng ý chia sẻ trong phiên tập, hệ thống phải dừng kênh truyền dữ liệu tương ứng.
- Khi xóa phiên tập, hệ thống xóa dữ liệu nghiệp vụ liên quan trong database và các file tương ứng trên storage.
- Dữ liệu cá nhân, video, skeleton và thông tin xác thực không được đưa vào log giám sát hệ thống.

![Screenshot 2026-12-17 at 15.18.57.png](Business%20Requirements%20Document%20(BRD)/Screenshot_2026-12-17_at_15.18.57.png)

Trong phạm vi học phần, hệ thống chỉ sử dụng dữ liệu thử nghiệm có sự đồng ý của người tham gia.

## 4. Kiến trúc kỹ thuật (System Architecture)

### 4.1. Kiến trúc tổng quan

```mermaid
flowchart TD
    subgraph P[Patient Client - Vue 3]
        C[Camera and Microphone]
        AI[MediaPipe and Image Processing]
        REC[Skeleton Recorder]
        C --> AI
        AI --> REC
    end

    subgraph D[Doctor Client - Vue 3]
        LIVE[Live Studio]
        UI[Exercise Builder]
        REPLAY[Replay and Analytics]
    end

    C -->|Patient Video| LIVE
    C <-->|Two-way Audio - WebRTC| LIVE
    AI -->|DataChannel| LIVE

    T[Cloudflare STUN and TURN]
    P -.-> T
    D -.-> T

    P <-->|oRPC and WebSocket| G[Caddy - HTTPS - Coraza WAF]
    D <-->|oRPC and WebSocket| G

    G <--> B[Node.js and oRPC Backend]
    B <--> DB[(MongoDB)]
    B <--> R[(Redis)]
    B -->|Authorize and Presign| S[(Cloudflare R2)]

    P <-->|Presigned URL| S
    D <-->|Presigned URL| S

    R --> W[BullMQ Workers]
    W --> F[FFmpeg Transcode]
    W --> M[Skeleton Post-processing]
    F --> S
    M --> S
    W --> DB

    B -.-> O[Datadog Monitoring]
    W -.-> O
```

Hệ thống dự kiến sử dụng kiến trúc Modular Monolith kết hợp Background Workers, ưu tiên TypeScript xuyên suốt frontend và backend.

- **Frontend:** Vue 3, TypeScript và Tailwind CSS, phụ trách giao diện, camera capture, xử lý video, AI và visualization.
- **Backend:** Node.js và oRPC, xử lý API, authentication, phân quyền, nghiệp vụ và quản lý phiên.
- **Realtime Communication:** WebRTC truyền video, audio và AI metadata qua DataChannel; WebSocket phục vụ signaling và quản lý phòng.
- **AI Processing:** Ưu tiên xử lý trên trình duyệt bằng MediaPipe, Canvas/WebGL và Web Worker. Phương án chính thức được lựa chọn sau benchmark tuần 1.
- **Database:** MongoDB lưu dữ liệu nghiệp vụ và metadata.
- **Private File Storage:** Cloudflare R2 lưu video hướng dẫn và dữ liệu skeleton, sử dụng Presigned URL.
- **Background Processing:** Redis và BullMQ quản lý các tác vụ xử lý video, skeleton và metrics sau phiên tập.
- **Infrastructure:** Docker, Caddy, Coraza WAF, Cloudflare TURN, GitHub Actions và Datadog.

Kiến trúc ưu tiên giảm tải server trong quá trình livestream, đồng thời tách các tác vụ xử lý nền khỏi luồng tương tác realtime.

### 4.2. AI Pipeline

```mermaid
flowchart TD
    A[Camera Frames] --> B[MediaPipe Hand Landmarker]
    B --> C[21 Hand Landmarks]
    C --> D{Tracking Valid}
    D -->|No| E[Pause Evaluation]
    D -->|Yes| F[Landmark Smoothing]
    F --> G[Feature Extraction]
    G --> H[Rule-based State Machine]
    H --> I[Realtime Feedback and Rep Counting]
    I --> J[WebRTC DataChannel]
    J --> K[Doctor Live Studio]

    C --> L[Skeleton Recorder]
    D --> L
    I --> L
    L -->|Storage Consent| M[Cloudflare R2]
    M --> N[BullMQ Post-processing]
    N --> O[Session Metrics]
    N --> P[Skeletal Replay]
```

**Performance Benchmark – Tuần 1**

Thực hiện prototype để so sánh các phương án xử lý ảnh và AI:

| Phương án | Mô tả |
| --- | --- |
| Client-side Lightweight | MediaPipe kết hợp Canvas/WebGL và Web Worker |
| Client-side OpenCV.js | Đánh giá khả năng chạy MediaPipe kết hợp OpenCV.js trên trình duyệt |
| Server-side Processing | Truyền frame lên server để xử lý tập trung và nhận kết quả AI |

Các tiêu chí đánh giá gồm video FPS, AI inference FPS, end-to-end latency, CPU/GPU utilization, memory usage, network bandwidth và khả năng hoạt động trên mobile.

Ưu tiên lựa chọn phương án client-side nếu đáp ứng yêu cầu realtime. Server-side Processing chỉ được xem xét với sự đồng ý truyền hình ảnh lên server và không được sử dụng để gửi ảnh bệnh nhân trong chế độ Skeleton Only.

Kết quả benchmark được sử dụng để chốt kiến trúc AI Processing trước khi triển khai chính thức.

### 4.3. Simplified Data Model (MongoDB)

Hệ thống sử dụng MongoDB với mô hình document-based, tổ chức dữ liệu xoay quanh người dùng, bài tập, bài tập được giao và phiên tập luyện.

| Collection | Dữ liệu quản lý |
| --- | --- |
| Users | Tài khoản, vai trò, thông tin người dùng và bác sĩ phụ trách bệnh nhân |
| Exercises | Bài tập mẫu, referenceVideo và evaluationRules |
| ExerciseAssignments | Bài tập được giao, bác sĩ, bệnh nhân, snapshot nội dung và thông số cá nhân hóa |
| ExerciseSessions | Thông tin phiên tập, consent, trạng thái, kết quả, metrics và metadata của skeleton |

```mermaid
erDiagram
    USERS ||--o{ USERS : supervises
    USERS ||--o{ EXERCISES : creates
    USERS ||--o{ EXERCISE_ASSIGNMENTS : receives
    USERS ||--o{ EXERCISE_ASSIGNMENTS : assigns
    EXERCISES ||--o{ EXERCISE_ASSIGNMENTS : referenced_by
    EXERCISE_ASSIGNMENTS ||--o{ EXERCISE_SESSIONS : generates

    USERS {
        ObjectId _id
        string name
        string email
        string passwordHash
        string role
        ObjectId assignedDoctorId
    }

    EXERCISES {
        ObjectId _id
        ObjectId doctorId
        string name
        string exerciseType
        object referenceVideo
        object evaluationRules
    }

    EXERCISE_ASSIGNMENTS {
        ObjectId _id
        ObjectId exerciseId
        ObjectId doctorId
        ObjectId patientId
        object exerciseSnapshot
        object configuration
        string status
    }

    EXERCISE_SESSIONS {
        ObjectId _id
        ObjectId assignmentId
        ObjectId patientId
        ObjectId doctorId
        string mode
        object consent
        object resultMetrics
        object motionRecord
        datetime startTime
        datetime endTime
        string status
    }
```

Trong phạm vi MVP, mỗi bệnh nhân được gán một bác sĩ phụ trách chính, không cần collection CareRelationships riêng.

ExerciseAssignment lưu snapshot của bài tập và thông số tại thời điểm giao. MotionRecord được embed trong ExerciseSession dưới dạng metadata.

Video hướng dẫn và raw skeleton frames được lưu trên Cloudflare R2 thay vì embed trực tiếp vào MongoDB. Database chỉ lưu thông tin tham chiếu, object key và kết quả tổng hợp.

Mô hình dữ liệu có thể được mở rộng sau khi nhóm thống nhất các yêu cầu nghiệp vụ chi tiết.

### 4.4. Technology Stack

| Thành phần | Công nghệ dự kiến |
| --- | --- |
| Frontend | Vue 3, TypeScript, Tailwind CSS |
| Backend | Node.js, TypeScript, oRPC, OpenAPI |
| Database | MongoDB |
| Camera & Audio Capture | MediaDevices API |
| Video & Audio Streaming | WebRTC |
| Realtime AI Metadata | WebRTC DataChannel |
| Signaling & Room Management | WebSocket |
| STUN/TURN | Cloudflare Realtime TURN |
| Image Processing | Canvas API, WebGL, Web Worker, OpenCV.js (benchmark) |
| AI / Computer Vision | MediaPipe Hand Landmarker |
| Visualization | HTML Canvas, Chart.js hoặc ECharts |
| Private File Storage | Cloudflare R2, S3-compatible API, Presigned URL |
| Queue & Background Worker | Redis, BullMQ |
| Video Processing | FFmpeg |
| Deployment | Docker Compose |
| Reverse Proxy | Caddy, Automatic HTTPS |
| WAF | Coraza WAF, OWASP Core Rule Set |
| Security Scanning | OWASP ZAP, Trivy |
| Server Protection | Firewall, Server Hardening |
| CI/CD | GitHub Actions |
| Monitoring | Datadog |
| Project Management | GitHub Projects, Issues, Pull Requests |

## 5. Giao diện dự kiến (User Interfaces)

| Màn hình | Nội dung chính |
| --- | --- |
| Login | Đăng nhập và xác thực |
| Doctor Dashboard | Danh sách bệnh nhân, bài tập, lịch sử và tiến độ |
| Patient Dashboard | Bài tập được giao, video hướng dẫn và bắt đầu phiên tập |
| Exercise Builder | Upload video mẫu, trạng thái xử lý video, cấu hình và giao bài tập |
| Pre-session Setup | Kiểm tra camera, microphone, lựa chọn chế độ và xác nhận consent |
| Live Studio | Livestream, audio hai chiều, filter, skeleton, phản hồi AI, điều khiển microphone và quyền riêng tư |
| Replay Studio | Phát lại skeleton, timeline, kết quả và chỉ số phiên tập |
| Session History | Lịch sử tập luyện, xem chi tiết và yêu cầu xóa dữ liệu |
| Admin Dashboard | Tạo tài khoản, phân quyền, gán bác sĩ – bệnh nhân |

Mockup gồm Doctor Dashboard, Live Studio, Exercise Builder và Replay Studio:

![VisionFlow_Mockup.png](Business%20Requirements%20Document%20(BRD)/VisionFlow_Mockup.png)

## 6. Yêu cầu phi chức năng và tiêu chí đánh giá

### 6.1. Non-functional Requirements

| Yêu cầu | Nội dung |
| --- | --- |
| Usability | Giao diện trực quan, dễ thao tác, phù hợp với người dùng không chuyên về công nghệ |
| Responsive | Hỗ trợ desktop và mobile |
| Performance | Đảm bảo video, audio và AI hoạt động realtime; đo FPS, latency và tài nguyên sử dụng |
| Security | HTTPS, xác thực, phân quyền, bảo vệ API, rate-limiting và kiểm soát file upload |
| Privacy | Đáp ứng các yêu cầu consent, access control, data minimization và data deletion tại mục 3.5 |
| Data Protection | Private storage, Presigned URL có thời hạn, không ghi dữ liệu cá nhân nhạy cảm vào log |
| Availability | Website hoạt động online, giám sát trạng thái dịch vụ và cảnh báo sự cố |
| Reliability | Xử lý mất kết nối, mất tracking, lỗi upload và lỗi xử lý nền |
| Maintainability | Source code module hóa, API rõ ràng và có tài liệu triển khai |

Mục tiêu hiệu năng dự kiến: tối thiểu một phiên livestream và audio hai chiều giữa hai thiết bị ở các mạng khác nhau, video đạt 15–30 FPS tùy điều kiện, AI processing khoảng 10 FPS trở lên trên thiết bị kiểm thử.

Các chỉ số FPS, latency, CPU/GPU, memory và bandwidth được đo trong benchmark tuần 1 để lựa chọn kiến trúc xử lý phù hợp và sử dụng làm cơ sở đánh giá khi nghiệm thu.

### 6.2. Đối chiếu tiêu chí chấm điểm

| Tiêu chí | Điểm | Phương án đáp ứng và nghiệm thu |
| --- | --- | --- |
| **A. Chất lượng sản phẩm** | **35** |  |
| Giao diện đẹp | 5 | UI thống nhất, trực quan |
| Responsive | 5 | Kiểm thử desktop và mobile |
| Backend đa dạng | 20 | User, Patient, Exercise, Assignment, Session, Privacy, Upload, Replay, Analytics và Background Processing |
| Độ phức tạp công nghệ | 5 | WebRTC, DataChannel, WebSocket, realtime image processing và background workers |
| **B. Báo cáo và trình bày** | **20** |  |
| Báo cáo | 10 | Báo cáo 10–20 trang |
| Trả lời câu hỏi | 10 | Demo và giải thích kiến trúc, công nghệ |
| **C. Tổ chức nhóm** | **20** |  |
| Phân công đồng đều | 10 | GitHub Projects, Issues, task assignment theo module end-to-end |
| GitHub commit | 10 | Tất cả thành viên commit code hằng tuần  |
| **D. Bảo mật và vận hành** | **25** |  |
| Online + CI/CD | 5 | Website HTTPS, Docker, Caddy, GitHub Actions |
| Rà quét lỗ hổng | 5 | OWASP ZAP, Trivy, Scan – Fix – Rescan |
| Firewall/WAF/Hardening | 10 | Firewall, Caddy, Coraza WAF, OWASP CRS, server hardening |
| Monitoring và cảnh báo | 5 | Datadog, logs, metrics, uptime và alerts |
| **Tổng điểm cơ bản** | **100** |  |
| **AI có ý nghĩa** | **+5 Bonus** | Hand tracking, motion analysis, repetition counting, realtime feedback và skeletal replay |

Mục tiêu là đáp ứng toàn bộ rubric và cung cấp minh chứng nghiệm thu tương ứng. 

## 7. Kế hoạch triển khai (Implementation Roadmap)

| Tuần | Nội dung | Kết quả cần đạt |
| --- | --- | --- |
| 1 | Chốt nghiệp vụ, UI/UX, kiến trúc, MongoDB, benchmark AI, WebRTC POC; khởi tạo core và CI/CD | Thống nhất phương án kỹ thuật, kết nối thử hai thiết bị |
| 2 | Authentication, Patient Management, Exercise Management, livestream; cấu hình R2, TURN, Redis/BullMQ, WAF và monitoring | Core backend và streaming cơ bản hoạt động |
| 3 | AI Motion Analysis, filter, overlay, audio hai chiều, DataChannel, consent và room authorization; hoàn thiện CI/CD, WAF, monitoring | Live Studio tích hợp AI và giao tiếp realtime |
| 4 | Custom Exercise, FFmpeg Processing, Skeleton Recording, Post-processing, Replay, Dashboard và Data Deletion | Hoàn thành MVP |
| 5 | Integration Testing, responsive, OWASP ZAP Scan – Fix – Rescan, Trivy, kiểm thử quyền truy cập và báo cáo | Sản phẩm sẵn sàng nghiệm thu |
| 6 | Benchmark cuối, sửa lỗi, hoàn thiện tài liệu và luyện demo | Final Release |

### Tổ chức công việc

Nhóm tổ chức phát triển theo hướng module end-to-end. Mỗi thành viên phụ trách một hoặc một số module xuyên suốt từ Frontend, Backend, API, Database đến kiểm thử, thay vì phân chia cố định theo từng lớp công nghệ.

| Module | Phạm vi công việc |
| --- | --- |
| Core & Infrastructure | oRPC, MongoDB, Redis/BullMQ, Docker, Caddy, WAF, R2, TURN, CI/CD và Datadog |
| User & Patient Management | Authentication, phân quyền, tạo tài khoản, gán bác sĩ – bệnh nhân |
| Exercise Management | Exercise Library, Custom Exercise Builder, upload và xử lý video, giao bài tập |
| Live Studio | WebRTC, audio hai chiều, DataChannel, signaling, consent và room authorization |
| AI Motion Processing | Image Processing, MediaPipe, smoothing, feature extraction, motion analysis và realtime feedback |
| Recording & Replay | Skeleton Recording, lưu trữ, hậu xử lý, replay và xóa dữ liệu |
| Dashboard & Analytics | Lịch sử tập luyện, thống kê, biểu đồ và theo dõi tiến độ |

Các thành viên quản lý công việc thông qua GitHub Projects, Issues và Pull Requests; thực hiện commit code hằng tuần và phối hợp kiểm thử, tích hợp theo các interface đã thống nhất.

### Rủi ro và phương án kiểm soát

| Rủi ro | Phương án |
| --- | --- |
| WebRTC không kết nối được giữa các mạng | Thực hiện POC tuần 1, sử dụng Cloudflare TURN và kiểm thử nhiều loại mạng |
| AI làm giảm FPS trên mobile | Benchmark Canvas/WebGL, Web Worker và server-side processing |
| Skeleton bị rung hoặc đếm sai động tác | Smoothing, tracking validation, hysteresis và state machine |
| Metadata AI lệch với video | Timestamp, frame sequence và kiểm thử đồng bộ |
| Upload video hoặc xử lý nền thất bại | Kiểm tra file, quản lý trạng thái job và retry |
| Xóa dữ liệu không đồng bộ giữa MongoDB và R2 | Đánh dấu trạng thái xóa, chặn truy cập, retry xóa file và hoàn tất xóa dữ liệu nghiệp vụ |
| Truy cập trái phép dữ liệu bệnh nhân | RBAC, room authorization, kiểm tra quyền cấp đối tượng và Presigned URL có thời hạn |
| Không đủ thời gian tích hợp | Thống nhất API, data model và interface từ tuần 1 |
| Thiếu tiêu chí bảo mật và vận hành | Triển khai infrastructure tuần 1–3; Scan – Fix – Rescan tuần 5 |