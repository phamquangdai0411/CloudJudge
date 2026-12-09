# Kịch bản demo CloudJudge (Codespace / minikube 1 node)

> **Trạng thái (2026-12-09):** phần lệnh/API của mục 1, 2, 3.2–3.7 đã diễn tập trên cụm Codespace (2 vCPU/8 GB, minikube 1 node,
> nhánh `integration/lecturer-admin` @ 15642bc, `SOURCE_ENCRYPTION=vault`) — kết quả và thời gian đo ở mục 6. **Chưa diễn tập trên giao diện**
> (các bước bấm trong trình duyệt ở mục 3.2–3.4): làm một lần trước buổi bảo vệ, ghi chỗ lệch vào mục 6.
> Số liệu nói trong buổi demo phải lấy từ kết quả đã lưu (`research/results/matrix-30-20261209`, `docs/matrix-30-analysis.md`), không nói số nhớ miệng.

Thời lượng dự kiến: 12–15 phút. Người trình bày: Đại (Worker/sandbox), Hân (hạ tầng), Công (web/API/thí nghiệm).

## 1. Chuẩn bị (trước buổi demo ≥ 30 phút)

```bash
cp .env.example .env     # điền POSTGRES_PASSWORD (openssl rand -hex 24) và ADMIN_EMAIL, ADMIN_PASSWORD (>= 12 ký tự)
infrastructure/kubernetes/scripts/setup-minikube.sh    # ~5–8 phút lần đầu
infrastructure/kubernetes/scripts/deploy.sh            # build 3 image, tạo Secret (gồm ADMIN_*), apply
kubectl get pods -A                                    # mọi Pod Running/Ready
```

- Máy 8 GB: Gatekeeper và Grafana **không chạy cùng lúc** (`infrastructure/kubernetes/README.md`, mục 3). Chọn trước:
  `profile.sh policies` (cho phần chính sách Pod) hoặc `profile.sh dashboard` (cho phần Grafana); chuyển mất khoảng 40 giây đến 3 phút.
- Truy cập từ trình duyệt: `kubectl -n ingress-nginx port-forward svc/ingress-nginx-controller 8443:443`, thêm `127.0.0.1 cloudjudge.local` vào file hosts,
  tin cậy `cloudjudge-ca.crt` (cách lấy ở README hạ tầng, mục 2), mở `https://cloudjudge.local:8443`.
- Mã hóa mã nguồn bằng Vault Transit **tắt theo mặc định** (`SOURCE_ENCRYPTION=off` trong `base/kustomization.yaml`). Muốn trình diễn: chạy
  `setup-vault.sh` **trước** `deploy.sh`, đổi thành `SOURCE_ENCRYPTION=vault`, deploy, rồi kiểm tra như `docs/roadmap.md` (dòng Vault Transit,
  đã chạy thật 2026-12-09). Nếu Vault chưa unseal mà bật `vault` thì mọi lần nộp bài trả 503. Chưa bật thì nói rõ là chưa bật.
- **Worker không xếp lịch được trên Codespace đầy đủ thành phần** (đo 2026-12-09): Pod Worker xin 550m CPU, node chỉ còn ~370m →
  `Pending`, bài đứng `queued`. Trước demo kiểm tra `kubectl get pods -n cloudjudge-judge`; nếu `Pending` vì `Insufficient cpu`, tạm hạ request của `runner`
  (`kubectl -n cloudjudge-judge patch deploy grading-worker --type=json -p '[{"op":"replace","path":"/spec/template/spec/containers/1/resources/requests/cpu","value":"300m"}]'`)
  — nói rõ đây là chỉnh tạm cho máy demo.
- Dự phòng nếu cụm lỗi: chạy `npm run infra:up`, `npm run dev:backend`, `npm run dev:frontend` (giao diện + API, **không có sandbox**: bài nộp sẽ không được chấm vì Worker cần Isolate/gVisor).

## 2. Kiểm tra nhanh trước khi lên sân khấu

| Kiểm tra | Lệnh / thao tác | Mong đợi |
|---|---|---|
| API sống | `curl --cacert cloudjudge-ca.crt --resolve cloudjudge.local:443:$(minikube ip) https://cloudjudge.local/api/v1/health` | 200 |
| Đăng nhập admin | giao diện, tài khoản `ADMIN_EMAIL` | thấy mục "Quản trị" |
| Hàng đợi rỗng | Quản trị → Hàng đợi | pending 0, dead 0 |
| Chấm được 1 bài | sinh viên thử nộp `sample-sum` bằng Python | "Đúng" sau vài giây (lần đầu Worker 0→1 có thể chậm) |

## 3. Diễn biến buổi demo

1. **Bài toán và kiến trúc (1 phút).** Sơ đồ ở `docs/architecture.md`: Backend → outbox → Redis → Worker (Isolate trong gVisor) → kết quả.
2. **Sinh viên (3 phút).** Đăng ký ngay trên trang đăng nhập ("Đăng ký sinh viên"), mở một bài, nộp ba mã: đúng, sai đáp án, vòng lặp vô hạn.
   Chỉ ra kết quả theo từng test, thời gian/bộ nhớ, lỗi biên dịch hiển thị dạng văn bản, và lịch sử nộp bài.
3. **Giảng viên (3 phút).** Đăng ký thêm một tài khoản; đăng nhập admin → Quản trị → Người dùng → đổi vai trò sang "Giảng viên". Đăng nhập lại bằng tài khoản đó:
   Lớp học → tạo lớp → dán email sinh viên vào ô "Danh sách sinh viên" → Bài được giao: chọn đề, đặt hạn → sinh viên nộp → tab Bài nộp và Thống kê.
4. **Quản trị (2 phút).** Quản trị → Hệ thống (số bài nộp, chờ p95 trong 1 giờ và 24 giờ), Hàng đợi, Worker, "Chấm lại & job lỗi" (chấm lại một bài).
5. **Co giãn tự động (2–3 phút).** Mở hai cửa sổ: `kubectl get pods -n cloudjudge-judge -w` và `kubectl get scaledobject -A`. Tạo tải ngắn:
   `SUBMISSIONS=20 DURATION=30s load-tests/run.sh submit demo` (cần k6, `load-tests/README.md` mục 1). Quan sát số Worker tăng rồi giảm khi hết tải.
   Trên Codespace 2 vCPU chỉ **1 Worker Running**, các replica KEDA tạo thêm nằm `Pending` (hết CPU) — nói rõ khi trình bày, hoặc chỉ ra
   `kubectl get scaledobject` / sự kiện `FailedScheduling` như minh chứng KEDA đã ra quyết định. Đây là minh họa cơ chế. Muốn nói về hiệu quả so sánh, dùng ma trận 30 lượt và đọc cả hạn chế (`docs/matrix-30-analysis.md`, mục 6).
6. **Chịu lỗi (1 phút).** `kubectl delete pod -n cloudjudge-judge <worker> --force` khi một bài đang chấm: job được thu hồi và chấm lại (`docs/queue-recovery.md`).
   Nêu rõ giao hàng "ít nhất một lần": có thể chấm trùng, Backend ghi kết quả idempotent.
7. **An toàn (1 phút).** `infrastructure/kubernetes/scripts/test-policies.sh` (cần chế độ `policies`): mong đợi "8 đạt, 0 sai". Worker Pod không ra Internet (NetworkPolicy).
8. **Giới hạn (1 phút).** Nói thẳng: một node, tối đa 2 Worker trong ma trận đo, chưa đo phiên bản có Vault, mẫu khảo sát nhỏ nếu có.

## 4. Nếu có sự cố

| Triệu chứng | Việc làm |
|---|---|
| Bài nộp ở `queued` mãi | Quản trị → Hàng đợi: pending tăng mà Worker = 0 → đợi KEDA (polling ~15 s) hoặc `kubectl get pods -n cloudjudge-judge`; kiểm tra Worker Running |
| Bài ra `system_error` | Xem Quản trị → Chấm lại & job lỗi; Worker thử lại 3 lần có backoff (5 s rồi 10 s) trước khi vào `dead` — chấm lại được từ đó |
| Trình duyệt báo chứng chỉ | Chấp nhận cảnh báo (CA nội bộ) hoặc nhập `cloudjudge-ca.crt` |
| Máy treo vì RAM | `profile.sh status`; không bật Gatekeeper và Grafana cùng lúc |
| Đăng ký bị từ chối | `ALLOW_REGISTRATION` đang tắt: bật trong ConfigMap Backend hoặc tạo tài khoản bằng admin |

## 5. Sau buổi demo

Xóa tài khoản/lớp demo nếu dùng cụm thật; `kubectl delete -k infrastructure/kubernetes/overlays/minikube` hoặc `minikube delete` khi kết thúc
(PVC giữ lại, xóa riêng nếu cần). Không để cụm demo mở ra Internet (CLAUDE.md, quy tắc 6).

## 6. Kết quả diễn tập (2026-12-09, phần lệnh/API)

Điều kiện: Codespace 2 vCPU/8 GB, minikube 1 node, chế độ `policies`, `SOURCE_ENCRYPTION=vault`, request CPU của `runner` tạm 300m. Gọi API qua Ingress HTTPS
bằng `curl` thay cho thao tác giao diện.

| Bước | Kết quả | Thời gian đo |
|---|---|---|
| 1. `setup-minikube.sh` (cụm đã có, khởi động lại) | đạt sau khi sửa lỗi SIGPIPE ở dòng `runsc --version \| head -1` (lần đầu thoát 141) | 3 phút 20 s + chạy lại |
| 1. `setup-vault.sh` + `test-vault.sh` | 13/13 | ~1 phút |
| 1. `deploy.sh` (build 3 image) | đạt; cần bọc ngoặc kép giá trị có dấu cách trong `.env` (ví dụ `ADMIN_FULL_NAME="Quản trị viên"`) vì script `source .env` | 8 phút (build) + 2 phút 40 s |
| 2. Health, hàng đợi rỗng | 200; pending 0, dead 0 | — |
| 2. `sample-sum` Python, Worker từ 0 | `accepted` 100 | 25 s (gồm KEDA 0→1) |
| 3.2 Sai đáp án / vòng lặp vô hạn / lỗi biên dịch | `wrong_answer` / `time_limit_exceeded` / `compile_error` (hiện lỗi `g++`) | 3 s / 10 s / 3 s |
| 3.3 Giảng viên: đổi vai trò, tạo lớp, thêm SV, giao bài, SV nộp trong lớp, bài nộp + thống kê | đạt; admin tự đổi vai trò mình → 409 | 6 s (API) |
| 3.4 Quản trị: Hệ thống, Worker, `dead`, chấm lại | đạt; chấm lại tạo attempt 2 | < 1 s (API) |
| 3.5 k6 `SUBMISSIONS=20 DURATION=30s` | 21/21 chấm xong, 0 verdict sai, 16 bài/phút; KEDA đòi 3 replica, **chỉ 1 Running** | 3 phút 54 s cả lệnh |
| 3.6 Xoá Worker đang chấm (`--force`) | job được Worker mới thu hồi (log reaper) và chấm xong, attempt 1 | 47 s |
| 3.7 `test-policies.sh` | 8 đạt, 0 sai | 4 s |

Chưa diễn tập: thao tác trên giao diện (3.2–3.4), Grafana trực tiếp trong buổi demo (cần chuyển `profile.sh dashboard`, ~3,5 phút).
