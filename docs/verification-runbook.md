# Quy trình kiểm chứng trên máy của nhóm

Mục đích: chạy những kiểm tra mà môi trường soạn mã (không có Docker, Kubernetes, trình duyệt) không làm được, rồi ghi kết quả thật vào
`docs/roadmap.md`. **Chưa mục nào dưới đây được chạy** tại thời điểm viết; không đánh dấu ✅ trước khi có kết quả.
Lệnh viết cho PowerShell trên Windows; chạy trong một bản sao riêng của repo để không đụng thư mục đang làm việc.

## 0. Lấy nhánh vào thư mục riêng

```powershell
cd D:\CloudJudge
git worktree add ..\CloudJudge-int integration/lecturer-admin
cd ..\CloudJudge-int
npm install
Copy-Item .env.example .env   # rồi điền: POSTGRES_PASSWORD, REDIS_BACKEND_PASSWORD, REDIS_WORKER_PASSWORD, REDIS_KEDA_PASSWORD (openssl rand -hex 24)
```

## 1. Integration test trên PostgreSQL 17 + Redis 8 thật (xóa schema `public` của CSDL test, chỉ trỏ vào CSDL riêng)

```powershell
npm run infra:up
docker compose -f infrastructure/docker-compose.dev.yml --env-file .env exec postgres psql -U cloudjudge -c "CREATE DATABASE cloudjudge_test"
$pw  = (Select-String -Path .env -Pattern '^POSTGRES_PASSWORD=(.*)$').Matches[0].Groups[1].Value
$rpw = (Select-String -Path .env -Pattern '^REDIS_BACKEND_PASSWORD=(.*)$').Matches[0].Groups[1].Value
$env:TEST_DATABASE_URL = "postgresql://cloudjudge:$pw@127.0.0.1:5432/cloudjudge_test"
$env:TEST_REDIS_URL    = "redis://backend:$rpw@127.0.0.1:6379/0"
npm run check
```

Mong đợi: thoát 0, không test nào bị bỏ qua ở `tests/integration/`. Trong môi trường thay thế, 119/120 test đạt; test còn lại (giới hạn nộp bài, tiêu chí 4.4)
cần `EXPIRE … NX` của Redis ≥ 7 nên **dự kiến đạt** trên Redis 8. Nếu có test nào thất bại, giữ nguyên log gửi lại.

## 2. Thử giao diện bằng trình duyệt thật (cookie refresh, đăng ký, giảng viên, quản trị)

```powershell
$env:DATABASE_URL = $env:TEST_DATABASE_URL   # hoặc CSDL dev riêng; Backend tự áp dụng migration khi khởi động nếu cấu hình như README
$env:ADMIN_EMAIL = "admin@example.invalid"; $env:ADMIN_PASSWORD = "<mật khẩu >= 12 ký tự>"
npm run dev:backend      # cửa sổ 1
npm run dev:frontend     # cửa sổ 2, mở http://localhost:5173
```

Đánh dấu từng dòng sau khi tự thấy kết quả:

| # | Thao tác | Mong đợi | Kết quả |
|---|---|---|---|
| 1 | Bấm "Đăng ký sinh viên", điền đủ, bấm Đăng ký | vào thẳng danh sách bài tập | |
| 2 | Tải lại trang (F5) khi đã đăng nhập | không bị đăng xuất, không thấy form đăng nhập | |
| 3 | Đăng xuất rồi F5 | về form đăng nhập | |
| 4 | Đăng nhập admin; DevTools → Application → Cookies | có cookie `cj_refresh`, HttpOnly, SameSite=Strict, Path `/api/v1/auth` | |
| 5 | Quản trị → Người dùng: đổi vai trò một tài khoản thành Giảng viên | đổi được; không đổi được vai trò của chính mình | |
| 6 | Đăng nhập tài khoản giảng viên: tạo lớp, dán email sinh viên, giao một bài có hạn | lớp hiện số sinh viên và số bài đúng | |
| 7 | Quản trị → Hệ thống / Hàng đợi / Worker | không lỗi; số khớp `LLEN` Redis (`redis-cli`) | |
| 8 | Khoá một tài khoản rồi dùng tài khoản đó đăng nhập | bị từ chối | |

Không có Worker nên bài nộp sẽ dừng ở `queued`; việc chấm cần cụm (mục 4).

## 3. Mã hóa mã nguồn với Vault thật (cụm minikube)

Làm theo `infrastructure/kubernetes/README.md` mục 5 (chạy `setup-vault.sh`), đặt `SOURCE_ENCRYPTION=vault` trong ConfigMap Backend, deploy lại, nộp một bài rồi kiểm tra:

```sql
SELECT left(source_code, 9) AS prefix, source_encrypted FROM submissions ORDER BY created_at DESC LIMIT 3;
SELECT source_encrypted, left(payload::text, 200) FROM outbox_events ORDER BY created_at DESC LIMIT 3;
```

Mong đợi: `prefix = vault:v1:`, `source_encrypted = true`, payload outbox không chứa mã nguồn rõ; bài vẫn được chấm đúng (Worker nhận mã rõ qua Redis theo hợp đồng).
Ghi chú: mã nguồn vẫn là bản rõ trong job Redis và trong Worker lúc chấm.

## 4. Diễn tập demo và đo lại hiệu năng

- Diễn tập `docs/demo-script.md` một lần đầy đủ trên cụm; sửa chỗ lệch vào chính tài liệu đó.
- Đo lại với mã có Vault (mã hóa thêm một lời gọi Vault mỗi bài nộp và mỗi lần relay): dùng cùng giao thức ma trận (`research/results/matrix-30-20261209/README_VI.md`), ghi rõ commit.
  Chưa đo thì giữ ghi chú "chưa đo" trong `docs/matrix-30-analysis.md` mục 7.
  Bản đo hẹp hơn, làm được trong khoảng 1,5 giờ trên cụm Codespace (A/B `off`/`vault`, 1 Worker, 5 vòng; **không phải** giao thức ma trận): `docs/vault-overhead-measurement.md`.

## 5. Gửi kết quả

Gửi lại: đầu ra `npm run check` (dòng tổng kết), bảng mục 2 đã điền, và (nếu làm) kết quả mục 3–4. Sau đó cập nhật `docs/roadmap.md`
(chỉ đổi trạng thái cho mục có kết quả) và dọn: `git worktree remove ..\CloudJudge-int` (không xóa nhánh), `npm run infra:down`.
