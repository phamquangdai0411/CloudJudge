# monitoring/ — Prometheus & Grafana (tiêu chí 6.4)

> Bản08/12: [lab riêng và kiểm chứng](../docs/remediation-handover.md), dashboard23panel đã query dữ liệu thật.
> Các số đo05–06/12 dưới là lịch sử. Bootstrap/install đưa Grafana về0; bật lại khi cần.

Phụ trách: Hân. Cài trên minikube bằng kube-prometheus-stack **94.5.0** (bản rút gọn cho node 2 vCPU).

```
monitoring/
├── install.sh                         # cài chart + PodMonitor + dashboard
├── kube-prometheus-stack-values.yaml  # cấu hình rút gọn (tắt Alertmanager, rule/dashboard mặc định)
├── kustomization.yaml                 # PodMonitor + ConfigMap dashboard (kubectl apply -k monitoring/)
├── prometheus/podmonitors.yaml        # Worker, Redis (redis_exporter), Ingress NGINX
└── grafana/
    ├── generate_dashboard.py          # NGUỒN của dashboard — sửa ở đây
    └── cloudjudge-overview.json       # sinh ra từ file trên (test kiểm tra khớp nhau)
```

## Cài và mở

```bash
infrastructure/kubernetes/scripts/setup-minikube.sh   # bật metrics của Ingress NGINX
infrastructure/kubernetes/scripts/create-secrets.sh   # Secret grafana-admin, user Redis metrics
infrastructure/kubernetes/scripts/deploy.sh           # Worker có /metrics, Redis có redis_exporter
monitoring/install.sh
infrastructure/kubernetes/scripts/profile.sh dashboard  # bật Grafana (mặc định tắt, xem dưới) — ~3 phút

kubectl -n monitoring port-forward svc/kps-grafana 3000:80     # http://localhost:3000, user admin
kubectl -n monitoring get secret grafana-admin -o jsonpath='{.data.admin-password}' | base64 -d
```

Grafana **không** mở qua Ingress (không public). Dashboard: **CloudJudge — Tổng quan** (`uid=cloudjudge-overview`).

**Grafana mặc định tắt** (`grafana.replicas: 0`): trên Codespace 8 GB, Grafana không khởi động nổi khi OPA
Gatekeeper đang chạy (đo 2026-12-05 — `infrastructure/kubernetes/README.md`, mục "RAM của máy 8 GB").
Prometheus vẫn thu số liệu liên tục, nên bật Grafana lúc nào cũng xem được lịch sử (giữ 3 ngày).
`profile.sh dashboard` tắt Gatekeeper rồi mới bật Grafana; xem xong chạy `profile.sh policies`.
Chạy lại `install.sh` sẽ đưa Grafana về 0.

Sửa dashboard: sửa `grafana/generate_dashboard.py`, rồi
`python3 monitoring/grafana/generate_dashboard.py > monitoring/grafana/cloudjudge-overview.json && kubectl apply -k monitoring/`.

## Nguồn số liệu

| Nguồn | Cách thu | Chỉ số trên dashboard |
|---|---|---|
| Worker | `prometheus_client`, cổng 9102 (`grading-worker/src/cloudjudge_worker/metrics.py`) | Queue Wait p50/p95, thời gian chấm, thông lượng theo verdict, Worker đang chấm |
| Redis | `redis_exporter` v1.99.0 (sidecar trong Pod Redis), user ACL `metrics` | Độ dài `pending` / `processing:*` / `dead`, số Worker còn heartbeat |
| Ingress NGINX | `--enable-metrics=true`, cổng 10254 | Request rate theo service & mã trạng thái, latency p95 theo service |
| Kubernetes | kube-state-metrics, kubelet/cAdvisor, node-exporter | Số replicas Worker (KEDA) và Backend (HPA), CPU/RAM theo Pod, CPU node |

Không thu metrics của kube-apiserver (`kubeApiServer.enabled: false`): ~42 000 series, chiếm 43% số series của
Prometheus (đo 2026-12-05), dashboard không dùng, và mỗi lần scrape bắt apiserver (đã ~1 GB RSS) làm thêm việc.

Metric của Worker:

| Metric | Loại | Ý nghĩa |
|---|---|---|
| `cloudjudge_worker_jobs_total{verdict}` | counter | Job đã gửi `completed` (mọi verdict tạo sẵn ở 0 để `increase()` không bỏ sót khi Pod mới) |
| `cloudjudge_worker_queue_wait_seconds` | histogram | `created_at` của job (Backend tạo) → lúc Worker bắt đầu chấm. Đồng hồ lệch cho số âm thì bỏ qua |
| `cloudjudge_worker_end_to_end_seconds` | histogram | Job.created_at → publish completed thành công; có thể đếm trùng retry, chưa gồm DB ACK/API poll |
| `cloudjudge_worker_grading_duration_seconds` | histogram | Thời gian chấm một job (biên dịch + chạy mọi test) |
| `cloudjudge_worker_invalid_jobs_total` | counter | Message sai hợp đồng → `dead` |
| `cloudjudge_worker_requeued_jobs_total` | counter | Job trả lại `pending` vì lỗi bất ngờ (NACK) |
| `cloudjudge_worker_busy` | gauge | 1 khi đang chấm |

Metric theo route của Backend (`/metrics`, prom-client): PodMonitor `backend` (`prometheus/podmonitors.yaml`), hàng "HTTP Backend theo route" trong dashboard — target UP trên cụm 2026-12-09.
Request rate/latency hiện đo tại Ingress, đủ cho tiêu chí 6.4.

Lưu ý khi đọc: KEDA xoá Pod Worker khi rảnh nên counter reset theo vòng đời Pod — dashboard dùng
`rate()`/`increase()`. Phân vị (p50/p95) là **giá trị nội suy** theo bucket histogram, không phải số đo từng job.

**Đếm thiếu với Pod Worker sống ngắn** (đo 2026-12-05, 7 job: 5 `accepted` + 2 `wrong_answer`, KEDA 0→2):
Worker mới chấm xong 1–2 job **trước lần scrape đầu tiên** của Prometheus (giá trị nhỏ nhất của counter mỗi Pod
là 1 và 2, không phải 0), nên `increase(...[30m])` chỉ ra ~2,4 `accepted` và ~2,2 `wrong_answer`. Cộng giá trị
lớn nhất của từng Pod thì ra đúng 5 + 2. Với tải dài (mỗi Pod chấm nhiều job) phần hụt nhỏ dần nhưng vẫn có.
Số liệu chính xác theo verdict lấy từ CSDL (Backend) — dashboard dùng để xem xu hướng.

**Đã sửa (2026-12-06)**: Worker chờ Prometheus đọc `/metrics` lần đầu rồi mới nhận job
(`WORKER_METRICS_FIRST_SCRAPE_WAIT_S=15` trong ConfigMap; hết 15 s vẫn nhận job và ghi cảnh báo). Đo lại cùng kịch bản
(7 job Python: 5 `accepted` + 2 `wrong_answer`, KEDA 0→2, 1 Pod chấm cả 7): mẫu đầu tiên của counter là **0**, mẫu
cuối 5 và 2 → hiệu đúng bằng số job. `sum by (verdict) (increase(...[69s]))` ra 5,64 và 2,26 — phần dư do
`increase()` ngoại suy tới hai đầu cửa sổ, không còn đếm thiếu (trước khi sửa: ~2,4 và ~2,2). Cái giá: job đầu tiên
sau khi scale từ 0 chậm thêm thời gian chờ scrape, đo được **2,0 / 2,0 / 7,0 s** ở 3 Pod (PodMonitor `interval: 10s`).

## Bảo mật

- Mật khẩu Grafana admin và user Redis `metrics` chỉ nằm trong Secret (sinh bởi `create-secrets.sh`).
- User Redis `metrics`: chỉ `INFO`, `LLEN`, `SCAN`, `TYPE`, `PING`, `SELECT` và `GET` riêng khóa `heartbeat:*`.
  Đã kiểm tra: `LRANGE` (đọc nội dung job = mã nguồn bài nộp), `LPUSH`, `CONFIG SET`, `FLUSHALL` → `NOPERM`.
- NetworkPolicy: chỉ Pod Prometheus (namespace `monitoring`) vào được cổng 9102 của Worker và 9121 của
  redis_exporter; cổng Redis 6379 không mở thêm.
- Grafana tắt tự tải plugin từ Internet (`plugins.preinstall_disabled`), tắt đăng ký tài khoản.

## Kiểm chứng (2026-12-05, minikube 1 node 2 vCPU / 5 GB)

- Đẩy 25 job (15 C nặng, 5 Python đúng, 5 Python sai): Prometheus thấy `pending` 0→25→0, `processing` tối đa 5,
  5 heartbeat, KEDA 0→5→0, đếm đúng 20 `accepted` + 5 `wrong_answer`.
- Grafana nạp dashboard 22 panel; truy vấn qua datasource của Grafana trả số liệu; đăng nhập sai → 401.
- Ingress: request rate theo `frontend`/`backend`, mã 200/404, latency p95 có số liệu (tải thử nhỏ, không phải load test).
- **Chưa có**: ảnh chụp dashboard khi demo — chủ repo cần chụp (port-forward rồi mở trình duyệt).

## Tài nguyên đo được (`kubectl top`, lúc rảnh sau khi chấm xong)

| Thành phần | CPU | RAM |
|---|---|---|
| Prometheus + config-reloader | 19m | 314Mi |
| Grafana + 2 sidecar | 16m | 418Mi |
| operator, kube-state-metrics, node-exporter | 10m | 76Mi |
| redis_exporter | 1m | 12Mi |
| **Tổng** | **~46m** | **~820Mi** |

requests CPU đặt nhỏ (tổng ~70m) để KEDA vẫn xếp được 5 Worker: requests node lúc rảnh 1586m / 2000m.

## Sự cố đã gặp khi cài (để không lặp lại)

| Hiện tượng | Nguyên nhân | Xử lý |
|---|---|---|
| Prometheus/Grafana `no space left on device` | Ổ 32 GB của Codespace đầy 100% (build cache, image thử nghiệm) | Xoá build cache + image test (`docker builder prune`); còn ~3,7 GB trống |
| Sidecar Grafana `OOMKilled` | limit 96Mi, dùng thực ~95Mi | limit 192Mi |
| Grafana thoát khi khởi động | Grafana 13 tự tải plugin từ grafana.com, timeout | `plugins.preinstall_disabled: true` |
| Liveness giết Grafana giữa chừng | Nạp plugin mất vài phút khi node bận | `initialDelaySeconds: 240`; khởi động đo được ~195 s |
| Máy chậm hẳn (load ~57, áp lực RAM ~87%) | Grafana crash liên tục + RAM máy 8 GB dùng chung với VS Code | Tắt Grafana tới khi sửa xong; bật lại có theo dõi RAM (còn ~3,1 GB khả dụng) |
| `redis_up 0`, `NOPERM ... 'info'` | ACL `+info ... -@dangerous`: INFO thuộc @dangerous nên bị thu hồi | Đặt `-@dangerous` trước `+info` |
| Target Ingress bị loại | Cổng 10254 không khai báo trong Pod | `setup-minikube.sh` thêm cổng `metrics` |
| Grafana chạm `memory.max` 247 lần lúc khởi động | Grafana 13 lúc khởi động lên tới 571Mi, limit 512Mi | limit 1Gi (request giữ 192Mi) |
| Sau khi cài Gatekeeper: Grafana không Ready sau 14 phút, IO ~99%, Codespace tự khởi động lại | Thiếu RAM toàn máy (kube-apiserver ~1 GB, không swap), không riêng Grafana | Grafana mặc định tắt; `profile.sh` chuyển qua lại; bỏ scrape kube-apiserver |
