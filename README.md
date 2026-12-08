# CloudJudge

**Hệ thống chấm bài lập trình tự động trên Kubernetes** — Đồ án cuối kỳ môn Điện toán đám mây.

CloudJudge cho phép sinh viên viết mã ngay trên trình duyệt, nộp bài và nhận kết quả chấm tự động (điểm, thời gian chạy, bộ nhớ). Bài nộp được đưa vào hàng đợi Redis và chấm bởi các Worker chạy mã trong sandbox cô lập; số Worker tự động tăng/giảm theo độ dài hàng đợi trên Kubernetes.

> **Bàn giao 09/12/2026:** nhánh `cong/complete-cloudjudge` có Web sinh viên kết nối API Node, 30 bài mới ngoài sample-sum, QA qua worker/gVisor thật và **30/30 lượt thử tải chính thức** (9.000 bài, không mismatch/false TLE/system error khi chấm). Đọc [bàn giao của Công](docs/cong-handover.md), [kết quả và raw data](research/results/matrix-30-20261209/README_VI.md), [biểu đồ](research/results/matrix-30-20261209/results.png). Browser/mobile visual E2E chưa xác minh; các giới hạn lab và quan sát phụ được công bố. Cách dựng hạ tầng: [remediation-handover](docs/remediation-handover.md); [kiểm định lịch sử](audit/REMEDIATION_VI.md) giữ riêng.

## Kiến trúc tổng quan

```mermaid
flowchart LR
    FE["Frontend<br/>React + Monaco"] -->|REST /api/v1| API["Backend API<br/>Express + TS"]
    API --> PG[("PostgreSQL")]
    API -->|GradingJob| MQ[["Redis<br/>(hàng đợi)"]]
    MQ --> W["Grading Workers<br/>Python + Isolate<br/>(KEDA autoscale)"]
    W -->|GradingEvent| MQ
    MQ --> API
    PROM["Prometheus"] -.-> API & MQ & W
    GRAF["Grafana"] -.-> PROM
```

Chi tiết: [docs/architecture.md](docs/architecture.md).

## Chức năng (phạm vi sản phẩm)

| Vai trò | Chức năng |
|---|---|
| Sinh viên | Đăng ký/đăng nhập · xem, tìm kiếm, lọc bài tập theo độ khó · viết mã với Monaco Editor · nộp bài & theo dõi trạng thái chấm · xem điểm, thời gian, bộ nhớ · lịch sử nộp bài |
| Giảng viên | Quản lý sinh viên & lớp · quản lý đề bài, test case · theo dõi kết quả chấm · thống kê điểm, tiến độ học tập |
| Quản trị viên | Giám sát hàng đợi · trạng thái Worker · hiệu năng hệ thống · quản lý hoạt động chấm bài |

## Công nghệ

| Lớp | Công nghệ |
|---|---|
| Frontend | React 19, TypeScript 5.9, Vite 8, Tailwind CSS 4, Monaco Editor (GĐ4) |
| Backend | Node.js 24, Express 5, zod, pino, helmet |
| Dữ liệu | PostgreSQL 17 (lưu trữ), Redis 8 (hàng đợi) |
| Worker | Python 3.13, jsonschema, Isolate (GĐ3) |
| Hạ tầng | Docker, Docker Compose, Kubernetes (minikube), HPA, KEDA |
| Quan sát | Prometheus, Grafana |
| Kiểm thử | Vitest, Testing Library, supertest, pytest, k6 |
| CI/CD | GitHub Actions |

## Cấu trúc repository

```
CloudJudge/
├── frontend/          # React SPA
├── backend/           # REST API
├── grading-worker/    # Worker chấm bài (Python)
├── contracts/         # JSON Schema hợp đồng Backend ↔ Worker
├── database/          # Migration & kiểm thử lược đồ SQL
├── infrastructure/    # Docker Compose, Kubernetes manifests
├── monitoring/        # Prometheus, Grafana
├── load-tests/        # Kịch bản k6
├── problems/          # Đề bài mẫu
├── docs/              # Tài liệu thiết kế
├── research/          # Nghiên cứu sandbox
└── .github/workflows/ # CI
```

## Bắt đầu nhanh

**Yêu cầu**: Node.js ≥ 22.12 (khuyến nghị 24), npm ≥ 10, Python ≥ 3.12, Docker.

```bash
# 1. Cấu hình môi trường (điền mật khẩu sinh ngẫu nhiên, xem chú thích trong file)
cp .env.example .env

# 2. Cài đặt phụ thuộc Frontend + Backend
npm install

# 3. Chạy Backend (terminal 1) và Frontend (terminal 2)
npm run dev:backend      # http://localhost:4000/api/v1/health
npm run dev:frontend     # http://localhost:5173

# 4. (Tuỳ chọn) PostgreSQL + Redis cho phát triển
npm run infra:up
docker exec -i cloudjudge-dev-postgres-1 sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1' \
  < database/migrations/001_init.sql
# Xem hàng đợi: docker exec cloudjudge-dev-redis-1 sh -c 'redis-cli --no-auth-warning --user backend --pass "$REDIS_BACKEND_PASSWORD" LLEN cloudjudge:grading:pending'

# 5. Grading Worker (chế độ khung, không thực thi mã)
cd grading-worker
python3 -m venv .venv && .venv/bin/pip install -e '.[dev]'
.venv/bin/pytest && .venv/bin/cloudjudge-worker
```

### Kiểm tra chất lượng

```bash
npm run check            # lint + typecheck + test + build (FE & BE)
cd grading-worker && .venv/bin/ruff check . && .venv/bin/pytest
```

### Docker images

```bash
docker build -f backend/Dockerfile -t cloudjudge-backend:dev .
docker build -f grading-worker/Dockerfile --target runtime -t cloudjudge-worker:dev .
```

## Tài liệu

| Tài liệu | Nội dung |
|---|---|
| [docs/architecture.md](docs/architecture.md) | Kiến trúc, luồng chấm bài, triển khai K8s, ADR, mô hình bảo mật |
| [docs/database.md](docs/database.md) | ERD, quyết định thiết kế CSDL |
| [docs/api.md](docs/api.md) | Thiết kế REST API, phân quyền |
| [docs/worker-contract.md](docs/worker-contract.md) | Hợp đồng message Backend ↔ Worker, hàng đợi Redis |
| [docs/roadmap.md](docs/roadmap.md) | Kế hoạch 7 giai đoạn & tiêu chí nghiệm thu |
| [docs/environment.md](docs/environment.md) | Môi trường phát triển đã kiểm tra |
| [docs/evidence-checklist.md](docs/evidence-checklist.md) | Danh sách ảnh minh chứng |
| [research/sandbox-isolation.md](research/sandbox-isolation.md) | So sánh Isolate, nsjail, gVisor, ... |
| [CLAUDE.md](CLAUDE.md) | Quy tắc phát triển |

## Bảo mật

- Không commit secret: `.env` bị `.gitignore`; chỉ `.env.example` chứa placeholder.
- Image Worker mặc định `WORKER_EXECUTION_ENABLED=false`; manifest Kubernetes bật chấm qua runner riêng Isolate/gVisor. Chỉ dùng cụm đã xác minh runtime và giới hạn ngoài; xem [bàn giao](docs/remediation-handover.md).
- Hạ tầng dev chỉ bind `127.0.0.1`.

## Giấy phép

Chưa chọn giấy phép — chủ repo sẽ quyết định trước khi công khai mã nguồn.
