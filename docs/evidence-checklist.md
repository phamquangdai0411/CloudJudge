# Danh sách ảnh minh chứng — Giai đoạn 1

Chụp toàn màn hình, thấy rõ lệnh và kết quả, có đồng hồ hệ thống nếu có thể. Đặt tên file theo mã để dễ đối chiếu trong báo cáo.

| Mã | Nội dung cần chụp | Cách tạo |
|---|---|---|
| GD1-01 | Thông tin môi trường Codespaces | `node -v; npm -v; python3 --version; docker --version; nproc; free -h; stat -fc %T /sys/fs/cgroup` |
| GD1-02 | Cấu trúc monorepo | `tree -L 2 -I 'node_modules\|.venv\|dist' -a` (hoặc khung Explorer của VS Code) |
| GD1-03 | Lint + typecheck + test + build FE & BE đều pass | `npm run check` |
| GD1-04 | Test Backend chi tiết (11 test) | `npm test -w backend -- --reporter=verbose` |
| GD1-05 | Test Frontend (4 test) | `npm test -w frontend -- --reporter=verbose` |
| GD1-06 | Test Worker (28 test) + ruff | `cd grading-worker && .venv/bin/ruff check . && .venv/bin/pytest -v` |
| GD1-07 | Backend khởi động + log | `npm run dev:backend` |
| GD1-08 | Health check API | `curl -i http://localhost:4000/api/v1/health` (thấy header bảo mật + `x-request-id`) |
| GD1-09 | Giao diện Frontend hiển thị "Hoạt động bình thường" | Mở cổng 5173 (tab Ports của Codespaces) |
| GD1-10 | Frontend khi Backend tắt → hiển thị lỗi, bấm "Kiểm tra lại" sau khi bật lại → OK | Dừng/khởi động backend |
| GD1-11 | Backend từ chối cấu hình sai | `BACKEND_PORT=abc npm run start -w backend` |
| GD1-12 | PostgreSQL & Redis healthy | `npm run infra:ps` |
| GD1-13 | Migration + `\dt` 9 bảng | lệnh trong `database/README.md` + `\dt` |
| GD1-14 | Kiểm thử lược đồ PASS + EXPLAIN dùng Index Scan | `schema_smoke.sql` |
| GD1-15 | Redis từ chối kết nối không mật khẩu (ACL) | `docker exec cloudjudge-dev-redis-1 redis-cli PING` → `NOAUTH` |
| GD1-16 | Docker images build thành công và chạy non-root | `docker images \| grep cloudjudge`; `docker run --rm cloudjudge-backend:dev id` |
| GD1-17 | Worker từ chối thực thi khi chưa có sandbox | `WORKER_EXECUTION_ENABLED=true .venv/bin/cloudjudge-worker; echo $?` → 3 |
| GD1-18 | `.env` không bị Git theo dõi | `git status --ignored \| grep .env`; `git check-ignore -v .env` |
| GD1-19 | Sơ đồ kiến trúc Mermaid hiển thị trên GitHub/VS Code preview | `docs/architecture.md` |
| GD1-20 | ERD | `docs/database.md` |
