# CloudJudge

**Hệ thống chấm bài lập trình tự động trên Kubernetes** — Đồ án cuối kỳ môn Điện toán đám mây.

**Bài toán:** chấm bài lập trình thủ công tốn thời gian, còn hệ thống chấm tự động thì quá tải vào sát hạn nộp và phải chạy mã không tin cậy của sinh viên. **Sản phẩm:** CloudJudge cho sinh viên viết mã ngay trên trình duyệt, nộp bài C, C++, Python và nhận kết quả chấm tự động (điểm, thời gian chạy, bộ nhớ, kết quả từng test). Bài nộp đi qua hàng đợi Redis tới các Worker chạy mã trong sandbox hai lớp (Isolate bên trong gVisor); số Worker tự tăng giảm theo độ dài hàng đợi bằng KEDA trên Kubernetes. Giảng viên quản lý lớp, giao bài và xem thống kê; quản trị viên theo dõi hàng đợi, Worker và trạng thái cụm trực tiếp. Mã nguồn bài nộp được mã hoá bằng Vault Transit.

> **Bàn giao 09/12/2026:** nhánh `cong/complete-cloudjudge` có Web sinh viên kết nối API Node, 30 bài mới ngoài sample-sum, QA qua worker/gVisor thật và **30/30 lượt thử tải chính thức** (9.000 bài, không mismatch/false TLE/system error khi chấm). Đọc [bàn giao của Công](docs/cong-handover.md), [kết quả và raw data](research/results/matrix-30-20261209/README_VI.md), [biểu đồ](research/results/matrix-30-20261209/results.png). Browser/mobile visual E2E chưa xác minh; các giới hạn lab và quan sát phụ được công bố. Cách dựng hạ tầng: [remediation-handover](docs/remediation-handover.md); [kiểm định lịch sử](audit/REMEDIATION_VI.md) giữ riêng.

## Kiến trúc tổng quan

```mermaid
flowchart LR
    FE["Frontend<br/>React"] -->|REST /api/v1| API["Backend API<br/>Express + TS"]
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
| Sinh viên | Đăng ký/đăng nhập · xem, tìm kiếm, lọc bài tập theo độ khó · viết mã trên trình duyệt · nộp bài & theo dõi trạng thái chấm · xem điểm, thời gian, bộ nhớ · lịch sử nộp bài |
| Giảng viên | Quản lý sinh viên & lớp · quản lý đề bài, test case · theo dõi kết quả chấm · thống kê điểm, tiến độ học tập |
| Quản trị viên | Giám sát hàng đợi · trạng thái Worker · hiệu năng hệ thống · quản lý hoạt động chấm bài |

## Công nghệ

| Lớp | Công nghệ |
|---|---|
| Frontend | React 19, TypeScript 5.9, Vite 8, Tailwind CSS 4 |
| Backend | Node.js 24, Express 5, zod, pino, helmet |
| Dữ liệu | PostgreSQL 17 (lưu trữ), Redis 8 (hàng đợi) |
| Worker | Python ≥ 3.12, jsonschema, Isolate trong gVisor |
| Hạ tầng | Docker, Docker Compose, Kubernetes (minikube), HPA, KEDA, OPA Gatekeeper, HashiCorp Vault, cert-manager |
| Quan sát | Prometheus, Grafana |
| Kiểm thử | Vitest, Testing Library, supertest, pytest, Playwright, k6 |
| CI/CD | GitHub Actions |

## Cấu trúc thư mục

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
├── e2e/               # Kiểm thử đầu-cuối bằng Playwright (chạy trên hệ thống thật)
├── tools/             # Script kiểm tra cụm, thực nghiệm và xác minh số liệu
├── qa/                # Kịch bản kiểm tra giao diện trên trình duyệt
├── docs/              # Tài liệu thiết kế, báo cáo kiểm thử
├── research/          # Nghiên cứu sandbox và số liệu thô của thực nghiệm
└── .github/workflows/ # CI
```

## Yêu cầu

- **Chạy Web/API trên máy:** Node.js ≥ 22.12 (khuyến nghị 24), npm ≥ 10, Docker (cho PostgreSQL 17 và Redis 8), Python ≥ 3.12 cho Worker.
- **Chạy trên Kubernetes:** Docker Desktop (Linux engine), kubectl, minikube; dành cho node ít nhất **2 CPU và 6 GiB RAM** (mọi số đo trong báo cáo dùng đúng mức này). Script dựng cụm cài gVisor, KEDA, Calico, Ingress NGINX, metrics-server, cert-manager và OPA Gatekeeper.
- **Tài khoản đám mây:** không cần. Toàn bộ hệ thống chạy trên minikube cục bộ, không dùng dịch vụ trả phí.

## Cài đặt và chạy

**Chạy nhanh trên máy (Web + API + CSDL):**

```bash
# 1. Biến môi trường (xem mục dưới)
cp .env.example .env

# 2. Cài phụ thuộc Frontend + Backend
npm install

# 3. PostgreSQL + Redis, rồi tạo lược đồ và nạp đề bài
npm run infra:up
npm run db:setup

# 4. Chạy Backend (cửa sổ 1) và Frontend (cửa sổ 2)
npm run dev:backend      # http://localhost:4000/api/v1/health
npm run dev:frontend     # http://localhost:5173
```

Chế độ này không chấm thật: Worker chỉ thực thi mã khi chạy trong cụm có sandbox gVisor.

**Chạy đầy đủ trên Kubernetes (có chấm bài, KEDA, Vault, Gatekeeper):**

```bash
bash infrastructure/kubernetes/scripts/setup-minikube.sh   # dựng cụm và các thành phần hạ tầng
bash infrastructure/kubernetes/scripts/setup-vault.sh      # Vault Transit để mã hoá mã nguồn bài nộp
bash infrastructure/kubernetes/scripts/deploy.sh           # build image, tạo Secret ngẫu nhiên, apply manifest
```

Trên Windows dùng các bước PowerShell trong [docs/remediation-handover.md](docs/remediation-handover.md) mục 2. Kịch bản trình diễn: [docs/demo-script.md](docs/demo-script.md).

## Biến môi trường

Sao chép `.env.example` thành `.env` rồi điền giá trị của bạn. Các biến bí mật (`JWT_SECRET`, `ADMIN_PASSWORD`, `POSTGRES_PASSWORD`, `REDIS_*_PASSWORD`, `GRAFANA_ADMIN_PASSWORD`) để trống trong `.env.example`: hãy sinh chuỗi ngẫu nhiên, ví dụ `openssl rand -base64 32`. `.env` đã nằm trong `.gitignore`, **không commit**. Trên Kubernetes, Secret được tạo ngẫu nhiên bởi `infrastructure/kubernetes/scripts/create-secrets.sh`; khoá dùng trong CI (nếu có) đặt ở GitHub Secrets.

## Chạy test

```bash
npm run check                                   # Frontend + Backend: lint, typecheck, test, build

cd grading-worker                               # Worker (Python)
python3 -m venv .venv && .venv/bin/pip install -e '.[dev]'
.venv/bin/ruff check . && .venv/bin/pytest

cd e2e && npm install && npx playwright install chromium && npm test   # Đầu-cuối, cần hệ thống đang chạy (xem e2e/README.md)
```

CI ([.github/workflows/ci.yml](.github/workflows/ci.yml)) chạy các bước trên cùng kiểm tra lược đồ CSDL, build và quét image Docker bằng Trivy, render manifest Kubernetes cho mỗi lần push vào `main` và mỗi pull request. Báo cáo kiểm thử đầy đủ: [docs/kiem-thu-2026-12-10.md](docs/kiem-thu-2026-12-10.md).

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
| [CLAUDE.md](CLAUDE.md) | Quy tắc phát triển (cho thành viên và trợ lý AI) |
| [AI_USE.md](AI_USE.md) | Khai báo sử dụng AI và lịch sử commit |

## Thành viên và phần việc

| Thành viên | Vai trò | Phần việc chính (xem lịch sử commit) |
|---|---|---|
| Phạm Quang Đại | Nhóm trưởng | Nền tảng dự án; Worker chấm bằng Isolate trong gVisor (ADR-04, đo overhead); Docker image Worker; xử lý ACK/NACK, thu hồi job khi Worker chết (`4c8ae57`, `85d49bf`); kiểm thử bảo mật sandbox (vòng lặp vô hạn, tràn RAM, fork bomb); luồng chấm bài phía Backend; API giảng viên/quản trị; kịch bản tải k6; test E2E với Worker thật |
| Lưu Lý Công | Thành viên | Sửa thu hồi job khi tất cả Worker dừng (`ea75633`); runner gVisor không chứa secret; ba chế độ co giãn Fixed / CPU-HPA / KEDA và ma trận thực nghiệm 30 lượt; 30 bài tập; Web sinh viên nối API, trang "Lớp của tôi", giao diện 3D; trang "Vận hành trực tiếp"; phiếu khảo sát; báo cáo kiểm thử |
| Nguyễn Thị Hồng Hân | Thành viên | Phạm vi hạ tầng theo phân công trong [audit/REPORT_VI.md](audit/REPORT_VI.md): cụm Kubernetes, Calico, Ingress TLS, PostgreSQL/Redis và PVC, NetworkPolicy, KEDA và HPA, Prometheus và dashboard Grafana, Vault (`setup-vault.sh`), OPA Gatekeeper (`1619a56`), quét image bằng Trivy (`b5843ee`); tài liệu hướng dẫn cài đặt; viết báo cáo |

**Lưu ý về tác giả commit:** phần hạ tầng trước ngày 12/12/2026 do Hân làm nhưng được commit từ máy và tài khoản của Phạm Quang Đại, nên trên GitHub đứng tên Đại. Từ ngày 12/12/2026, mỗi thành viên commit bằng tài khoản của mình và gộp qua pull request (ví dụ PR #5 của Hân).

Việc dùng công cụ AI được khai báo riêng trong [AI_USE.md](AI_USE.md).

## Bảo mật

- Không commit secret: `.env` bị `.gitignore`; chỉ `.env.example` chứa placeholder.
- Image Worker mặc định `WORKER_EXECUTION_ENABLED=false`; manifest Kubernetes bật chấm qua runner riêng Isolate/gVisor. Chỉ dùng cụm đã xác minh runtime và giới hạn ngoài; xem [bàn giao](docs/remediation-handover.md).
- Hạ tầng dev chỉ bind `127.0.0.1`.

## Giấy phép

Chưa chọn giấy phép — chủ repo sẽ quyết định trước khi công khai mã nguồn.
