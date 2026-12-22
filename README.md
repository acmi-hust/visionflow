# VisionFlow

Nền tảng web hỗ trợ theo dõi phục hồi chức năng từ xa: livestream 1:1, AI phân tích chuyển động bàn tay và phát lại skeleton. Đồ án IT4409, đề tài 14. Yêu cầu chi tiết: [BRD](docs/project-14/BRD.md).

## Chạy trên máy

Cần có Node.js 24 và Docker.

```bash
npm install
cp .env.example .env
docker compose up -d --wait   # MongoDB (cổng 27018) và Redis (cổng 6380)
npm run seed                  # Tạo dữ liệu mẫu, chạy lại nhiều lần không bị trùng
npm run dev                   # Chạy API và web
```

| Địa chỉ | Nội dung |
| --- | --- |
| http://localhost:5173 | Web, trang chủ hiển thị trạng thái hệ thống |
| http://localhost:3000/health | Trạng thái API, MongoDB và Redis |
| http://localhost:3000/openapi.json | Tài liệu API, tự sinh từ contract |

Tài khoản mẫu: `admin@visionflow.local`, `doctor@visionflow.local`, `patient1@visionflow.local`, `patient2@visionflow.local`. Mật khẩu chung là `SEED_PASSWORD` trong `.env`. Màn hình đăng nhập được làm ở issue #9.

Các lệnh khác:

| Lệnh | Công dụng |
| --- | --- |
| `npm run lint` / `typecheck` / `test` / `build` | Các bước CI chạy trên mọi PR |
| `npm run dev:worker` | Chạy BullMQ worker (chưa có job thật, dùng từ tuần 3) |
| `docker compose down` | Tắt database, dữ liệu vẫn còn |

## Cấu trúc

```text
packages/shared/   Zod schema và oRPC contract, dùng chung cho API và web
apps/api/          Hono + oRPC + MongoDB + BullMQ + WebSocket
apps/web/          Vue 3 + Tailwind CSS + Pinia + Vue Router
benchmarks/        Prototype tuần 1, không thuộc ứng dụng chính
```

Một request đi qua các file sau:

```text
HealthPage.vue → lib/orpc.ts → POST /rpc/health/check → server.ts → router.ts → health.router.ts → MongoDB, Redis
```

`packages/shared/src/health.ts` định nghĩa kiểu dữ liệu cho cả hai đầu. Nếu API trả sai kiểu hoặc web gọi sai tên, `npm run typecheck` sẽ báo lỗi.

## Cách thêm module mới

Các module trong kế hoạch đã được nối sẵn, nên mỗi tính năng chỉ cần sửa **3 file**. Ví dụ với danh sách bài tập (issue #13):

**1. Contract** – `packages/shared/src/exercise.ts`: API nhận gì, trả gì.

```ts
import { oc } from '@orpc/contract'

export const exercisesContract = {
  list: oc
    .route({ method: 'GET', path: '/exercises', tags: ['exercises'] })
    .output(z.array(exerciseSchema)),
}
```

**2. API** – `apps/api/src/modules/exercises/exercises.router.ts`: xử lý và đọc database.

```ts
import { exercises } from '../../db/collections'
import { authedOs, requireRole } from '../../orpc'

export const exercisesRouter = {
  list: authedOs.exercises.list.use(requireRole('doctor')).handler(async () => {
    const docs = await exercises.find({ doctorId: null }).toArray()
    // MongoDB dùng ObjectId, API dùng string.
    return docs.map(({ _id, ...doc }) => ({ ...doc, id: _id.toHexString(), doctorId: null }))
  }),
}
```

Endpoint cần đăng nhập dùng `authedOs` (handler nhận `({ context })` có sẵn `context.user` và hỗ trợ `requireRole(...)` để phân quyền/chống IDOR; #9 nối session thật). Endpoint công khai (như `health`, `auth.login`) dùng `os`.

**3. Giao diện** – `apps/web/src/modules/exercises/ExercisesPage.vue`: gọi API như gọi hàm.

```ts
const exercises = await orpc.exercises.list()
```

Xem `HealthPage.vue` để biết cách xử lý trạng thái loading và lỗi.

| Người phụ trách | Contract (`packages/shared/src/`) | API (`apps/api/src/modules/`) | Web (`apps/web/src/modules/`) |
| --- | --- | --- | --- |
| Hiệp (#9, #10) | `auth.ts`, `admin.ts`, `signaling.ts` | `auth/`, `admin/`, `signaling/` | `auth/`, `admin/` |
| Hương (#11–#13) | `patient.ts`, `exercise.ts`, `assignment.ts` | `patients/`, `exercises/`, `assignments/` | `App.vue`, `patients/`, `exercises/`, `assignments/` |
| Hậu (#14–#16) | `session.ts`, `landmarks.ts` | `sessions/` | `engine/`, `sessions/` |

Module chưa có trong bảng thì cần đăng ký thêm ở 3 nơi: `packages/shared/src/contract.ts` (và `index.ts`), `apps/api/src/router.ts`, `apps/web/src/router.ts`.

## Quy tắc chung

- Endpoint nào trả dữ liệu bệnh nhân đều phải kiểm tra người gọi có quyền với đúng bản ghi đó (chống IDOR).
- Không ghi email, mật khẩu hoặc skeleton vào log.
- Code MediaPipe, Canvas và WebRTC đặt trong `apps/web/src/engine/`, ngoài hệ thống reactive của Vue. Lý do: [engine/README.md](apps/web/src/engine/README.md).
- Tạo nhánh từ `main` và mở PR. Không push thẳng lên `main`.
