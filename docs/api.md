# Thiết kế REST API — `/api/v1`

> Trạng thái: **[Đã có]** = đã hiện thực và có test; còn lại là **[Thiết kế]** cho các giai đoạn sau.

## 1. Quy ước chung

- Base path: `/api/v1`. JSON UTF-8. Thời gian theo ISO 8601 (UTC).
- Xác thực: `Authorization: Bearer <access_token>` (JWT, hạn ngắn). Refresh token trong cookie `HttpOnly; Secure; SameSite=Strict`.
- Mỗi response có header `x-request-id` (nhận lại từ client nếu có, ngược lại sinh UUID) — dùng để truy vết log.
- Phân trang: `?page=1&pageSize=20` (tối đa 100). Response: `{ "data": [...], "meta": { "page", "pageSize", "total" } }`.
- Định dạng lỗi chuẩn **[Đã có]**:

```json
{ "error": { "code": "NOT_FOUND", "message": "Không tìm thấy tài nguyên: GET /x", "requestId": "..." } }
```

| HTTP | `code` | Khi nào |
|---|---|---|
| 400 | `BAD_REQUEST` / `VALIDATION_ERROR` | JSON sai, dữ liệu không hợp lệ (kèm `details`) |
| 401 | `UNAUTHENTICATED` | Thiếu/sai token |
| 403 | `FORBIDDEN` | Không đủ quyền |
| 404 | `NOT_FOUND` | Không tồn tại |
| 409 | `CONFLICT` | Trùng email, slug... |
| 413 | `PAYLOAD_TOO_LARGE` | Mã nguồn > 64 KiB |
| 429 | `RATE_LIMITED` | Nộp bài quá nhanh |
| 500 | `INTERNAL_ERROR` | Lỗi hệ thống (không lộ chi tiết) |
| 503 | `NOT_READY` | Phụ thuộc chưa sẵn sàng |

## 2. Health & vận hành

| Method | Path | Mô tả | Trạng thái |
|---|---|---|---|
| GET | `/health/live` | Liveness probe — `{"status":"ok"}` | **[Đã có]** |
| GET | `/health/ready` | Readiness probe — 200 `ready` / 503 `not_ready` kèm danh sách `checks` | **[Đã có]** (GĐ2 thêm check DB, Redis) |
| GET | `/api/v1/health` | `{status, service, version, uptimeSeconds, timestamp}` | **[Đã có]** |
| GET | `/metrics` | Prometheus metrics (chỉ truy cập nội bộ cluster) | [Thiết kế] GĐ6 |

## 3. Xác thực — `/auth`

| Method | Path | Quyền | Mô tả |
|---|---|---|---|
| POST | `/auth/register` | Công khai | `{email, password, fullName, studentCode?}` → tạo tài khoản `student` **[Đã có]** |
| POST | `/auth/login` | Công khai | `{email, password}` → `{accessToken, tokenType, user}` **[Đã có]**; cookie refresh: [Thiết kế] |
| POST | `/auth/refresh` | Cookie | Cấp access token mới |
| POST | `/auth/logout` | Đăng nhập | Thu hồi refresh token |
| GET | `/auth/me` | Đăng nhập | Thông tin người dùng hiện tại **[Đã có]** |

## 4. Bài tập — `/problems`

| Method | Path | Quyền | Mô tả |
|---|---|---|---|
| GET | `/problems?search=&difficulty=easy\|medium\|hard&tag=&page=` | Đăng nhập | Danh sách bài đã công bố (lecturer/admin thấy cả bản nháp) **[Đã có]** |
| GET | `/problems/{slug}` | Đăng nhập | Đề bài, giới hạn, ngôn ngữ cho phép, **chỉ test mẫu** (`is_sample`) **[Đã có]** |
| POST | `/problems` | lecturer, admin | Tạo đề kèm `testCases[]` (`input`, `expectedOutput`, `weight`, `isSample`) **[Đã có]** |
| PATCH | `/problems/{id}` | tác giả, admin | Sửa đề (đổi giới hạn → tăng `version`) |
| DELETE | `/problems/{id}` | tác giả, admin | Ẩn đề (không xoá cứng nếu đã có bài nộp) |
| GET | `/problems/{id}/test-cases` | tác giả, admin | Toàn bộ test case |
| POST | `/problems/{id}/test-cases` | tác giả, admin | Thêm test (`input`, `expectedOutput`, `weight`, `isSample`) — tăng `version` |
| PUT | `/problems/{id}/test-cases/{testId}` | tác giả, admin | Sửa test |
| DELETE | `/problems/{id}/test-cases/{testId}` | tác giả, admin | Xoá test |

## 5. Bài nộp — `/submissions`

| Method | Path | Quyền | Mô tả |
|---|---|---|---|
| POST | `/submissions` | student (và lecturer để thử) | `{problemId, language, sourceCode}` → **202** `{id, status:"queued", createdAt}` **[Đã có]** (`courseId`: [Thiết kế] GĐ5) |
| GET | `/submissions/{id}` | chủ sở hữu, lecturer của lớp, admin | Trạng thái, verdict, điểm, `maxTimeMs`, `maxMemoryKb`, kết quả từng test (ẩn input/output test ẩn) **[Đã có]** |
| GET | `/submissions?problemId=&status=&page=` | Đăng nhập | Lịch sử nộp bài của chính mình **[Đã có]** |
| GET | `/submissions/{id}/events` | như trên | Server-Sent Events cập nhật trạng thái realtime (GĐ4, thay polling) |

Ví dụ:

```http
POST /api/v1/submissions
Authorization: Bearer eyJ...
Content-Type: application/json

{ "problemId": "c1d2...", "language": "python", "sourceCode": "print(sum(map(int, input().split())))" }
```

```json
HTTP/1.1 202 Accepted
{ "id": "3b9d...", "status": "queued", "createdAt": "2026-12-04T10:00:00Z" }
```

Giới hạn nộp bài: mỗi người dùng tối đa `SUBMISSION_RATE_LIMIT_PER_MIN` bài / 60 giây (mặc định 10), vượt thì
**429** `RATE_LIMITED` kèm header `Retry-After` (giây). Mã nguồn > 64 KiB → **413**. Luồng sau khi nộp (outbox → Redis →
Worker → kết quả): `backend/README.md` mục "Luồng chấm bài", `docs/worker-contract.md`.

## 6. Giảng viên — `/lecturer`

| Method | Path | Mô tả |
|---|---|---|
| GET/POST | `/lecturer/courses` | Danh sách / tạo lớp |
| GET | `/lecturer/courses/{id}/students` | Sinh viên trong lớp |
| POST | `/lecturer/courses/{id}/students` | Thêm sinh viên (theo email/mã SV, hỗ trợ CSV) |
| DELETE | `/lecturer/courses/{id}/students/{userId}` | Xoá khỏi lớp |
| PUT | `/lecturer/courses/{id}/problems/{problemId}` | Giao bài `{opensAt, dueAt}` |
| GET | `/lecturer/courses/{id}/submissions?problemId=&userId=` | Theo dõi kết quả chấm |
| GET | `/lecturer/courses/{id}/stats` | Thống kê: phân bố điểm, tỉ lệ AC theo bài, tiến độ từng SV |

## 7. Quản trị — `/admin`

| Method | Path | Mô tả |
|---|---|---|
| GET | `/admin/users?role=&search=` | Quản lý người dùng, đổi role, khoá tài khoản |
| GET | `/admin/queue` | Độ dài các list Redis `pending`, `processing:*`, `results`, `dead` (lệnh `LLEN`) |
| GET | `/admin/workers` | Danh sách Worker (`worker_id`, job gần nhất, số job đã chấm) |
| GET | `/admin/system` | Chỉ số hệ thống tổng hợp (từ Prometheus) |
| POST | `/admin/submissions/{id}/rejudge` | Chấm lại một bài |
| POST | `/admin/dlq/requeue` | Đưa job từ list `dead` về `pending` (xem `docs/worker-contract.md` mục 1.3) |

## 8. Ma trận phân quyền

| Tài nguyên | student | lecturer | admin |
|---|---|---|---|
| Xem bài đã công bố | ✔ | ✔ | ✔ |
| Tạo/sửa đề, test case | ✘ | ✔ (đề của mình) | ✔ |
| Nộp bài | ✔ | ✔ | ✔ |
| Xem bài nộp | của mình | của SV trong lớp mình | tất cả |
| Quản lý lớp/sinh viên | ✘ | ✔ (lớp của mình) | ✔ |
| Giám sát queue/worker, rejudge | ✘ | ✘ | ✔ |
