# monitoring/ — Prometheus & Grafana (tiêu chí 6.4)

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

kubectl -n monitoring port-forward svc/kps-grafana 3000:80     # http://localhost:3000, user admin
kubectl -n monitoring get secret grafana-admin -o jsonpath='{.data.admin-password}' | base64 -d
```

Grafana **không** mở qua Ingress (không public). Dashboard: **CloudJudge — Tổng quan** (`uid=cloudjudge-overview`).

Sửa dashboard: sửa `grafana/generate_dashboard.py`, rồi
`python3 monitoring/grafana/generate_dashboard.py > monitoring/grafana/cloudjudge-overview.json && kubectl apply -k monitoring/`.

## Nguồn số liệu

| Nguồn | Cách thu | Chỉ số trên dashboard |
|---|---|---|
| Worker | `prometheus_client`, cổng 9102 (`grading-worker/src/cloudjudge_worker/metrics.py`) | Queue Wait p50/p95, thời gian chấm, thông lượng theo verdict, Worker đang chấm |
| Redis | `redis_exporter` v1.99.0 (sidecar trong Pod Redis), user ACL `metrics` | Độ dài `pending` / `processing:*` / `dead`, số Worker còn heartbeat |
| Ingress NGINX | `--enable-metrics=true`, cổng 10254 | Request rate theo service & mã trạng thái, latency p95 theo service |
| Kubernetes | kube-state-metrics, kubelet/cAdvisor, node-exporter | Số replicas Worker (KEDA) và Backend (HPA), CPU/RAM theo Pod, CPU node |

Metric của Worker:

| Metric | Loại | Ý nghĩa |
|---|---|---|
| `cloudjudge_worker_jobs_total{verdict}` | counter | Job đã gửi `completed` (mọi verdict tạo sẵn ở 0 để `increase()` không bỏ sót khi Pod mới) |
| `cloudjudge_worker_queue_wait_seconds` | histogram | `created_at` của job (Backend tạo) → lúc Worker bắt đầu chấm. Đồng hồ lệch cho số âm thì bỏ qua |
| `cloudjudge_worker_grading_duration_seconds` | histogram | Thời gian chấm một job (biên dịch + chạy mọi test) |
| `cloudjudge_worker_invalid_jobs_total` | counter | Message sai hợp đồng → `dead` |
| `cloudjudge_worker_requeued_jobs_total` | counter | Job trả lại `pending` vì lỗi bất ngờ (NACK) |
| `cloudjudge_worker_busy` | gauge | 1 khi đang chấm |

Chưa có: metric theo route của Backend (`/metrics` bằng prom-client) — thuộc phần Backend (Công).
Request rate/latency hiện đo tại Ingress, đủ cho tiêu chí 6.4.

Lưu ý khi đọc: KEDA xoá Pod Worker khi rảnh nên counter reset theo vòng đời Pod — dashboard dùng
`rate()`/`increase()`. Phân vị (p50/p95) là **giá trị nội suy** theo bucket histogram, không phải số đo từng job.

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
