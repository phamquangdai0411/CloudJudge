# Kế hoạch triển khai & tiêu chí nghiệm thu

> Bảng dưới giữ các mốc lịch sử05–06/12. Đánh giá bản khắc phục08/12 ở
> [REMEDIATION_VI.md](../audit/REMEDIATION_VI.md): worker chỉ sẵn sàng một phần, chưa đủ corpus/fault matrix
> và thử nghiệm≥5lượt/tổ hợp. Không suy ra chứng nhận bảo mật mới từ dấu hoàn thành cũ.
> Mã hóa/Vault/OPA mở rộng cần thống nhất lại người phụ trách theo yêu cầu mới của Công.

Mỗi giai đoạn chỉ được coi là **hoàn thành** khi mọi tiêu chí nghiệm thu đã được kiểm tra thực tế và có minh chứng (log, ảnh chụp, kết quả test). Không ghi nhận kết quả chưa đo.

| GĐ | Tên | Trạng thái |
|---|---|---|
| 1 | Nền móng dự án | ✅ Hoàn thành (xem mục 1) |
| 2 | Xác thực, người dùng, đề bài | 🔄 API: 2.1–2.4, 2.6 ✅ (2026-12-06); 2.5 ✅ trên cụm (2026-12-09). Refresh token, seed admin, sửa/xoá đề + CRUD test case (PR #2) và giao diện đã hiện thực (2026-12-09), test tự động trong môi trường thay thế (xem "Tiến độ 2026-12-09"); chờ chạy lại trên PostgreSQL 17 + Redis ≥ 7 của nhóm |
| 3 | Sandbox & Grading Worker | ✅ Hoàn thành (xem mục 3), gồm reaper thu hồi job của Worker đã chết |
| 4 | Luồng chấm bài end-to-end + giao diện sinh viên | 🔄 API nộp bài + outbox + nhận kết quả chạy trên cụm; 4.4 ✅; 4.1, 4.2, 4.3, 4.5 ✅ (2026-12-09, trên cụm có Worker); còn SSE (chưa làm; giao diện dùng polling) |
| 5 | Chức năng giảng viên & quản trị | 🔄 API xong (2026-12-07): 5.1, 5.2, 5.4 ✅; 5.3 API ✅. Giao diện giảng viên và quản trị đã có (2026-12-09), test với API giả; đã thử tay trên trình duyệt thật (xem trên) và luồng giảng viên (tạo lớp, thêm sinh viên, giao bài, xoá) chạy bằng E2E Playwright 2026-12-09 |
| 6 | Kubernetes, HPA/KEDA, Monitoring | 🔄 Đang làm — 6.1–6.5 đã kiểm chứng; TLS, Gatekeeper, Vault (phía hạ tầng) xong; Backend đã tích hợp Vault và chạy với Vault thật trên cụm (2026-12-09) |
| 7 | Load test, CI/CD, hoàn thiện báo cáo | 🔄 7.1 ✅, 7.2 ✅ (ma trận 30 lượt, mô tả), 7.3 ✅, 7.4 ✅; còn báo cáo/slide |

### Quyết định phạm vi (2026-12-05)

Các hạng mục bảo mật nêu trong thuyết minh đề cương: **làm cả 4**. Cụm demo/thí nghiệm: **minikube 1 node**
(Codespaces 2 vCPU); báo cáo nêu rõ giới hạn 1 node và hướng mở rộng nhiều máy.

| Hạng mục | Phụ trách | Gắn với GĐ | Tiêu chí nghiệm thu | Trạng thái |
|---|---|---|---|---|
| Hàng đợi Redis (thay RabbitMQ), tên khóa và quy trình thử lại | Hân (hạ tầng) | 6 | `docs/worker-contract.md` mục 1; ACL, AOF, KEDA đã kiểm chứng | ✅ Đã chốt |
| TLS ở Ingress (cert-manager, chứng chỉ tự ký) | Hân | 6 | `curl https://cloudjudge.local` thành công với CA của cụm; HTTP chuyển hướng sang HTTPS | ✅ (2026-12-05) — HTTPS 200 với CA cụm, HTTP → 308; `infrastructure/kubernetes/README.md` mục 4 |
| gVisor (RuntimeClass) cho Worker | Đại, Hân hỗ trợ dựng cụm | 3 | Pod Worker chạy với `runtimeClassName: gvisor`; `dmesg` trong Pod cho thấy kernel gVisor; bộ test tấn công 3.3 vẫn đạt | ✅ (2026-12-05) — `uname` trong Pod: `4.19.0-gvisor`; 3.3 đạt trong gVisor (`research/spike-gvisor-isolate.md`) |
| OPA/Gatekeeper | Hân | 6 | Ràng buộc: cấm container root (ngoại lệ: Pod Worker chạy root **bên trong gVisor**, ADR-04), bắt buộc `resources.limits`, Worker bắt buộc gVisor. Pod vi phạm bị từ chối khi `kubectl apply` | ✅ (2026-12-05) — `scripts/test-policies.sh` 8/8 (đúng luật từ chối), audit 0 vi phạm, Worker vẫn chấm đúng dưới luật; `infrastructure/kubernetes/README.md` mục 4. Giới hạn: máy 8 GB không chạy cùng lúc Gatekeeper và Grafana → luân phiên bằng `scripts/profile.sh` |
| Vault Transit (mã hoá mã nguồn bài nộp) | Hân dựng Vault, Công tích hợp Backend | 6 + 4 | Cột mã nguồn trong CSDL là bản mã; Worker/Backend giải mã được; không có khóa trong repo | 🔄 Phần Hân ✅ (2026-12-05): Vault + Transit + quyền Backend, `scripts/test-vault.sh` 13/13, bản mã còn giải mã được sau khi Vault khởi động lại; `infrastructure/kubernetes/README.md` mục 5. Phần Backend 🔄 (2026-12-09): migration `002_encrypt_source_code.sql` (cột `source_encrypted`, CHECK mới cho bản mã), `backend/src/services/source-vault.ts` (Kubernetes auth + encrypt/decrypt), bản mã nằm trong `submissions` và `outbox_events`, relay giải mã ngay trước khi đẩy vào Redis, Worker không gọi Vault. Test: unit và tích hợp với Vault **giả** (`backend/tests/support/fake-vault.ts`). **Trên cụm với Vault thật ✅ (2026-12-09, Codespace 2 vCPU/8 GB, minikube 1 node, chế độ `policies`, nhánh `integration/lecturer-admin` @ 15642bc, `SOURCE_ENCRYPTION=vault`)**: `test-vault.sh` 13/13; bài C++ nộp qua Ingress được lưu `vault:v1:…`, `source_encrypted = true`, chuỗi đánh dấu trong mã không có trong `submissions` lẫn `outbox_events`; Worker chấm `accepted` 100 (5/5); audit log Vault có `transit/encrypt` và `transit/decrypt`, không chứa chuỗi đánh dấu. Xoá Pod `vault-0` (Vault sealed) → `POST /submissions` trả 503 `SERVICE_UNAVAILABLE`, không ghi bản rõ; chạy lại `setup-vault.sh` → rejudge bài cũ (attempt 2) giải mã được, `accepted` 100. Mặc định trong repo vẫn `SOURCE_ENCRYPTION=off` (bật cần chạy `setup-vault.sh` trước `deploy.sh`). Giới hạn: mã nguồn vẫn ở dạng rõ trong job Redis (`pending`/`processing`) và trong Worker lúc chấm (hợp đồng Backend ↔ Worker không đổi) |

> **Rủi ro tài nguyên**: Gatekeeper và Vault chiếm thêm CPU/RAM trên node 2 vCPU (lúc rảnh requests đã ở 81%).
> Mỗi hạng mục phải đo lại `kubectl describe node` sau khi cài. Nếu không xếp lịch được Worker khi tải cao thì ghi
> nhận là giới hạn đã đo, không bỏ qua im lặng.
>
> **Đo lại 2026-12-09 (Worker 2 container `worker` + `runner`, request 50m + 500m = 550m)**: requests lúc rảnh của phần còn lại vẫn 1627m/2000m,
> nên Pod Worker **không xếp lịch được** (`FailedScheduling: Insufficient cpu`) dù chỉ cần 1 Worker; bài nộp đứng `queued`.
> Để kiểm chứng tạm hạ request CPU của `runner` còn 300m bằng `kubectl patch` (không sửa manifest, limit giữ 1 CPU): 1 Worker chạy,
> nhưng k6 20 bài/30 s cho KEDA đòi 3 replica thì chỉ 1 Running, 2 `Pending`. Trên Codespace đầy đủ thành phần, thực tế chỉ có 1 Worker.
> Cần nhóm quyết định (Hân/Đại): hạ request của `runner` trong overlay minikube, hoặc tắt bớt thành phần khi demo/đo.
>
> Đo sau Gatekeeper (2026-12-05): CPU requests lúc rảnh vẫn 81% (Gatekeeper chỉ 30m). Giới hạn thật là **RAM**:
> Gatekeeper và Grafana không chạy cùng lúc được trên máy 8 GB (`infrastructure/kubernetes/README.md`, mục 3).
> Vault đo lúc rảnh: 3m CPU, 62Mi RAM; requests lúc rảnh sau Vault 1627m (81%); KEDA vẫn lên đủ 5 Worker
> (23 job nặng, 0 `Pending`), nhưng thời gian chấm tăng (~100 s so với 43,6–53,3 s) và có 1 bài đúng bị TLE —
> ghi ở `infrastructure/kubernetes/README.md` mục 6.

### Tiến độ 2026-12-09 (nhánh `integration/lecturer-admin`) và giới hạn kiểm thử

Đã làm: gộp PR #2 (API giảng viên/quản trị, sửa/xoá đề, test case); Backend: `/metrics`, seed admin, mã hóa mã nguồn bằng Vault Transit,
refresh token (cookie HttpOnly, xoay vòng, thu hồi); Frontend: khôi phục phiên, trang giảng viên và quản trị, đăng ký sinh viên;
Worker: backoff khi thử lại; hạ tầng: NetworkPolicy cho Prometheus, nạp `ADMIN_*` vào Secret của Backend.

Kết quả chạy trong **môi trường thay thế** (VM Linux không có Docker/Kubernetes; PostgreSQL 16.2 và Redis 6.2.14 từ gói pip):
`npm run check` thoát 0 (lint, typecheck, test, build); Backend 119/120 test đạt khi có PostgreSQL + Redis, Frontend 46/46, Worker 136 đạt và 42 bị bỏ qua
(cần Isolate/gVisor hoặc Redis ACL thật), `ruff` sạch. Test thất bại duy nhất là giới hạn nộp bài 4.4: Backend dùng `EXPIRE … NX` (cần Redis ≥ 7.0) nên không chạy được trên Redis 6.2.
Với giao diện giảng viên/quản trị và backoff của Worker, đã thử mutation (cố ý phá chặn quyền, xác nhận trước khi xoá, thời gian chờ, "lượt cuối không chờ") và test đều bắt được.

**Đã kiểm chứng trên máy của nhóm (2026-12-09, Windows 11, Docker 29.7.2, Node 26.14.0):** trong bản sao riêng của nhánh `integration/lecturer-admin`
(commit `002ba5c`), PostgreSQL 17.12 (`postgres:17-alpine`) và Redis (`redis:8-alpine`, đăng nhập bằng ACL user `backend`) bằng `docker compose`,
`npm run check` thoát 0: Backend **120/120** test đạt (5 file integration, gồm giới hạn nộp bài 4.4 mà Redis 6.2 không chạy được), Frontend **46/46**;
lint 0 lỗi, 1 cảnh báo của React Compiler ở `frontend/src/App.tsx` (đọc `ref` lúc render; thử đổi sang `useState` làm cảnh báo tăng lên 5 nên giữ nguyên). Với migration 001, `citext` và `pg_trgm` có thật, không còn mô phỏng.
Chưa xác nhận số phiên bản Redis (lệnh `INFO server` trong script trả về rỗng; chỉ biết tag image là 8). Không chạy Worker, `ruff`/`pytest` Worker ở lần này.

**Đã thử giao diện trên trình duyệt thật (2026-12-09, trình duyệt tích hợp của app Claude, Backend + Frontend chạy dev trên máy nhóm, PostgreSQL/Redis như trên, không có Worker):**
7/8 bước của bảng trong [`verification-runbook.md`](verification-runbook.md) đạt, 1 bước đạt một phần. Đạt: (1) đăng ký sinh viên rồi vào thẳng danh sách 31 bài; (2) tải lại trang vẫn đăng nhập (`/auth/refresh` 200), `document.cookie` rỗng, không có token trong `localStorage`; (3) đăng xuất (204) rồi tải lại thì về form đăng nhập (refresh 401); (5) admin đổi vai trò sinh viên → giảng viên (PATCH 200), ô vai trò của chính admin bị khoá; (6) giảng viên tạo lớp (201), thêm sinh viên bằng email (1 thêm, 1 "không tìm thấy"), giao bài có hạn nộp, danh sách lớp hiện "1 sinh viên · 1 bài"; (7) trang Hệ thống/Hàng đợi/Worker/Job lỗi tải được; sau một bài nộp (202, trạng thái "Đang chờ") trang Hàng đợi hiện `pending = 1` (relay đã đẩy job vào Redis thật); (8) khoá tài khoản (có bước xác nhận) rồi đăng nhập bị 401. Đạt một phần: (4) chỉ xác nhận cookie không đọc được từ JavaScript; chưa kiểm tra `SameSite=Strict` và `Path` vì trình duyệt tích hợp không hiện thuộc tính cookie. Không đối chiếu `pending` với `redis-cli LLEN` (chưa chạy lệnh đó).
Phát hiện khi thử: (a) `npm run db:setup` ở gốc repo hỏng trên Windows vì cú pháp `VAR=value` kiểu Unix, đã sửa bằng `cross-env`, nếu không thì Backend báo `relation "outbox_events" does not exist`; (b) thông báo "không tìm thấy" khi thêm sinh viên đang bị khoá dễ gây hiểu nhầm (mã chỉ tìm tài khoản đang hoạt động); (c) dòng "0 sinh viên · 0 bài" ở đầu trang lớp không tự cập nhật sau khi thêm sinh viên hay giao bài, chỉ đúng sau khi quay lại danh sách lớp. Đã sửa (b), (c) ngày 2026-12-09: API trả thêm `inactive` cho tài khoản bị khoá, giao diện hiện riêng và đọc lại số đếm sau mỗi thay đổi; có test tích hợp (14/14 file `lecturer-admin`) và test component (13/13 file `staff`, đã thử gỡ một lần gọi cập nhật thì test đỏ); **đã duyệt lại trên trình duyệt thật bằng E2E Playwright (2026-12-09)**: test giảng viên kiểm đúng dòng tổng "tài khoản bị khoá 1 · không tìm thấy 1" cùng hai dòng giải thích riêng, và số đếm đầu trang lớp sau mỗi bước thêm sinh viên, giao bài, xoá sinh viên. Chỉ thử một cửa sổ rộng 1024×768, chưa thử di động.

**Chưa kiểm chứng, cần chạy lại trên máy của nhóm trước khi ghi ✅:**
Thuộc tính cookie refresh (`SameSite`, `Path`) trên trình duyệt thật; giao diện trên di động; diễn tập demo trên giao diện (phần lệnh/API đã diễn tập 2026-12-09, `docs/demo-script.md`);
đo lại **ma trận 30 lượt** với mã có Vault (đã có phép đo hẹp A/B `off` ↔ `vault`, 1 Worker, 5 lượt mỗi nhóm, 2026-12-09: p95 `POST /submissions` trung vị 87,1 → 246,2 ms; chờ hàng đợi/end-to-end chưa tách được khỏi nhiễu, xem `docs/vault-overhead-measurement.md` mục 8). Đã chạy trên cụm Codespace ngày 2026-12-09: Vault thật, gVisor, Gatekeeper 8/8, Grafana, 2.5, 4.3.

---

## Giai đoạn 1 — Nền móng

**Phạm vi**: cấu trúc monorepo, tài liệu kiến trúc/DB/API/hợp đồng, khung FE/BE/Worker, hạ tầng dev.

| # | Tiêu chí nghiệm thu | Cách kiểm tra | Kết quả |
|---|---|---|---|
| 1.1 | Có đủ thư mục monorepo theo yêu cầu | `ls` | ✅ |
| 1.2 | `npm run lint`, `typecheck`, `test`, `build` pass | chạy tại gốc repo | ✅ |
| 1.3 | Backend trả `GET /api/v1/health` 200 | `curl` | ✅ |
| 1.4 | Frontend khởi động, gọi Backend qua proxy, hiển thị trạng thái | `curl :5173/api/v1/health` qua proxy + 4 test component; kiểm tra trực quan trên trình duyệt: **chủ repo cần xác nhận** (ảnh GD1-09) | ✅ (tự động) |
| 1.5 | Schema DB áp dụng được trên PostgreSQL 17, ràng buộc hoạt động | `schema_smoke.sql` | ✅ |
| 1.6 | Contract JSON Schema có test hợp lệ/không hợp lệ | `pytest` | ✅ |
| 1.7 | Docker image Backend & Worker build được, chạy non-root | `docker build`, `docker run id` | ✅ |
| 1.8 | Không có secret trong repo | `git grep`, `.gitignore` chặn `.env` | ✅ |
| 1.9 | Worker từ chối thực thi khi chưa có sandbox | `WORKER_EXECUTION_ENABLED=true` → exit 3 | ✅ |

## Giai đoạn 2 — Xác thực, người dùng, đề bài

**Phạm vi**: kết nối PostgreSQL (pool `pg`), công cụ migration có version, đăng ký/đăng nhập (argon2id + JWT + refresh token), phân quyền theo role, CRUD đề bài & test case, danh sách bài tập có tìm kiếm/lọc/phân trang, `/health/ready` kiểm tra DB và Redis, seed admin từ biến môi trường. FE: React Router, trang đăng nhập/đăng ký, danh sách & chi tiết bài tập.

| # | Tiêu chí nghiệm thu |
|---|---|
| 2.1 | Đăng ký → đăng nhập → gọi `/auth/me` thành công; mật khẩu trong DB là hash argon2id — ✅ (2026-12-06) `backend/tests/integration/api.test.ts`, PostgreSQL 17 thật |
| 2.2 | Sinh viên gọi API tạo đề nhận 403; giảng viên tạo được đề — ✅ (2026-12-06) `backend/tests/integration/api.test.ts` |
| 2.3 | Lọc theo độ khó và tìm theo tiêu đề trả đúng kết quả (integration test với PostgreSQL thật) — ✅ (2026-12-06) `backend/tests/integration/api.test.ts` |
| 2.4 | Test case ẩn không bao giờ xuất hiện trong response của sinh viên (có test) — ✅ (2026-12-06) `backend/tests/integration/api.test.ts` (chi tiết đề và chi tiết bài nộp) |
| 2.5 | `/health/ready` trả 503 khi dừng PostgreSQL, 200 khi khởi động lại — đã hiện thực (PostgreSQL là check bắt buộc, Redis chỉ báo cáo để không chặn 4.3) — ✅ trên cụm (2026-12-09, Codespace 2 vCPU/8 GB, minikube 1 node, chế độ `policies`, nhánh `integration/lecturer-admin` @ 15642bc): `kubectl scale statefulset postgres --replicas=0` → `/health/ready` 503 sau 3 s, Pod Backend NotReady, Ingress trả 503; bật lại → PostgreSQL Ready sau 20 s, `/health/ready` 200 sau thêm ~2 s, Pod Backend không khởi động lại |
| 2.6 | Coverage Backend ≥ 70% dòng cho module auth/problems — ✅ (2026-12-06) `npm run test:coverage -w backend` với PostgreSQL + Redis: `src/auth` 97,1%, `routes/auth.ts` 91,9%, `routes/problems.ts` 94,4%, toàn Backend 76,7% |

## Giai đoạn 3 — Sandbox & Grading Worker

**Phạm vi**: Isolate v2.7 trong image Worker, chạy **bên trong Pod gVisor** (ADR-04: Isolate chế độ không cgroup, box trên tmpfs); biên dịch/thực thi C, C++, Python trong sandbox; checker `exact/token/float`; consumer Redis (redis-py, `BLMOVE` + heartbeat, ACK sau khi gửi `completed`, DLQ `dead`); bộ test tấn công sandbox.

| # | Tiêu chí nghiệm thu | Minh chứng | Trạng thái |
|---|---|---|---|
| 3.1 | Bài `sample-sum` đúng → `accepted` với cả 3 ngôn ngữ | `tests/test_sandbox_integration.py` chạy trong Pod gVisor; job thật qua Redis trên cụm → `accepted`, 100 điểm (C, Python) | ✅ (2026-12-05) |
| 3.2 | Vòng lặp vô hạn → `time_limit_exceeded`; cấp phát quá giới hạn → `memory_limit_exceeded`; chia 0 → `runtime_error`; sai cú pháp → `compile_error` | `test_sandbox_integration.py` (TLE CPU và wall, MLE C/Python, RE, CE, OLE) | ✅ (2026-12-05) |
| 3.3 | Bộ test tấn công bị chặn: fork bomb, đọc `/etc/shadow`, mở socket mạng, ghi file lớn, `sleep` vượt wall-time — tất cả không ảnh hưởng host và trả verdict phù hợp | `tests/test_security.py`: 17 kiểu tấn công, đạt trong Pod gVisor (100/100 test Worker pass) | ✅ (2026-12-05) |
| 3.4 | Kill Worker khi đang chấm → job được giao lại và chấm xong | Reaper chạy trong Worker (`reaper.py`, `docs/worker-contract.md` mục 1.3); `tests/test_consumer_redis.py` với Redis thật + ACL. Trên cụm (2026-12-06): `kubectl delete pod --force` Worker đang chấm job 6 test → KEDA giữ 1 Worker nhờ trigger `inflight`, Worker mới thu hồi job ~30 s sau (hết heartbeat), chấm lại `accepted`; xong sau 53 s kể từ lúc xoá Pod | ✅ (2026-12-06) |
| 3.5 | Message sai schema đi vào list `dead` | `tests/test_consumer.py`; trên cụm: message rỗng do lỗi script đo được đưa vào `dead`, Worker không treo | ✅ (2026-12-05) |
| 3.6 | Báo cáo đo đạc thật: thời gian overhead sandbox mỗi lần chạy (đo, không ước lượng) | `research/spike-gvisor-isolate.md`: `init + run + cleanup` 7–11 ms (runc), 46–71 ms (gVisor) | ✅ (2026-12-05) |

## Giai đoạn 4 — Chấm bài end-to-end + giao diện sinh viên

**Phạm vi**: `POST /submissions` + outbox relay + result consumer, SSE/polling trạng thái, Monaco Editor, trang kết quả (verdict, điểm, thời gian, bộ nhớ từng test), lịch sử nộp bài, rate limit nộp bài.

| # | Tiêu chí nghiệm thu |
|---|---|
| 4.1 | Từ giao diện: viết mã → nộp → thấy `queued` → `running` → kết quả cuối — giao diện có; `frontend/src/App.test.tsx` (API giả) kiểm đăng nhập → bài → nộp → kết quả → lịch sử → đăng xuất; trên trình duyệt thật (E2E 2026-12-09, không Worker): đăng ký → tìm bài → nộp → thấy "Đang chờ" → lịch sử → đăng xuất đạt; ✅ có Worker (2026-12-09, `e2e/tests/worker-history.spec.ts`): thấy badge "Đang chờ" → "Đang chấm" → "Đúng", bảng "Kết quả từng test" 5/5 "Đúng". Điều kiện: Codespace 2 vCPU/8 GB, minikube 1 node dựng mới (`SOURCE_ENCRYPTION=off`, request CPU của `runner` tạm 300m — xem ghi chú rủi ro tài nguyên), Worker gVisor thật, truy cập qua Ingress HTTPS `cloudjudge.local` với CA của cụm (không tắt kiểm tra TLS), Playwright 1.65.2 + Chromium headless shell, nhánh `integration/lecturer-admin` @ 4425a8e + `e2e/tests/worker-history.spec.ts`; chạy một lần. Ảnh: `docs/evidence/e2e-20261209/4.1-*.png` |
| 4.2 | Lịch sử nộp bài hiển thị đúng, phân trang — có trang Lịch sử, test component với API giả; trên trình duyệt thật (E2E 2026-12-09) thấy đúng 1 bài nộp vừa gửi trong bảng Lịch sử; ✅ phân trang (2026-12-09, `e2e/tests/worker-history.spec.ts`): 21 bài nộp → trang 1 có 20 dòng, "Trang trước" bị khoá; "Trang sau" → trang 2 có 1 dòng, "Trang sau" bị khoá, `aria-current` đúng trang; quay lại trang 1 còn 20 dòng. Cùng điều kiện 4.1. Ảnh: `docs/evidence/e2e-20261209/4.2-*.png` |
| 4.3 | Dừng Redis khi nộp bài → submission vẫn `queued`, khởi động lại → được chấm (outbox) — test tích hợp: relay lỗi Redis thì sự kiện outbox còn nguyên và gửi lại được; ✅ trên cụm (2026-12-09, Codespace 2 vCPU/8 GB, minikube 1 node, chế độ `policies`, nhánh `integration/lecturer-admin` @ 15642bc): dừng Redis (`scale --replicas=0`), nộp 3 bài → cả 3 trả 202 `queued`, `/health/ready` vẫn 200, outbox còn 3 sự kiện chưa gửi; bật lại Redis (Ready sau 6 s) → cả 3 bài `accepted` 100 trong 37 s, outbox còn 0 |
| 4.4 | Nộp > N bài/phút → 429 — ✅ (2026-12-06) `backend/tests/integration/api.test.ts` với Redis dùng ACL `backend` của cụm; N = `SUBMISSION_RATE_LIMIT_PER_MIN` (mặc định 10) |
| 4.5 | E2E test tự động (Playwright) cho luồng nộp bài — ✅ **Lần chạy 1 (không Worker): 3/3 test không cần Worker đạt** (2026-12-09, lần chạy thứ 3; hai lần đầu hỏng vì selector trong chính mã test, đã sửa). Điều kiện đo: commit `6780659`, Windows 11, Docker Desktop (`postgres:17-alpine`, `redis:8-alpine` trong project riêng, CSDL trống vừa `db:setup` với 31 bài), Backend `tsx watch` + Vite dev (cổng 4100/5273), Playwright + Chrome for Testing 159.0.8154.6, **không có Worker**; chạy một lần, chưa chạy lặp để đo độ ổn định. Đã kiểm trên trình duyệt thật: (1) sinh viên đăng ký → tìm bài → nộp → "Đang chờ" → tải lại vẫn đăng nhập → lịch sử → đăng xuất; (2) giảng viên tạo lớp → thêm sinh viên (hoạt động / bị khoá / không tồn tại) → giao bài → xoá sinh viên, số đếm đầu trang đúng sau mỗi bước; (3) sinh viên không thấy khu giảng viên. Lần chạy đó bỏ qua test thứ 4 (chờ kết quả "Đúng", `E2E_WITH_WORKER=1`) vì không có Worker; test này đã chạy ở lần chạy có Worker trên cụm (xem bên dưới). CI chỉ giữ `tsc --noEmit` và `--list`, chưa chạy E2E. **✅ có Worker (2026-12-09): 6/6 test đạt trong 3 phút 18 s** (gồm test chờ "Đúng" và 2 test mới cho 4.1/4.2). Điều kiện: Codespace 2 vCPU/8 GB, minikube 1 node dựng mới (`SOURCE_ENCRYPTION=off`, request CPU của `runner` tạm 300m — xem ghi chú rủi ro tài nguyên), Worker gVisor thật, truy cập qua Ingress HTTPS `cloudjudge.local` với CA của cụm (không tắt kiểm tra TLS), Playwright 1.65.2 + Chromium headless shell, nhánh `integration/lecturer-admin` @ 4425a8e + `e2e/tests/worker-history.spec.ts`; chạy một lần. Lần chạy đầu trên cụm 2/6 hỏng: (a) image Backend/Frontend trên cụm cũ hơn commit 875dd9c; (b) locator "Đang chấm" của chính test mới khớp chữ ẩn cho trình đọc màn hình — đã sửa (`exact: true`) |

## Giai đoạn 5 — Giảng viên & quản trị

**Phạm vi**: quản lý lớp/sinh viên (import CSV), giao bài, theo dõi kết quả, thống kê điểm/tiến độ (biểu đồ); admin: queue, worker, hệ thống, rejudge, đưa lại job lỗi (list `dead`).

| # | Tiêu chí nghiệm thu |
|---|---|
| 5.1 | Giảng viên chỉ thấy sinh viên/bài nộp của lớp mình (test phân quyền) — ✅ (2026-12-07) `backend/tests/integration/lecturer-admin.test.ts`: lớp/sinh viên/bài nộp của giảng viên khác → 404, sinh viên → 403 |
| 5.2 | Thống kê khớp với truy vấn SQL kiểm chứng độc lập — ✅ (2026-12-07) `backend/tests/integration/lecturer-admin.test.ts` (so với truy vấn tính lại từ bảng `submissions`) |
| 5.3 | Trang admin hiển thị độ dài hàng đợi khớp `LLEN` trên Redis — API `GET /admin/queue` ✅ (2026-12-07, `backend/tests/integration/lecturer-admin.test.ts`, Redis dùng ACL của cụm); trang giao diện ✅ có (2026-12-09, `frontend/src/pages/AdminPage.tsx`; `frontend/src/pages/staff.test.tsx` với API giả: số hiển thị đúng như API trả); chưa đối chiếu `LLEN` thật qua trình duyệt |
| 5.4 | Rejudge tạo `attempt` mới và cập nhật kết quả — ✅ (2026-12-07) `backend/tests/integration/lecturer-admin.test.ts`: attempt 2, `job_id` mới đúng hợp đồng, kết quả attempt cũ bị bỏ qua, attempt mới được ghi. Trên cụm (2026-12-07): bài C++ nộp theo lớp → Worker gVisor chấm `accepted` → admin rejudge → Worker chấm lại `attempt=2` `accepted`; `GET /admin/queue` khớp `LLEN` đọc trực tiếp trên Redis; giảng viên khác xem thống kê lớp → 404 |

## Giai đoạn 6 — Kubernetes, auto-scaling, monitoring

**Phạm vi**: manifest/Helm cho toàn bộ hệ thống trên minikube, Secret, ConfigMap, Ingress, probes, resource requests/limits, NetworkPolicy, HPA cho Backend, KEDA cho Worker, kube-prometheus-stack, dashboard Grafana, metrics `/metrics` (prom-client) và metrics Worker.

Minh chứng chi tiết (điều kiện đo, số liệu): `infrastructure/kubernetes/README.md` mục 4.

| # | Tiêu chí nghiệm thu | Kết quả |
|---|---|---|
| 6.1 | `kubectl get pods` toàn bộ `Running/Ready`; truy cập hệ thống qua Ingress | ✅ (2026-12-05) — Pod Worker sẽ Running khi Worker có consumer (GĐ3) |
| 6.2 | Đẩy backlog vào hàng đợi (Redis `cloudjudge:grading:pending`) → KEDA tăng số Worker; hết tải → giảm | ✅ cơ chế scale 0→5→0 với Redis (2026-12-05). Đo lại với Worker chấm thật: 23 job CPU nặng, 1 Worker 31,2 s; KEDA 0→5: 43,6 s và 53,3 s (minikube **2 CPU**, chi tiết `research/spike-gvisor-isolate.md`) |
| 6.3 | Tải CPU Backend > ngưỡng → HPA tăng replicas | ✅ 1→3→4 replicas (2026-12-05) |
| 6.4 | Grafana hiển thị: request rate, latency p95, độ dài hàng đợi, số Worker, tỉ lệ verdict | ✅ (2026-12-05) — dashboard "CloudJudge — Tổng quan" 22 panel; request rate/latency đo tại Ingress; hàng đợi qua redis_exporter; Worker và verdict qua metrics Worker (`monitoring/README.md`). Metric theo route của Backend (prom-client): ✅ (2026-12-09) target `monitoring/backend` UP trên Prometheus, thêm hàng "HTTP Backend theo route" (request rate, p95, lỗi 5xx) — Grafana truy vấn ra 9/9/2 chuỗi trên cụm. Ảnh chụp: chủ repo chụp khi demo |
| 6.5 | Worker Pod không thể kết nối ra Internet (kiểm tra bằng NetworkPolicy) | ✅ (2026-12-05, đo lại sau khi chuyển sang Redis) |

## Giai đoạn 7 — Load test, CI/CD, báo cáo

**Phạm vi**: kịch bản k6 (duyệt bài, nộp bài), đo trước/sau auto-scaling, GitHub Actions build & push image (GHCR, sau khi được cho phép), quét bảo mật image (Trivy), hoàn thiện báo cáo và slide.

| # | Tiêu chí nghiệm thu |
|---|---|
| 7.1 | Kết quả k6 thật (JSON/HTML) lưu trong `load-tests/results/` và trích dẫn trong báo cáo — ✅ (2026-12-06) kết quả đo: 300 lượt nộp/10 phút → 301/301 chấm xong, 0 verdict sai, end-to-end p95 25,4 s; duyệt bài p95 < 15 ms (`load-tests/README.md` mục 2.1). Trích dẫn vào báo cáo khi viết báo cáo |
| 7.2 | So sánh thông lượng chấm bài với 1 Worker vs. auto-scaling (số liệu đo thật) — ✅ (2026-12-09) ma trận 30 lượt fixed / CPU-HPA / KEDA × tải đều / dồn cuối × 5 lượt, 9.000 bài, 0 verdict sai (`research/results/matrix-30-20261209`, verifier offline đạt). Tính lại độc lập và giới hạn kết luận: `docs/matrix-30-analysis.md` (chỉ mô tả; n = 5, 1 node, tối đa 2 Worker; đo trên commit `f951ff7`, trước Vault/refresh/backoff). Các lượt trước ở `load-tests/README.md` mục 2.2 là lịch sử |
| 7.3 | Pipeline CI xanh trên PR; image được build tự động — ✅ (2026-12-06) PR #1, run 47606358423: 4/4 job đạt (Frontend & Backend, Grading Worker, Database schema, Docker images: build 3 image, quét Trivy, render manifest). PR #3 (2026-12-09 17:54 GMT+7, run 48285932923, commit `924040b`): **8/8 job thành công** — Frontend & Backend (gồm `typecheck` và `--list` của `e2e/`), Grading Worker, Database schema, Docker images, windows-checkout, research-plan, rust-results-pilot, scaling-modes; 1 cảnh báo (Node.js 20 sắp bị bỏ trên runner), không có job đỏ. Đọc từ trang Checks của PR, chưa mở log từng job. Sau khi đẩy thêm 4 commit (`5de4245`, `6780659`, `0a40151`, `28496fd`), CI chạy lại lúc 18:22 (run 48290636599, commit `28496fd`): **8/8 job thành công**, cùng 1 cảnh báo Node.js 20 |
| 7.4 | Không có lỗ hổng mức CRITICAL chưa xử lý trong image — ✅ (2026-12-05) cho 3 image của nhóm: Trivy 0.76.2, CRITICAL 0 (sau khi sửa Dockerfile; ngoại lệ `linux-libc-dev` có lý do), HIGH có bản vá 0; `infrastructure/security/README.md`. Chưa quét image bên thứ ba. CI trên GitHub (2026-12-06, PR #1) cho cùng kết quả: CRITICAL 0 ở cả 3 image |
