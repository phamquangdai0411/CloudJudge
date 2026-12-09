# backend/ — CloudJudge API

> Bản08/12: [bàn giao tích hợp](../docs/remediation-handover.md),
> [operator replay và phục hồi](../docs/queue-recovery.md). Node giữ backend chính; Rust chỉ result-consumer pilot.

Node.js 24 + Express 5 + TypeScript 5.9 (ESM), PostgreSQL (`pg`), Redis (`ioredis`).

## Lệnh

```bash
npm run dev -w backend         # tsx watch, đọc ../.env nếu có, log đẹp (pino-pretty)
npm run db:setup               # (gốc repo) áp dụng migration + nạp đề trong problems/
npm run build -w backend       # tsc → dist/
npm run start -w backend       # node dist/server.js
npm run test -w backend        # Vitest + supertest
npm run typecheck -w backend
npm run lint -w backend        # oxlint (cấm any, cấm console)
```

Test tích hợp (`tests/integration/`) cần PostgreSQL và Redis thật, **xoá sạch schema `public`** của CSDL được chỉ
định — chỉ trỏ vào CSDL dùng riêng cho test. Không đặt biến thì các test này được bỏ qua:

```bash
TEST_DATABASE_URL=postgresql://<user>:<pw>@127.0.0.1:5432/<db_test> \
TEST_REDIS_URL=redis://127.0.0.1:6379/0 npm run test -w backend
```

Redis có thể dùng đúng ACL của cụm (`infrastructure/kubernetes/base/redis/start-redis.sh`, user `backend`): khóa
test có tiền tố `cloudjudge:test-<ngẫu nhiên>` và được xoá sau khi chạy. CI chạy các test này với service
PostgreSQL + Redis (`.github/workflows/ci.yml`, job `node`).

## Endpoints hiện có

| Method | Path | Quyền | Mô tả |
|---|---|---|---|
| GET | `/api/v1/health`, `/health/live`, `/health/ready` | Công khai | Health; `ready` = 503 khi PostgreSQL lỗi (Redis chỉ báo cáo) |
| POST | `/api/v1/auth/register` | Công khai | Tạo tài khoản `student` (tắt bằng `ALLOW_REGISTRATION=false`) |
| POST | `/api/v1/auth/login` | Công khai | `{accessToken, tokenType, user}` |
| GET | `/api/v1/auth/me` | Đăng nhập | Người dùng hiện tại |
| GET | `/api/v1/problems` | Đăng nhập | Lọc `difficulty`, `tag`, tìm `search`, phân trang |
| GET | `/api/v1/problems/{slug}` | Đăng nhập | Đề + **chỉ test mẫu** |
| POST | `/api/v1/problems` | lecturer, admin | Tạo đề kèm test case |
| POST | `/api/v1/submissions` | Đăng nhập | 202 `queued`; giới hạn `SUBMISSION_RATE_LIMIT_PER_MIN` |
| GET | `/api/v1/submissions` | Đăng nhập | Lịch sử bài nộp của mình (`problemId`, `status`, phân trang) |
| GET | `/api/v1/submissions/{id}` | Chủ bài, admin, giảng viên của lớp | Trạng thái, điểm, kết quả từng test (không có input/output) |
| PATCH, DELETE | `/api/v1/problems/{id}` | Tác giả, admin | Sửa đề (đổi giới hạn/checker → `version + 1`); xoá hoặc ẩn đề |
| GET, POST, PUT, DELETE | `/api/v1/problems/{id}/test-cases[/{testId}]` | Tác giả, admin | CRUD test case (`version + 1`) |
| * | `/api/v1/lecturer/courses/…` | lecturer (lớp mình), admin | Lớp, sinh viên (CSV), giao bài, bài nộp, thống kê |
| * | `/api/v1/admin/…` | admin | Người dùng, hàng đợi, Worker, chỉ số, rejudge, list `dead` |

Thiết kế đầy đủ: [`docs/api.md`](../docs/api.md). Chưa có: refresh token/logout, SSE, `/metrics`, mã hoá mã nguồn
bằng Vault, giao diện (GĐ4–5).

## Luồng chấm bài

```
POST /submissions ──(1 transaction)──> submissions + outbox_events
OutboxRelay      ──LPUSH──> cloudjudge:grading:pending ──> Worker
ResultConsumer   <──BLMOVE── cloudjudge:grading:results <── Worker
                  └─ ghi CSDL (idempotent theo submission_id + attempt) ─> LREM results:processing:<pod>
ResultReaper     : heartbeat mỗi 10 s; trả results:processing:<pod đã chết> về results mỗi 15 s
```

- Redis dừng: bài nộp vẫn được ghi (outbox), relay gửi lại khi Redis trở lại; giới hạn nộp bài cho qua.
- Nhiều replica (HPA): relay dùng `FOR UPDATE SKIP LOCKED`, mỗi Pod có `results:processing:<tên Pod>` riêng.
- Hợp đồng message kiểm tra bằng JSON Schema trong `contracts/` (ajv): job gửi đi và kết quả nhận về.

## Cấu trúc

```
src/
├── server.ts                  # Khởi động: pool, Redis, relay, consumer, reaper; graceful shutdown
├── app.ts                     # createApp(): middleware, routes (không listen → dễ test)
├── config/env.ts              # Biến môi trường (zod, fail-fast)
├── auth/                      # argon2id, JWT (jose), requireAuth/requireRole
├── db/                        # pool, transaction, migration runner (khóa advisory)
├── routes/                    # health, auth, problems, submissions, lecturer, admin
├── services/                  # outbox relay, result consumer/reaper, rate limit, contracts, nạp đề,
│                              # grading-job (dựng GradingJob), rejudge
└── cli/db-setup.ts            # migration + nạp đề (initContainer trên Kubernetes)
tests/                         # unit test; integration/ với PostgreSQL + Redis thật
```

## Biến môi trường

| Biến | Mặc định | Ghi chú |
|---|---|---|
| `NODE_ENV` | `development` | `development` / `test` / `production` |
| `BACKEND_PORT` | `4000` | |
| `LOG_LEVEL` | `info` | |
| `CORS_ORIGINS` | `http://localhost:5173` | Danh sách URL, phân tách dấu phẩy |
| `DATABASE_URL` | — | Bắt buộc khi chạy server |
| `DATABASE_POOL_MAX` | `10` | |
| `REDIS_URL` | — | Bắt buộc; user ACL `backend` |
| `JWT_SECRET` | — | Bắt buộc, ≥ 32 ký tự |
| `JWT_EXPIRES_IN` | `1h` | |
| `SUBMISSION_RATE_LIMIT_PER_MIN` | `10` | 0 = tắt |
| `ALLOW_REGISTRATION` | `true` | |
| `BACKEND_INSTANCE_ID` | hostname | Trên K8s: tên Pod |
| `CONTRACTS_DIR` | `../contracts` | Image: `/app/contracts` |
| `METRICS_ENABLED` | `true` | `GET /metrics` (Prometheus); Ingress không công bố |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_FULL_NAME` | — | Seed admin đầu tiên khi khởi động (cần cả email và mật khẩu ≥ 12 ký tự). Không ghi đè tài khoản đã có |
| `SOURCE_ENCRYPTION` | `off` | `vault` = mã hoá mã nguồn bằng Vault Transit (cần `VAULT_ADDR`, `VAULT_TOKEN_FILE`) |
| `VAULT_ADDR`, `VAULT_CACERT`, `VAULT_AUTH_PATH`, `VAULT_ROLE`, `VAULT_TOKEN_FILE`, `VAULT_TRANSIT_MOUNT`, `VAULT_TRANSIT_KEY`, `VAULT_TIMEOUT_MS` | xem `src/config/env.ts` | Giá trị trên K8s đã có trong ConfigMap `backend-config` |
| `REDIS_QUEUE_PENDING`, `REDIS_RESULTS`, `REDIS_RESULTS_PROCESSING_PREFIX`, `REDIS_HEARTBEAT_PREFIX`, `REDIS_RATE_LIMIT_PREFIX` | xem `.env.example` | |

`db-setup` đọc thêm `MIGRATIONS_DIR` (mặc định `database/migrations`) và `PROBLEMS_DIR` (không đặt = không nạp đề).

## Docker

```bash
docker build -f backend/Dockerfile -t cloudjudge-backend:dev .   # chạy tại gốc repo
```

Image multi-stage, chỉ chứa dependency production, chạy user `node` (non-root), có `HEALTHCHECK`. Image chứa thêm
`contracts/*.schema.json`, `database/migrations/` và `problems/` (thuộc root, chỉ đọc).
