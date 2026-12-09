# E2E (Playwright) — tiêu chí 4.5

Chạy trên hệ thống **thật** (PostgreSQL + Redis + Backend + Frontend đang chạy), không mock. Thư mục này **không thuộc npm workspaces**,
nên `npm run check` ở gốc repo không cài hay chạy nó.

> **Trạng thái (2026-12-09):** không Worker: 3/3 đạt (Windows). Có Worker trên cụm minikube (Codespace): **6/6 đạt**, gồm 4.1 (Đang chờ → Đang chấm → Đúng) và
> 4.2 (phân trang). Điều kiện đo: `docs/roadmap.md` mục 4.1, 4.2, 4.5. Ổ đĩa hệ thống cần còn chỗ trống: Docker Desktop và Chromium đều ghi vào đó.

## Chạy (PowerShell, trong bản sao repo của nhóm)

```powershell
npm run infra:up
$env:ADMIN_EMAIL = "admin@example.invalid"; $env:ADMIN_PASSWORD = "<mật khẩu >= 12 ký tự>"
npm run dev:backend      # cửa sổ 1 (Backend tự seed admin từ 2 biến trên)
npm run dev:frontend     # cửa sổ 2 -> http://localhost:5173

cd e2e
npm install
npx playwright install chromium
$env:E2E_ADMIN_EMAIL = $env:ADMIN_EMAIL; $env:E2E_ADMIN_PASSWORD = $env:ADMIN_PASSWORD
npm test
```

Biến tuỳ chọn: `E2E_BASE_URL` (mặc định `http://localhost:5173`), `E2E_WITH_WORKER=1` (bật test chờ kết quả "Đúng"; cần Worker chạy
với `WORKER_EXECUTION_ENABLED=true`, chỉ khi tiêu chí 3.3 đã đạt).

## Nội dung

| File | Kiểm tra |
|---|---|
| `tests/student-submission.spec.ts` | Đăng ký → mở bài → nộp → thấy "Đang chờ" → tải lại vẫn đăng nhập → lịch sử → đăng xuất. Bản có Worker: bài đúng được chấm "Đúng" |
| `tests/worker-history.spec.ts` | 4.1: thấy "Đang chờ" → "Đang chấm" → "Đúng" và bảng kết quả từng test (cần `E2E_WITH_WORKER=1`); 4.2: 21 bài nộp → phân trang lịch sử 20 + 1. `E2E_EVIDENCE_DIR` để lưu ảnh từng bước |
| `tests/lecturer-class.spec.ts` | Giảng viên tạo lớp, thêm sinh viên (hoạt động / bị khoá / không tồn tại), giao bài, xoá sinh viên; số đếm đầu trang lớp cập nhật; sinh viên không thấy khu giảng viên |

Mỗi lần chạy tạo tài khoản `@example.invalid` với hậu tố ngẫu nhiên và mật khẩu ngẫu nhiên (không có mật khẩu cố định trong mã), nên chạy lại được
trên cùng CSDL; dữ liệu thử không tự xoá — dùng CSDL dev riêng.

## Chạy với cụm minikube (có Worker)

```bash
IP=$(minikube ip); echo "$IP cloudjudge.local" | sudo tee -a /etc/hosts
kubectl -n cert-manager get secret cloudjudge-ca -o jsonpath='{.data.ca\.crt}' | base64 -d > /tmp/ca.crt
certutil -d sql:$HOME/.pki/nssdb -A -t "C,," -n cloudjudge-local-ca -i /tmp/ca.crt   # Chromium tin CA của cụm (gói libnss3-tools)
set -a; . ../.env; set +a                                                          # ADMIN_EMAIL/ADMIN_PASSWORD đã dùng khi deploy
E2E_BASE_URL=https://cloudjudge.local E2E_WITH_WORKER=1 NODE_EXTRA_CA_CERTS=/tmp/ca.crt \
  E2E_ADMIN_EMAIL="$ADMIN_EMAIL" E2E_ADMIN_PASSWORD="$ADMIN_PASSWORD" npx playwright test
```

Test 4.2 tạo 21 bài nộp cho một tài khoản nên mất ~2 phút (giới hạn 10 bài/phút, test chờ đúng `Retry-After`).

