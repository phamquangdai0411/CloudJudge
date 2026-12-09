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
| 503 | `SERVICE_UNAVAILABLE` | Vault (mã hoá mã nguồn) tạm thời không dùng được lúc nộp bài/chấm lại; chưa ghi gì, thử lại sau |

## 2. Health & vận hành

| Method | Path | Mô tả | Trạng thái |
|---|---|---|---|
| GET | `/metrics` | Prometheus (nội bộ, Ingress không công bố): `cloudjudge_http_requests_total`, `cloudjudge_http_request_duration_seconds` theo `method`, `route` mẫu, `status` | **[Đã có]** |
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
| POST | `/submissions` | student (và lecturer để thử) | `{problemId, language, sourceCode, courseId?}` → **202** `{id, status:"queued", createdAt}` **[Đã có]** (`courseId`: mục 6) |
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
**429** `RATE_LIMITED` kèm header `Retry-After` (giây). Mã nguồn > 64 KiB → **413**. Vault lỗi khi `SOURCE_ENCRYPTION=vault` → **503** `SERVICE_UNAVAILABLE` (không ghi bài nộp). Luồng sau khi nộp (outbox → Redis →
Worker → kết quả): `backend/README.md` mục "Luồng chấm bài", `docs/worker-contract.md`.

## 6. Giảng viên — `/lecturer` **[Đã có]**

Quyền: `lecturer` (chỉ lớp mình phụ trách) và `admin` (mọi lớp). Lớp của giảng viên khác trả **404** (không lộ lớp
tồn tại). Sinh viên → 403.

| Method | Path | Mô tả |
|---|---|---|
| GET / POST | `/lecturer/courses` | Danh sách lớp (kèm `memberCount`, `problemCount`) / tạo lớp `{code, name, description?}` (trùng mã → 409) |
| GET / PATCH | `/lecturer/courses/{id}` | Chi tiết / sửa `{name?, description?, isArchived?}` |
| GET | `/lecturer/courses/{id}/students` | Sinh viên trong lớp |
| POST | `/lecturer/courses/{id}/students` | Thêm sinh viên **đã có tài khoản** theo `{identifiers: [email hoặc mã SV]}` và/hoặc `{csv}` (mỗi dòng lấy ô là email hoặc mã SV; tối đa 500). Trả `{added, alreadyMember, inactive, notFound}`: `inactive` là tài khoản sinh viên có tồn tại nhưng đang bị khoá (không được thêm); `notFound` là khoá không khớp sinh viên nào (sai email/mã, hoặc tài khoản không phải sinh viên) |
| DELETE | `/lecturer/courses/{id}/students/{userId}` | Xoá khỏi lớp |
| GET | `/lecturer/courses/{id}/problems` | Bài đã giao |
| PUT / DELETE | `/lecturer/courses/{id}/problems/{problemId}` | Giao bài `{opensAt?, dueAt?}` (ISO 8601) / bỏ giao |
| GET | `/lecturer/courses/{id}/submissions?problemId=&userId=&status=&page=` | Bài nộp trong lớp, kèm thông tin sinh viên |
| GET | `/lecturer/courses/{id}/stats` | Thống kê (bên dưới) |

**Nộp bài theo lớp**: `POST /submissions` nhận thêm `courseId`. Người nộp phải là thành viên lớp, đề phải được giao
cho lớp (lớp chưa lưu trữ) và đang trong khoảng `opensAt`–`dueAt`, ngược lại 403. Chỉ bài nộp có `courseId` mới được
tính vào lớp.

**Thống kê** (`stats`): chỉ tính bài nộp gắn lớp, của thành viên hiện tại, cho đề đang được giao, đã có điểm. Điểm của
một sinh viên cho một đề = **điểm cao nhất** các lần nộp.

| Trường | Ý nghĩa |
|---|---|
| `problems[]` | `attempted` (số SV đã nộp), `solved` (số SV có bài `accepted`), `submissions`, `avgBestScore` |
| `students[]` | `attempted`, `solved`, `progress` = solved / số đề được giao × 100, `averageScore` = Σ điểm cao nhất / số đề được giao |
| `scoreDistribution[]` | Số cặp (SV, đề) theo 10 khoảng điểm `[0,10)`, …, `[90,100]` |

Quản lý đề cho giảng viên (tác giả của đề hoặc admin; mục 4): `PATCH /problems/{id}`, `DELETE /problems/{id}`,
`GET/POST /problems/{id}/test-cases`, `PUT/DELETE /problems/{id}/test-cases/{testId}` **[Đã có]**. Đổi giới hạn,
checker hoặc bộ test → `version + 1`. Đề đã có bài nộp chỉ bị ẩn (`result: "hidden"`), chưa có thì xoá hẳn. Không xoá
được test case cuối cùng (409).

### Lớp của tôi — `/courses` (sinh viên) **[Đã có]**

Quyền: mọi người dùng đã đăng nhập, chỉ thấy lớp **chưa lưu trữ** mà mình là thành viên. Lớp không phải thành viên
hoặc đã lưu trữ → **404**. Chỉ liệt kê đề đã công bố (đề nháp chưa mở được ở `GET /problems/{slug}`).

| Method | Path | Mô tả |
|---|---|---|
| GET | `/courses` | `{data: [{id, code, name, description, lecturer:{fullName}, problemCount, openCount, nextDueAt}]}` — `openCount`: số bài đang trong khoảng `opensAt`–`dueAt`; `nextDueAt`: hạn gần nhất của bài đang mở |
| GET | `/courses/{id}` | Như trên + `problems: [{problemId, slug, title, difficulty, opensAt, dueAt, state, bestScore, solved, submissions}]`. `state` tính theo giờ máy chủ: `upcoming` (chưa mở), `open`, `closed` (đã hết hạn) — cùng quy tắc với nộp bài theo lớp. `bestScore`/`solved`/`submissions` chỉ tính bài nộp của chính người gọi **gắn lớp này** |

Giao diện: trang "Lớp của tôi" (`#/courses`, `#/courses/{id}`). Mở bài từ lớp → `#/problems/{slug}?course={id}`, khi
nộp gửi kèm `courseId`, nên bài nộp hiện ở tab "Bài nộp" và "Thống kê" của giảng viên. Mở bài từ danh sách "Bài tập"
→ không kèm `courseId` (luyện tập, không tính cho lớp).

## 7. Quản trị — `/admin` **[Đã có]**

Chỉ `admin`.

| Method | Path | Mô tả |
|---|---|---|
| GET | `/admin/users?role=&search=&page=` | Danh sách người dùng (tìm theo email, họ tên, mã SV) |
| PATCH | `/admin/users/{id}` | `{role?, isActive?}` — đổi role, khoá tài khoản (không tự sửa chính mình → 409). Tài khoản bị khoá không đăng nhập được, `/auth/me` trả 401; token đã cấp hết hiệu lực khi hết hạn |
| GET | `/admin/queue` | `LLEN` trực tiếp trên Redis: `pending`, `dead`, `results`, `inflight`, từng `processing:<worker>` và `results:processing:<backend>` (tiêu chí 5.3) |
| GET | `/admin/workers` | Worker đã chấm trong 24 giờ, đang giữ job hoặc có dấu inflight: `alive` (còn heartbeat), `holdingJobs`, `graded24h`, `lastFinishedAt`, `avgGradingMs` |
| GET | `/admin/system` | Từ CSDL: số bài nộp, thời gian chờ (TB, p95) và chấm theo cửa sổ 1h/24h, trạng thái 24h, outbox chưa gửi, số người dùng theo role. Tài nguyên cụm (CPU, Pod): Grafana |
| POST | `/admin/submissions/{id}/rejudge` | **202**; `attempt + 1`, `job_id` mới, xoá kết quả cũ, chấm với bộ test hiện tại. Bài đang `queued`/`running` hoặc đã đủ 5 lần → 409 (tiêu chí 5.4) |
| GET | `/admin/dlq` | 100 phần tử đầu của list `dead` (`jobId`, `submissionId`, `attempt`, `valid`; không trả mã nguồn) |
| POST | `/admin/dlq/requeue` | Mỗi job đọc được trong `dead` → chấm lại bài nộp (như rejudge) rồi xoá khỏi `dead`; message hỏng giữ nguyên. Trả `{requeued, skipped}` (`docs/worker-contract.md` mục 1.3) |
| GET | `/admin/ops/stream` | **Server-Sent Events** (`text/event-stream`), trang "Vận hành trực tiếp". Gửi `Authorization: Bearer` như mọi API (trình duyệt đọc bằng `fetch`, không dùng `EventSource`). Bản tin: `hello`; `snapshot` mỗi `OPS_INTERVAL_MS` (mặc định 3 s: Pod, workload, autoscaler/KEDA, hàng đợi + bài nộp, Gatekeeper, Vault, trạng thái từng nguồn); `events` khi có sự kiện mới (Kubernetes, co giãn, chấm bài, Gatekeeper, Vault — đã lọc bí mật); `charts` mỗi 15 s (Prometheus, 15 phút gần nhất); `reauth` trước khi access token hết hạn hoặc khi tài khoản bị khoá/mất quyền admin (kiểm tra lại mỗi 60 s) rồi đóng luồng. Chưa bật `OPS_MONITOR_ENABLED` → 503. Chi tiết: `docs/ops-live-monitoring.md` |

## 8. Ma trận phân quyền

| Tài nguyên | student | lecturer | admin |
|---|---|---|---|
| Xem bài đã công bố | ✔ | ✔ | ✔ |
| Tạo/sửa đề, test case | ✘ | ✔ (đề của mình) | ✔ |
| Nộp bài | ✔ | ✔ | ✔ |
| Xem bài nộp | của mình | của SV trong lớp mình | tất cả |
| Xem lớp mình tham gia, bài được giao (`/courses`) | ✔ (lớp là thành viên) | ✔ (lớp là thành viên) | ✔ (lớp là thành viên) |
| Quản lý lớp/sinh viên | ✘ | ✔ (lớp của mình) | ✔ |
| Giám sát queue/worker, rejudge | ✘ | ✘ | ✔ |
