# CLAUDE.md — Quy tắc phát triển CloudJudge

Tài liệu này dành cho mọi người (và trợ lý AI) đóng góp vào repo. Đọc kỹ trước khi sửa mã.

## 1. Bối cảnh

CloudJudge là đồ án cuối kỳ môn Điện toán đám mây: hệ thống chấm bài lập trình tự động chạy trên Kubernetes. Sản phẩm phải **chạy thật, trình diễn được và bảo vệ được** — không phải website mô phỏng.

- Kiến trúc: `docs/architecture.md` · CSDL: `docs/database.md` · API: `docs/api.md`
- Hợp đồng Backend ↔ Worker: `docs/worker-contract.md`, schema tại `contracts/`
- Lộ trình & tiêu chí nghiệm thu: `docs/roadmap.md`

## 2. Quy tắc bắt buộc

1. **Ngôn ngữ**: giao diện, tài liệu, thông báo lỗi hiển thị cho người dùng bằng **tiếng Việt**. Tên biến, hàm, commit message, mã lỗi (`code`) bằng tiếng Anh.
2. **Không hardcode** mật khẩu, API key, token, connection string có mật khẩu. Mọi cấu hình đọc từ biến môi trường và khai báo placeholder trong `.env.example`. Không commit `.env`.
3. **Không thực thi mã người dùng ngoài sandbox.** Backend không bao giờ chạy mã nộp bài. Worker chỉ được bật `WORKER_EXECUTION_ENABLED=true` khi tiêu chí 3.3 trong roadmap đã đạt.
4. **Không bịa số liệu.** Kết quả hiệu năng, load test, thời gian chạy phải là số đo thật kèm điều kiện đo; chưa đo thì ghi "chưa đo".
5. **Không tuyên bố hoàn thành** khi chưa kiểm thử. Cập nhật cột trạng thái trong `docs/roadmap.md` chỉ khi đã có minh chứng.
6. **Không dùng dịch vụ trả phí**, không deploy công khai, không push lên GitHub khi chưa được chủ repo đồng ý.
7. **Thay đổi hợp đồng** (`contracts/*.schema.json`) phải cập nhật đồng thời ví dụ, test và `docs/worker-contract.md`; tăng `schema_version` khi phá vỡ tương thích.
8. **Migration DB** chỉ thêm file mới (`database/migrations/NNN_*.sql`), không sửa migration đã áp dụng.

## 3. Cấu trúc thư mục

```
frontend/        React + TS + Vite + Tailwind (npm workspace)
backend/         Express + TS API (npm workspace)
grading-worker/  Python worker (pyproject, venv riêng)
contracts/       JSON Schema dùng chung Backend ↔ Worker
database/        migrations/, tests/ (SQL), seeds/
infrastructure/  docker-compose.dev.yml, kubernetes/
monitoring/      Prometheus, Grafana (GĐ6)
load-tests/      k6 scripts (GĐ7)
problems/        Đề bài mẫu theo định dạng problem.yaml
docs/            Tài liệu thiết kế
research/        Nghiên cứu kỹ thuật (sandbox, ...)
```

## 4. Lệnh chuẩn

```bash
npm install                     # cài FE + BE (workspaces)
npm run dev:backend             # API tại http://localhost:4000
npm run dev:frontend            # UI tại http://localhost:5173 (proxy /api → :4000)
npm run check                   # lint + typecheck + test + build cho FE & BE
npm run infra:up / infra:down   # PostgreSQL + Redis (cần .env)

cd grading-worker && python3 -m venv .venv && .venv/bin/pip install -e '.[dev]'
.venv/bin/ruff check . && .venv/bin/ruff format --check . && .venv/bin/pytest
```

## 5. Quy ước mã nguồn

- **TypeScript**: `strict`, ESM, không dùng `any` (oxlint chặn), không `console.*` trong backend — dùng `pino` logger. Backend tách `createApp()` khỏi `listen()` để test bằng supertest.
- **Frontend**: component function + hooks; gọi API qua `src/lib/api.ts`; không đặt secret vào biến `VITE_*` (bị nhúng vào bundle).
- **Python**: ≥ 3.12, `ruff` (lint + format), type hints đầy đủ, dataclass `frozen` cho dữ liệu bất biến.
- **API**: tuân theo định dạng lỗi `{ error: { code, message, requestId } }` trong `docs/api.md`.
- **Log**: JSON có cấu trúc; không log mật khẩu, token, mã nguồn bài nộp, header `authorization`/`cookie`.
- **Test**: mỗi tính năng mới phải có test (Vitest/supertest cho TS, pytest cho Python, SQL smoke cho DB).

## 6. Quy trình làm việc

1. Đọc tiêu chí nghiệm thu của giai đoạn trong `docs/roadmap.md`.
2. Làm theo nhóm thay đổi nhỏ; sau mỗi nhóm chạy `npm run check` (và pytest nếu đụng Worker).
3. Commit theo Conventional Commits: `feat(backend): ...`, `fix(worker): ...`, `docs: ...`, `chore(infra): ...`.
4. Chỉ push/mở PR khi chủ repo đã kiểm tra; CI (`.github/workflows/ci.yml`) phải xanh.
