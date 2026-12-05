# Triển khai CloudJudge trên Kubernetes (minikube)

Hướng dẫn dựng toàn bộ hệ thống trên một cụm minikube cục bộ (GitHub Codespaces 2 vCPU / 7.8 GiB).
Không dùng dịch vụ trả phí, không công bố ra Internet.

## 1. Cấu trúc

```
infrastructure/kubernetes/
├── base/                       # Manifest gốc (Kustomize)
│   ├── namespaces.yaml         # cloudjudge (ứng dụng + dữ liệu), cloudjudge-judge (Worker)
│   ├── postgres/               # StatefulSet + PVC 1Gi + headless Service
│   ├── redis/                  # StatefulSet + PVC, redis.conf (AOF), start-redis.sh (sinh ACL)
│   ├── backend/                # Deployment + Service + HPA (CPU 70%, 1–4 replicas)
│   ├── frontend/               # Deployment nginx-unprivileged + Service
│   ├── worker/                 # Deployment + KEDA ScaledObject (0–5 replicas)
│   ├── network/                # NetworkPolicy
│   └── ingress.yaml            # Host cloudjudge.local (TLS): /api → backend, / → frontend
├── cluster/                    # Tài nguyên cấp cụm: RuntimeClass gvisor, CA nội bộ (cert-manager)
├── policies/                   # OPA Gatekeeper: templates.yaml (Rego), constraints.yaml, tests/ (8 Pod mẫu)
├── cert-manager-values.yaml    # cert-manager (TLS ở Ingress), requests nhỏ
├── gatekeeper-values.yaml      # Gatekeeper 1 replica, tắt mutation, audit chỉ quét Pod
├── overlays/minikube/          # Dùng image build cục bộ, tag :dev
├── keda-values.yaml            # Giảm CPU requests của KEDA cho node 2 vCPU
├── scripts/
│   ├── setup-minikube.sh       # Dựng cụm: Calico, ingress (+metrics), metrics-server, gVisor, KEDA, cert-manager, Gatekeeper
│   ├── create-secrets.sh       # Tạo Secret từ .env (không commit)
│   ├── deploy.sh               # Build image → nạp vào minikube → Secret → apply
│   ├── test-policies.sh        # Kiểm thử luật Gatekeeper (kubectl apply --dry-run=server)
│   └── profile.sh              # Máy 8 GB: chuyển giữa Gatekeeper (mặc định) và Grafana
└── tests/backend-cpu-load.js   # k6: tạo tải CPU để kiểm tra HPA
```

## 2. Cài đặt

Yêu cầu: Docker, minikube ≥ 1.39, kubectl, Helm 4, file `.env` có `POSTGRES_PASSWORD` (sinh bằng
`openssl rand -hex 24`). `REDIS_BACKEND_PASSWORD`, `REDIS_WORKER_PASSWORD`, `REDIS_KEDA_PASSWORD` có thể
để trống: script dùng lại mật khẩu đang có trong cụm hoặc tự sinh.

```bash
infrastructure/kubernetes/scripts/setup-minikube.sh   # ~5–8 phút lần đầu
infrastructure/kubernetes/scripts/deploy.sh           # build 3 image + apply (--skip-build để bỏ qua build)

kubectl get pods -n cloudjudge

# HTTPS (TLS ở Ingress, chứng chỉ do CA nội bộ của cụm cấp — cert-manager, cluster/tls-issuers.yaml)
kubectl -n cert-manager get secret cloudjudge-ca -o jsonpath='{.data.ca\.crt}' | base64 -d > cloudjudge-ca.crt
curl --cacert cloudjudge-ca.crt --resolve cloudjudge.local:443:$(minikube ip) https://cloudjudge.local/api/v1/health
curl -I --resolve cloudjudge.local:80:$(minikube ip) http://cloudjudge.local/   # 308 -> https://
```

`cloudjudge-ca.crt` chỉ là chứng chỉ **công khai** của CA (khóa bí mật nằm trong Secret, không xuất ra);
không commit file này. Mở trên trình duyệt trong Codespaces:
`kubectl -n ingress-nginx port-forward svc/ingress-nginx-controller 8443:443`, thêm `127.0.0.1 cloudjudge.local`
vào file hosts của máy xem, nhập `cloudjudge-ca.crt` vào kho chứng chỉ tin cậy của trình duyệt (hoặc chấp nhận
cảnh báo khi demo), rồi truy cập `https://cloudjudge.local:8443`.

Luật Pod (OPA Gatekeeper) và chế độ chạy trên máy 8 GB:

```bash
infrastructure/kubernetes/scripts/test-policies.sh      # 8 trường hợp, mong đợi "8 đạt, 0 sai"
infrastructure/kubernetes/scripts/profile.sh status     # chế độ hiện tại
infrastructure/kubernetes/scripts/profile.sh dashboard  # bật Grafana (tắt Gatekeeper) — ~3 phút
infrastructure/kubernetes/scripts/profile.sh policies   # về mặc định: Gatekeeper bật, Grafana tắt — ~40 s
```

Xem hàng đợi (chỉ cục bộ, bằng user `backend`):

```bash
kubectl -n cloudjudge exec redis-0 -- sh -c \
  'redis-cli --no-auth-warning --user backend --pass "$REDIS_BACKEND_PASSWORD" LLEN cloudjudge:grading:pending'
```

Gỡ: `kubectl delete -k infrastructure/kubernetes/overlays/minikube` (PVC của StatefulSet giữ lại;
xoá bằng `kubectl -n cloudjudge delete pvc --all`), hoặc `minikube delete` để xoá cả cụm.

## 3. Quyết định thiết kế

| Hạng mục | Lựa chọn | Lý do |
|---|---|---|
| CNI | **Calico** (`--cni=calico`) | CNI mặc định của minikube không thực thi NetworkPolicy; thiếu nó tiêu chí 6.5 chỉ là khai báo suông |
| Đóng gói | Kustomize (có sẵn trong kubectl) | Không cần thêm công cụ; overlay tách cấu hình theo môi trường |
| Secret | Sinh từ `.env` bằng script, không nằm trong repo | Quy tắc 2 trong `CLAUDE.md` |
| Hàng đợi | **Redis 8** (list + `BLMOVE`), 1 Pod, AOF `everysec` + PVC, `noeviction` | Theo thuyết minh đề cương; nhẹ (đo lúc rảnh: 2m CPU, 3 MiB RAM). Đã thử RabbitMQ trước đó, xem ADR-02 trong `docs/architecture.md` |
| Redis ACL | User `default` tắt; `backend` (khóa `cloudjudge:*`, không lệnh nguy hiểm), `worker` (chỉ lệnh list/hash trên các khóa hàng đợi, `SET` riêng khóa `heartbeat:*`), `keda` (chỉ `LLEN`/`TYPE`/`EVAL` trên `pending`) | Mỗi thành phần chỉ có đúng quyền cần dùng. Mật khẩu chỉ ở Secret, file ACL lưu băm SHA-256 trong `emptyDir` bộ nhớ |
| KEDA cần `EVAL` | Redis scaler của KEDA đếm độ dài bằng script Lua (`TYPE` rồi `LLEN`) | Lệnh bên trong script vẫn bị ACL kiểm tra (chỉ khóa `pending`), nên cấp `EVAL` không mở thêm quyền dữ liệu |
| Worker | Namespace riêng, `nodeSelector cloudjudge.io/judge=true`, `runtimeClassName: gvisor`, không mount ServiceAccount token, rootfs chỉ đọc. Container privileged + root **bên trong gVisor** (Isolate cần), nên namespace `cloudjudge-judge` đặt PSA `privileged` | Giảm bề mặt tấn công khi chạy mã không tin cậy; "privileged" trong gVisor không mount được đĩa hay ghi `/proc/sys` của node (`research/spike-gvisor-isolate.md`) |
| Ingress | Chỉ định tuyến `/api` và `/` | `/health/*`, `/metrics` của Backend không ra ngoài (truy cập `/health/ready` qua Ingress nhận trang SPA của Frontend) |
| Luật Pod | **OPA Gatekeeper 3.23.1**, 3 luật cho namespace `cloudjudge` + `cloudjudge-judge` (`policies/`): mọi container phải có `limits.memory`; cấm root trừ Pod chạy `runtimeClassName: gvisor`; Pod trong `cloudjudge-judge` bắt buộc `gvisor` | Pod Security Admission chỉ có 3 mức cố định: `cloudjudge-judge` buộc phải để `privileged` (Isolate cần) nên PSA không chặn được Pod privileged chạy thẳng trên kernel node. Gatekeeper bù đúng chỗ đó và áp được luật "root chỉ khi ở trong gVisor" (ADR-04) |
| Gatekeeper `failurePolicy` | `Ignore` (mặc định chart) | Cụm 1 node: nếu Gatekeeper lỗi mà dùng `Fail` thì mọi thao tác tạo Pod bị chặn, kể cả Pod để sửa lỗi. **Đánh đổi**: khi Gatekeeper ngừng (hoặc ở chế độ `dashboard`), luật tạm không được kiểm tra. Cụm thật: ≥ 2 replica + `Fail` |
| Gatekeeper audit | `auditMatchKindOnly: true`, 120 s/lần | Mặc định audit liệt kê mọi loại tài nguyên trong cụm; lần cài đầu làm node nghẽn RAM. Chỉ quét Pod là đủ cho 3 luật |

### Dung lượng trên node 2 vCPU

Scheduler xếp Pod theo **CPU requests**, không theo mức dùng thực. Đo ngày 2026-12-05:

- Khi các thành phần hệ thống + KEDA mặc định (3 × 100m) chạy, requests đã chiếm **1870m / 2000m (93%)** trong khi mức dùng thực chỉ **305m** (`kubectl top node`). Hệ quả: KEDA tăng Worker lên 5 nhưng **4/5 Pod bị `Pending`**.
- Mức dùng thực của các Pod KEDA đo được là 1–3m CPU → giảm requests xuống 10–20m (`keda-values.yaml`), Worker xuống 50m. Sau điều chỉnh: requests lúc rảnh **1620m (81%)**, cả 5 Worker đều được xếp lịch.
- Giới hạn: khi Backend ở 4 replicas **và** Worker ở 5 replicas cùng lúc, tổng requests vượt 2000m → một vài Pod sẽ `Pending`. Trên cụm thật cần thêm node (Cluster Autoscaler); trên minikube đây là giới hạn đã biết và sẽ được nêu trong báo cáo.
- Sau khi thêm cert-manager (requests 15m) và Gatekeeper (30m): requests lúc rảnh vẫn **1622m (81%)**, chế độ
  `policies`, Grafana tắt, Worker 0 (đo 2026-12-05 16:58).

### RAM của máy 8 GB: Gatekeeper và Grafana không chạy cùng lúc

RAM, không phải CPU, là giới hạn chặt nhất. Máy Codespace có 7,8 GiB dùng chung với VS Code. Đo ngày 2026-12-05:

| Tình huống | Kết quả |
|---|---|
| Gatekeeper chạy, bật Grafana | Grafana **không Ready sau 14 phút** (liveness giết 1 lần); áp lực IO ~99%, RAM 75–92%; kube-state-metrics restart nhiều lần |
| Tắt Gatekeeper, bật Grafana (đối chứng, cùng điều kiện) | Grafana Ready sau **~174 s** |
| Bật lại Gatekeeper khi Grafana đang chạy | Codespace **tự khởi động lại** trong lúc đó (nhiều khả năng do cạn RAM — không có log xác nhận) |
| `profile.sh dashboard` sau khi khởi động lại (Gatekeeper tắt trước, rồi mới bật Grafana) | Xong sau **3 phút 15 s**, áp lực RAM cao nhất ~15%, không nghẽn |
| `profile.sh policies` | Xong sau **36 s**; `test-policies.sh` 8/8 ngay sau đó |

Nguyên nhân: kube-apiserver đã ~0,9–1 GB RSS (65 CRD, trong đó ~20 của Gatekeeper), Grafana 13 lúc khởi động lên
tới 571Mi, máy không có swap → kernel đẩy trang file (binary) của các tiến trình ra rồi đọc lại liên tục.

Vì vậy: **mặc định chạy Gatekeeper, tắt Grafana** (`grafana.replicas: 0` trong
`monitoring/kube-prometheus-stack-values.yaml`; Prometheus vẫn thu số liệu liên tục). Khi demo dashboard (6.4) thì
chạy `profile.sh dashboard`; script tắt hẳn Gatekeeper rồi mới bật Grafana. `setup-minikube.sh` cũng tắt Grafana
trước khi cài hoặc bật lại Gatekeeper. Chưa thử chạy cả hai trên máy ≥ 16 GB.

## 4. Kết quả kiểm chứng (2026-12-05)

Điều kiện: minikube v1.39.0, Kubernetes v1.37.0, containerd 2.3.4, 1 node (`--cpus=2 --memory=5g`),
Calico, KEDA 2.21.1, trên GitHub Codespaces 2 vCPU. Bộ tạo tải chạy trên **cùng máy** nên kết quả chỉ mang tính tương đối.

| # | Tiêu chí | Cách kiểm tra | Kết quả đo |
|---|---|---|---|
| 6.1 | Pod `Running/Ready`, truy cập qua Ingress | `kubectl get pods -A`; `curl -H 'Host: cloudjudge.local' http://<minikube-ip>/api/v1/health` và `/` | ✅ Mọi Pod trong `cloudjudge` Running 1/1; API trả JSON 200, Frontend trả 200. Worker: xem ghi chú bên dưới |
| 6.2 | KEDA tăng/giảm Worker theo hàng đợi Redis | Pod mang nhãn Worker `LPUSH` 23 job vào `cloudjudge:grading:pending`, theo dõi `spec.replicas`; sau đó `DEL` list | ✅ 0→1 sau ~5 s, 1→5 sau ~17 s (HPA của KEDA: `23/5 (avg)`); xoá list → 5→4 ở ~52 s, về **0** ở ~60 s (`cooldownPeriod: 60`). Lấy mẫu mỗi 1 s |
| 6.3 | HPA tăng Backend khi CPU > ngưỡng | k6 30 VU × 3 phút gọi `/api/v1/health` qua Ingress (`tests/backend-cpu-load.js`) | ✅ CPU 147%/70% → 1→3 replicas; 256%/70% → 3→4 (max). k6: 232 954 request, 1 294 req/s, lỗi 0%, p95 54,84 ms. Hết tải → giảm 4→1 trong ~4 phút (cửa sổ ổn định 120 s, bớt 1 Pod/60 s) |
| 6.4 | Dashboard Grafana | Đẩy 25 job + gọi API qua Ingress; đọc truy vấn qua datasource của Grafana (`monitoring/README.md`) | ✅ request rate, latency p95 (tại Ingress), độ dài hàng đợi, số Worker, verdict đều có số liệu (2026-12-05). Ảnh chụp dashboard: chủ repo chụp khi demo. Grafana mặc định tắt trên máy 8 GB — bật bằng `scripts/profile.sh dashboard` (kiểm lại 2026-12-05 16:58: Ready, đăng nhập sai → 401, dashboard có số liệu) |
| TLS | HTTPS ở Ingress, HTTP chuyển hướng | `curl --cacert` CA cụm; `curl` không CA; `curl http://`; `openssl s_client` | ✅ HTTPS 200, xác minh chứng chỉ OK; không có CA → curl từ chối (lỗi 60); HTTP → **308** `https://…`. Chứng chỉ: issuer `CN=CloudJudge Local CA`, SAN `DNS:cloudjudge.local`, hạn 90 ngày (cert-manager tự gia hạn). cert-manager dùng ~8m CPU / 68Mi (2026-12-05) |
| Gatekeeper | Pod vi phạm bị từ chối khi `kubectl apply` | `scripts/test-policies.sh` (8 Pod mẫu, `--dry-run=server`); Deployment vi phạm tạo thật; audit; đẩy job cho Worker chạy dưới luật | ✅ 8/8 đạt (cả trước và sau khi Codespace khởi động lại); audit 0 vi phạm trên Pod đang chạy; Worker vẫn được tạo (gVisor) và chấm đúng 10/10 rồi 7/7 job. Xem bảng dưới |
| 6.5 | Worker không ra được Internet | Pod busybox mang nhãn `grading-worker` trong `cloudjudge-judge`, so với Pod đối chứng ở `default` | ✅ xem bảng dưới |

Kiểm chứng Redis (2026-12-05, từ Pod trong cụm, đi qua NetworkPolicy):

| Kiểm tra | Kết quả |
|---|---|
| Kết nối không xác thực | `NOAUTH Authentication required` |
| `worker`: `LLEN pending` / `GET`, `KEYS`, `FLUSHALL`, ghi khóa ngoài danh sách | Được / **NOPERM** |
| `backend`: `SET`/`DEL` khóa `cloudjudge:*` / khóa khác, `FLUSHALL`, `CONFIG SET` | Được / **NOPERM** |
| File ACL trong Pod | 3 mật khẩu dạng băm, không có mật khẩu gốc |
| Bền vững: 23 job trong `pending` → xoá Pod `redis-0` | Pod mới nạp AOF, `LLEN` = **23**, đúng thứ tự |

> Số liệu 6.2/6.5 trước đây đo với RabbitMQ đã được thay bằng số đo lại với Redis ở trên.

Kết quả OPA Gatekeeper (2026-12-05, `scripts/test-policies.sh`; mỗi file trong `policies/tests/` ghi kết quả mong
đợi ở annotation `policy-test/expect`, script kiểm tra đúng **luật** đã từ chối chứ không chỉ "bị từ chối"):

| Pod mẫu | Namespace | Mong đợi | Kết quả |
|---|---|---|---|
| Non-root (`runAsUser: 1000`), có limit | `cloudjudge` | Cho phép | ✅ |
| Root + privileged, `runtimeClassName: gvisor`, có limit (giống Worker) | `cloudjudge-judge` | Cho phép | ✅ |
| `runAsUser: 0` | `cloudjudge` | Từ chối — `cloudjudge-non-root-unless-gvisor` | ✅ |
| Pod `runAsNonRoot: true` nhưng container ghi đè `runAsUser: 0` | `cloudjudge` | Từ chối — `cloudjudge-non-root-unless-gvisor` | ✅ |
| Container thiếu `limits.memory` | `cloudjudge` | Từ chối — `cloudjudge-require-memory-limit` | ✅ |
| initContainer thiếu `limits.memory` | `cloudjudge` | Từ chối — `cloudjudge-require-memory-limit` | ✅ |
| Root + privileged, **không** gVisor | `cloudjudge-judge` | Từ chối — `judge-require-gvisor` | ✅ |
| Non-root, không gVisor | `cloudjudge-judge` | Từ chối — `judge-require-gvisor` | ✅ |

Thông báo khi bị từ chối (tiếng Việt, hiện ngay ở `kubectl apply`):

```
admission webhook "validation.gatekeeper.sh" denied the request:
[judge-require-gvisor] Pod trong namespace này phải chạy runtimeClassName: gvisor (hiện tại: '')
```

Với Deployment (tạo thật, không dry-run): Deployment vẫn được tạo nhưng `0/1` Pod; lỗi trên nằm ở sự kiện
`FailedCreate` của ReplicaSet (`kubectl -n cloudjudge-judge get events`). Tài nguyên Gatekeeper lúc rảnh:
controller 6m CPU / 77Mi, audit 3m / 64Mi (`kubectl top`, 3 mẫu cách 15 s); requests 30m / 288Mi.

Kết quả NetworkPolicy (6.5):

| Từ | Đích | Kết quả |
|---|---|---|
| `default` (đối chứng, không policy) | `http://example.com` | Kết nối được |
| `cloudjudge-judge` (nhãn Worker) | `http://example.com` | **Bị chặn** |
| `cloudjudge-judge` | `1.1.1.1:443` (bỏ qua DNS) | **Bị chặn** |
| `cloudjudge-judge` | DNS nội bộ (`kube-dns`) | Kết nối được |
| `cloudjudge-judge` | Redis `6379` | Kết nối được |
| `cloudjudge-judge` | Backend API `4000` | Kết nối được (theo đề cương: Worker chỉ tới Redis + API) |
| `cloudjudge-judge` | PostgreSQL `5432`, Kubernetes API `443` | **Bị chặn** |
| `default` | Redis `6379` | **Bị chặn** |
| `default` | PostgreSQL `5432` | **Bị chặn** (đo lần trước) |

**Ghi chú về Worker**: từ GĐ3 Worker có consumer Redis và chấm thật trong gVisor + Isolate; Pod Worker ở trạng
thái Running. Đo lại 6.2 với job chấm thật (23 job CPU nặng, minikube 2 CPU): 1 Worker cố định 31,2 s; KEDA 0→5
43,6 s và 53,3 s — trên 1 node 2 CPU, scale ngang không tăng thông lượng với tải thuần CPU. Chi tiết và điều kiện
đo: `research/spike-gvisor-isolate.md`.

**gVisor**: `scripts/setup-minikube.sh` **không dùng addon `gvisor`** của minikube (tắt nếu đang bật) mà tự cài:
`runsc` `release-20261130.0` (kiểm tra SHA-512), đúng một bảng `runtimes.runsc` trong `/etc/containerd/config.toml`,
và RuntimeClass `cluster/runtimeclass-gvisor.yaml`. Lý do — hai lỗi của addon đã gặp ngày 2026-12-05:
1. Tải `runsc` từ đường dẫn "latest" đã bị bỏ → lưu trang lỗi XML thành binary (`exec format error`).
2. Mỗi lần Pod addon khởi động (sau `minikube start`, và cả mỗi khi containerd khởi động lại) nó lại chèn bảng
   `runsc` vào cấu hình containerd → bảng TOML trùng → containerd không chạy (`toml: table runsc already exists`),
   node `NotReady`, đồng thời ghi đè `runsc` tốt bằng file lỗi. Gặp sau khi Codespace khởi động lại.

Đã kiểm chứng: `minikube stop` → `setup-minikube.sh` → cấu hình còn 1 bảng, containerd chạy, Pod
`runtimeClassName: gvisor` báo kernel `4.19.0-gvisor`. **Sau khi Codespace khởi động lại, chạy lại
`setup-minikube.sh`** (không chỉ `minikube start`).

**Ingress NGINX**: addon v1.15 mặc định tắt metrics; `setup-minikube.sh` thêm `--enable-metrics=true` và khai báo
cổng `metrics` 10254 cho Prometheus (6.4).

## 5. Việc còn lại

- [x] kube-prometheus-stack + PodMonitor (Worker, Redis qua `redis_exporter`, Ingress) + dashboard Grafana (6.4); NetworkPolicy cho namespace `monitoring` — `monitoring/README.md`.
- [ ] Metrics theo route của Backend (prom-client `/metrics`) — phần Backend (Công); ServiceMonitor thêm sau.
- [ ] Job chạy migration CSDL khi Backend có công cụ migration (GĐ2).
- [x] `securityContext`/Pod Security của `cloudjudge-judge` cho Isolate trong gVisor (GĐ3).
- [x] Gatekeeper: bắt buộc `runtimeClassName: gvisor` cho mọi Pod trong `cloudjudge-judge` (bù cho PSA `privileged`), cấm root ngoài gVisor, bắt buộc `limits.memory`.
- [x] Đo lại 6.2 với Worker thật (1 Worker so với KEDA) — `research/spike-gvisor-isolate.md`.
