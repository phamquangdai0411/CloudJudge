# Bàn giao — tiếp tục phần Web/API (Công)

> Tài liệu dưới là bàn giao lịch sử 06/12. Bản nhánh `cong/complete-cloudjudge` ngày 08/12:
> đọc [bàn giao khắc phục](remediation-handover.md) và [bằng chứng](../audit/REMEDIATION_VI.md).
> Không dùng trạng thái CI/Vault/Gatekeeper hoặc số đo cũ dưới đây làm nghiệm thu bản mới.

Cập nhật 2026-12-06. Tài liệu này giúp người tiếp nhận (Công) dựng lại toàn bộ hệ thống trên máy của mình, biết
cái gì đã chạy thật và việc nào còn lại. Quy tắc làm việc của repo: [`CLAUDE.md`](../CLAUDE.md) — đọc trước.

## 1. Lấy mã nguồn

Toàn bộ phần đã làm nằm trên nhánh **`feat/infra-redis`** (PR #1 vào `main`; nếu PR đã merge thì dùng `main`).

```bash
git clone https://github.com/phamquangdai0411/CloudJudge.git && cd CloudJudge
git switch feat/infra-redis        # bỏ qua nếu PR #1 đã merge vào main
```

Nên dùng **GitHub Codespaces** (cấu hình đã kiểm chứng: 2 vCPU / 8 GB / 32 GB đĩa, `docs/environment.md`). Máy cá
nhân cần Docker, Node.js 24, Python 3.13, minikube, kubectl.

**Bí mật không nằm trong repo và không cần xin ai**: mật khẩu PostgreSQL/Redis, `JWT_SECRET`, khóa Vault đều do script
tự sinh trên cụm của bạn. Không gửi file `.env` hay `secrets/` cho nhau qua chat.

## 2. Dựng môi trường

### 2.1 Phát triển Backend/Frontend (không cần cụm)

```bash
npm install
cp .env.example .env                     # điền mật khẩu sinh ngẫu nhiên theo chú thích trong file
npm run infra:up                          # PostgreSQL + Redis bằng Docker Compose
npm run db:setup                          # migration + nạp đề trong problems/
npm run dev:backend                       # http://localhost:4000/api/v1/health
npm run dev:frontend                      # http://localhost:5173 (proxy /api -> :4000)
npm run check                             # lint + typecheck + test + build (bắt buộc trước khi commit)
```

Không có Worker thì bài nộp đứng ở `queued` — bình thường. Muốn chấm thật phải dùng cụm (Worker cần gVisor).

Test tích hợp Backend cần CSDL riêng cho test (bị xoá sạch schema mỗi lần chạy): xem `backend/README.md`.

### 2.2 Cụm minikube (hệ thống đầy đủ: chấm bài, KEDA, Grafana)

```bash
infrastructure/kubernetes/scripts/setup-minikube.sh   # minikube + ingress + KEDA + cert-manager + gVisor + Gatekeeper
infrastructure/kubernetes/scripts/setup-vault.sh      # Vault (lần đầu tạo secrets/vault-init.json — SAO LƯU file này)
infrastructure/kubernetes/scripts/deploy.sh           # build 3 image, tạo Secret, apply manifest
```

Chi tiết và cách kiểm tra: `infrastructure/kubernetes/README.md`. Gọi API qua Ingress HTTPS:

```bash
kubectl -n cert-manager get secret cloudjudge-ca -o jsonpath='{.data.ca\.crt}' | base64 -d > /tmp/ca.crt
curl --cacert /tmp/ca.crt --resolve cloudjudge.local:443:$(minikube ip) https://cloudjudge.local/api/v1/health
```

**Lưu ý trên Codespace** (đã gặp nhiều lần):

- Codespace tự dừng khi để lâu -> minikube dừng. Chạy lại `setup-minikube.sh` rồi `setup-vault.sh` (unseal), dữ liệu
  CSDL vẫn còn.
- Đĩa 32 GB rất chật (image minikube + 3 image dự án). Hết chỗ thì `docker image prune -f`, `docker builder prune -f`.
  **Không** chạy `crictl rmi --prune` trong minikube: lệnh này xoá cả image `cloudjudge-*` đang không có Pod dùng
  (Worker khi đã scale về 0) -> phải `minikube image load` lại.
- RAM 8 GB không đủ chạy đồng thời Gatekeeper và Grafana: `scripts/profile.sh` để chuyển qua lại.

## 3. Hiện trạng (đã kiểm chứng)

| Thành phần | Trạng thái | Tài liệu |
|---|---|---|
| Hạ tầng K8s, HPA, KEDA, NetworkPolicy, TLS, Gatekeeper, Vault, Prometheus/Grafana | ✅ chạy thật (GĐ6) | `infrastructure/kubernetes/README.md`, `monitoring/README.md` |
| Worker chấm bài trong Isolate + gVisor, ACK/NACK, reaper, metrics | ✅ (GĐ3) | `grading-worker/README.md`, `docs/worker-contract.md` |
| **Backend API**: đăng ký/đăng nhập (argon2id + JWT), đề bài + test case (CRUD), nộp bài + outbox + nhận kết quả, giới hạn nộp bài; **giảng viên** (lớp, sinh viên/CSV, giao bài, bài nộp, thống kê) và **admin** (người dùng, hàng đợi, Worker, rejudge, list `dead`) | ✅ có test tích hợp, chạy end-to-end trên cụm (C, C++, Python) | `backend/README.md`, `docs/api.md` (mục **[Đã có]**) |
| Load test k6: 300 lượt nộp / 10 phút | ✅ 301/301 chấm xong, 0 verdict sai | `load-tests/README.md` |
| CI (lint, test, build image, quét Trivy) | ✅ xanh trên PR #1 | `.github/workflows/ci.yml` |
| **Frontend** | ❌ mới có trang kiểm tra kết nối Backend | `frontend/` |

Tiến độ theo tiêu chí: `docs/roadmap.md` (cột trạng thái, chỉ đánh ✅ khi có minh chứng).

## 4. Việc còn lại

Theo bảng phân công, phần Web/API, đề bài, k6 và khảo sát là của Công. Thứ tự gợi ý — mỗi việc có tiêu chí
nghiệm thu trong `docs/roadmap.md`:

### 4.1 Giao diện sinh viên (GĐ2 + GĐ4) — ưu tiên cao nhất

API đã sẵn sàng, chỉ cần gọi qua `frontend/src/lib/api.ts` (thêm hàm cho từng endpoint):

- React Router; trang đăng nhập/đăng ký; lưu `accessToken` (gửi `Authorization: Bearer`).
- Danh sách bài tập (lọc `difficulty`, tìm `search`, phân trang `meta`), chi tiết đề + test mẫu.
- Monaco Editor, chọn ngôn ngữ trong `allowedLanguages`, `POST /submissions` -> hỏi `GET /submissions/{id}` mỗi 1–2 s
  tới khi `status` khác `queued`/`running` (SSE để sau). Hiển thị điểm, thời gian, bộ nhớ, verdict từng test.
- Lịch sử nộp bài (`GET /submissions`, phân trang). Lỗi 429 -> báo "nộp quá nhanh, thử lại sau `Retry-After` giây".
- Tiêu chí: 4.1, 4.2; E2E Playwright 4.5.

Giao diện giảng viên và admin (API đã có, `docs/api.md` mục 6–7): quản lý lớp + nhập CSV sinh viên, giao bài, bảng
bài nộp, thống kê (biểu đồ phân bố điểm, tiến độ), quản lý đề/test case; trang admin hiển thị `GET /admin/queue`
(tiêu chí 5.3), Worker, người dùng, rejudge, list `dead`. Khi nộp bài từ trang của lớp, gửi kèm `courseId`.

### 4.2 Backend còn thiếu

| Việc | Ghi chú |
|---|---|
| Refresh token (cookie `HttpOnly`) + logout | `docs/api.md` mục 3 |
| Seed tài khoản admin từ biến môi trường | Phạm vi GĐ2 |
| `/metrics` bằng prom-client | Panel theo route trong Grafana đang chờ (`monitoring/README.md`) |
| SSE `GET /submissions/{id}/events` | Thay cho hỏi định kỳ |
| Mã hoá mã nguồn bằng Vault Transit | Hạ tầng đã có; hợp đồng gọi Vault: `infrastructure/kubernetes/README.md` mục 5 "Hợp đồng cho Backend". Cần **migration mới** `002_*.sql` (cột bản mã; CHECK 64 KiB hiện tại không chứa nổi bản mã). Không sửa `001_init.sql` |

Kiến trúc luồng chấm (outbox -> Redis -> Worker -> results) đã chạy; thêm tính năng không cần đụng Worker. Đổi nội dung
message Backend <-> Worker phải theo `docs/worker-contract.md` mục 6.

### 4.3 Đề bài, đo đạc, nghiên cứu

- **30 đề mẫu** theo định dạng `problems/README.md` (mới có `sample-sum`). Pod Backend tự nạp đề trong `problems/` khi
  khởi động (initContainer `db-setup`); phát triển cục bộ: `npm run db:setup`.
- **7.2 (chưa chốt)**: chạy lại `REPEATS=3 load-tests/compare-workers.sh`. Số đo hiện có cho thấy trên node 2 vCPU,
  KEDA tối đa 5 Worker chậm hơn 1 Worker và chấm sai (bài đúng -> TLE vì tranh CPU) -> cần chốt cùng Hân
  `maxReplicaCount` (đề xuất 2) trong `infrastructure/kubernetes/base/worker/keda.yaml`.
- Có thêm đề thì k6 nên dùng nhiều đề (hiện chỉ `sample-sum`, `load-tests/lib/common.js`).
- So sánh HPA vs KEDA, dùng thử trên lớp + khảo sát: chưa bắt đầu.
- Đo trên cụm còn thiếu: 2.5 (dừng PostgreSQL -> `/health/ready` 503) và 4.3 (dừng Redis khi nộp -> chấm bù khi
  Redis chạy lại). Mã đã có và có test tích hợp; chỉ thiếu minh chứng trên cụm.

## 5. Quy trình

1. Tạo nhánh mới từ nhánh hiện tại (hoặc `main` sau khi PR #1 merge): `git switch -c feat/frontend-student`.
2. Làm theo nhóm thay đổi nhỏ, `npm run check` (và `pytest` nếu đụng Worker) trước mỗi commit; Conventional Commits.
3. Cập nhật `docs/roadmap.md` chỉ khi có minh chứng; số đo phải là số thật kèm điều kiện đo.
4. Mở PR, CI phải xanh, chủ repo duyệt trước khi merge.
