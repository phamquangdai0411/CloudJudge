# backend/ — CloudJudge API

Node.js 24 + Express 5 + TypeScript 5.9 (ESM).

## Lệnh

```bash
npm run dev -w backend         # tsx watch, đọc ../.env nếu có, log đẹp (pino-pretty)
npm run build -w backend       # tsc → dist/
npm run start -w backend       # node dist/server.js
npm run test -w backend        # Vitest + supertest
npm run typecheck -w backend
npm run lint -w backend        # oxlint (cấm any, cấm console)
```

## Endpoints hiện có

| Method | Path | Mô tả |
|---|---|---|
| GET | `/api/v1/health` | Trạng thái, phiên bản, uptime |
| GET | `/health/live` | Liveness probe |
| GET | `/health/ready` | Readiness probe (200/503, danh sách `checks`) |

Thiết kế đầy đủ: [`docs/api.md`](../docs/api.md).

## Cấu trúc

```
src/
├── server.ts                  # Khởi động, graceful shutdown (SIGTERM/SIGINT)
├── app.ts                     # createApp(): middleware, routes (không listen → dễ test)
├── config/env.ts              # Đọc & kiểm tra biến môi trường bằng zod (fail-fast)
├── logger.ts                  # pino, redact header nhạy cảm
├── version.ts                 # Phiên bản từ package.json
├── routes/health.ts
└── middleware/error-handler.ts# 404 + lỗi chuẩn { error: { code, message, requestId } }
tests/                         # health.test.ts, env.test.ts
```

## Biến môi trường

| Biến | Mặc định | Ghi chú |
|---|---|---|
| `NODE_ENV` | `development` | `development` / `test` / `production` |
| `BACKEND_PORT` | `4000` | |
| `LOG_LEVEL` | `info` | |
| `CORS_ORIGINS` | `http://localhost:5173` | Danh sách URL, phân tách dấu phẩy |

## Docker

```bash
docker build -f backend/Dockerfile -t cloudjudge-backend:dev .   # chạy tại gốc repo
docker run --rm -p 4000:4000 cloudjudge-backend:dev
```

Image multi-stage, chỉ chứa dependency production, chạy user `node` (non-root), có `HEALTHCHECK`.
