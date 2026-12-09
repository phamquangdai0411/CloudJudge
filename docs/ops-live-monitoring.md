# Trang "Vận hành trực tiếp" của admin

Tab **Quản trị → Vận hành trực tiếp** (`#/admin/ops`) hiện trạng thái hệ thống trên Kubernetes và tự cập nhật,
không cần bấm làm mới. Backend gom dữ liệu rồi đẩy tới trình duyệt bằng Server-Sent Events
(`GET /api/v1/admin/ops/stream`, `docs/api.md` mục 7).

## 1. Trang hiện gì

| Khối | Nội dung | Nguồn |
|---|---|---|
| Thanh kết nối | Trạng thái luồng, giờ cập nhật, Pod Backend đang phục vụ, 6 nguồn dữ liệu (xanh/đỏ, lý do khi lỗi) | — |
| Tổng quan | Pod sẵn sàng / tổng, số lần khởi động lại, Worker sẵn sàng / mong muốn, bài đang chờ, đang chấm, vi phạm Gatekeeper, trạng thái Vault | tất cả |
| Co giãn Worker | Chế độ đang dùng (KEDA / HPA theo CPU / cố định); ScaledObject (min–max, trigger, Ready/Active); bảng HPA (hiện tại → mong muốn, chỉ số); biểu đồ số Worker và độ dài hàng đợi 15 phút | Kubernetes API, Prometheus (kube-state-metrics, redis_exporter) |
| Chấm bài | `pending`, `inflight`, `dead`, `results`; số bài queued/running, chấm lại và lỗi hệ thống trong 1 giờ; Worker đang giữ job (còn/mất heartbeat); 8 kết quả gần nhất | Redis, PostgreSQL |
| Biểu đồ Prometheus | CPU và RAM theo thành phần, tốc độ chấm (bài/phút), thời gian chờ p50/p95, thời gian chấm p50/p95 — 15 phút, bước 15 s; tooltip khi rê chuột, bảng số liệu | Prometheus |
| Dòng sự kiện | Mới nhất trước, lọc theo nguồn (Kubernetes, Co giãn, Chấm bài, Gatekeeper, Vault) và "chỉ cảnh báo/lỗi"; giữ 1 giờ, tối đa 300 | sự kiện Kubernetes + sự kiện suy ra |
| Gatekeeper | Pod controller/audit, 3 luật (hành động, số vi phạm do audit tìm ra, giờ audit), các lần từ chối gần đây kèm tên luật | Kubernetes API (Constraint, sự kiện `FailedAdmission`/`AuditViolation`) |
| Vault | Sealed/unsealed + phiên bản, Backend có mã hoá mã nguồn không, số thao tác mã hoá/giải mã/đăng nhập 15 phút (thành công/lỗi), thao tác gần nhất, lỗi quyền | `/v1/sys/health`, audit log của `vault-0` |
| Kubernetes: Pod | Mọi Pod trong 5 namespace theo dõi: trạng thái (kể cả `CrashLoopBackOff`, `OOMKilled`), sẵn sàng, số lần khởi động lại, lý do dừng gần nhất, runtime (gVisor) | Kubernetes API |

Sự kiện suy ra (không có sẵn trong Kubernetes): Pod khởi động lại (kèm lý do), Pod mất/được sẵn sàng, bài vào hàng
đợi / bắt đầu chấm / chấm xong / chấm lại, **Worker mất heartbeat khi đang giữ job** và **job của Worker chết đã được
trả về hàng đợi**. Khi có hơn 5 bài trong một chu kỳ (chạy k6), các dòng được gộp thành một ("37 bài chấm xong").

## 2. Cách chạy

- Backend: `backend/src/services/ops/` (`monitor.ts` gom dữ liệu, `sources.ts` client Kubernetes/Prometheus,
  `views.ts` chuyển dữ liệu, `redact.ts` lọc bí mật), `backend/src/routes/ops.ts` (SSE).
- Chỉ thu thập khi có ít nhất một admin đang mở tab; dừng 30 s sau khi người cuối rời đi.
- Trạng thái mỗi `OPS_INTERVAL_MS` (mặc định 3 s); sự kiện mới được đẩy ngay trong chu kỳ phát hiện (trễ tối đa
  ~3 s — Backend hỏi định kỳ, không dùng watch); biểu đồ, luật Gatekeeper và sức khoẻ Vault mỗi 15 s.
- Mỗi nguồn lỗi độc lập: một nguồn hỏng chỉ làm thẻ của nó báo lỗi.
- Luồng đóng trước khi access token hết hạn (client làm mới token rồi nối lại) và khi kiểm tra lại mỗi 60 s thấy
  tài khoản bị khoá hoặc không còn là admin. Nhịp `: ping` mỗi 15 s giữ kết nối qua ingress-nginx;
  `X-Accel-Buffering: no` để ingress không gom phản hồi.
- Frontend: `frontend/src/lib/ops.ts` (đọc SSE, tự nối lại 1/3/5/10 s), `frontend/src/pages/OpsTab.tsx`,
  `frontend/src/components/LineChart.tsx` (SVG, không thêm thư viện).

Cấu hình (`backend-config`): `OPS_MONITOR_ENABLED=true`,
`OPS_PROMETHEUS_URL=http://kps-kube-prometheus-stack-prometheus.monitoring.svc:9090`; tuỳ chọn `OPS_NAMESPACES`,
`OPS_INTERVAL_MS`, `OPS_KUBE_*` (`backend/src/config/env.ts`).

## 3. Bảo mật

Trước tính năng này Backend **không** có token gọi Kubernetes API. Giờ container `backend` (không phải
initContainer) nhận token projected audience mặc định của kube-apiserver tại `/var/run/secrets/kube-api/` (hết hạn
1 giờ, kubelet tự làm mới). Quyền do `infrastructure/kubernetes/ops/rbac.yaml` cấp, **chỉ đọc**. Kiểm tra bằng
`kubectl auth can-i --as=system:serviceaccount:cloudjudge:backend` trên cụm lab ngày 10/12/2026:

| Thao tác | Kết quả |
|---|---|
| list pods (cloudjudge), list events (cloudjudge-judge), list scaledobjects, list constrainttemplates | yes |
| get log của `vault-0` | yes |
| get log của `postgres-0`, của Pod khác trong `vault`, của Pod trong `cloudjudge-judge` | no |
| list pods (kube-system) | no |
| get/list secrets (cloudjudge, vault), list configmaps | no |
| delete pods, create pods/exec, patch deployments | no |

- Thông điệp sự kiện, lỗi và audit log đi qua `redact()` trước khi gửi: che mật khẩu trong chuỗi kết nối,
  `Bearer …`, JWT, token Vault, `password=`/`token=`/`secret=`…, khối PEM, giá trị HMAC; bỏ ký tự điều khiển; cắt độ dài.
- Audit log Vault: chỉ giữ thời gian, đường dẫn, thao tác, lỗi và tên hiển thị client; token/accessor (đã HMAC)
  bị bỏ.
- Lỗi của client Kubernetes/Prometheus không chứa token hay thân phản hồi.
- Đánh đổi: nếu Pod Backend bị chiếm quyền, kẻ tấn công đọc được trạng thái Pod/sự kiện của 5 namespace và audit
  log Vault — không đọc được Secret, không sửa được cụm.

## 4. Triển khai lên cụm thử nghiệm

```bash
# Sau setup-minikube.sh (Gatekeeper) và setup-vault.sh (Vault đã unseal)
docker build -f backend/Dockerfile -t cloudjudge-api:<tag> .
minikube -p <profile> image load cloudjudge-api:<tag>
python tools/deploy_ops_backend.py --context <cloudjudge-*> --kubeconfig <file> --image cloudjudge-api:<tag> \
    --source-encryption vault
```

`tools/deploy_ops_backend.py` chỉ apply RBAC (`-k infrastructure/kubernetes/ops`), ConfigMap `backend-config`,
ServiceAccount và Deployment `backend`; **không** đụng Worker, HPA/ScaledObject, PostgreSQL, Redis, Secret, Frontend.
Gatekeeper cần `emitAdmissionEvents`/`emitAuditEvents` (đã có trong `gatekeeper-values.yaml`) để trang thấy lần
từ chối.

## 5. Kiểm chứng ngày 10/12/2026 (cụm lab `cloudjudge-remediation`, minikube 1 node)

- Test tự động: Backend `tests/ops.test.ts` 18 test (lọc bí mật, chuyển dữ liệu, client, bộ gom, SSE: 401/403/503,
  thứ tự bản tin, `reauth`); toàn bộ Backend 84 đạt, 63 bỏ qua (test tích hợp cần CSDL test — không chạy trên máy này).
  Frontend `src/pages/ops.test.tsx` 5 test (đọc SSE, gộp sự kiện, hiển thị, 503 không thử lại, 401 làm mới token);
  toàn bộ Frontend 56/56.
- Luồng thật qua Ingress (tài khoản admin lab): `snapshot` mỗi 3 s, 6/6 nguồn xanh, 11/11 Pod sẵn sàng, chế độ
  **HPA theo CPU** (đúng trạng thái cụm), 3 luật Gatekeeper, Vault unsealed 2.2.2, biểu đồ 61 điểm / 15 phút.
- Sinh viên test nộp 2 bài `sample-sum` (Python): đúng → `accepted`, sai → `wrong_answer`. Trang ghi nhận 2 bài chấm
  xong; audit log Vault cho mã hoá 2, giải mã 2, đăng nhập 1 (đều thành công); biểu đồ thời gian chờ/chấm có điểm.
- `scripts/test-policies.sh` 8/8 đạt; Gatekeeper ghi sự kiện `FailedAdmission` (kể cả với `--dry-run=server`) và
  trang hiện tên luật bị vi phạm.
- Ảnh chụp (desktop 1440 px): `artifacts/ui-review/ops-live/screenshots/` (không đưa vào Git),
  script `qa/ui-review/ops-live-shots.mjs`.

## 6. Giới hạn

- **NetworkPolicy** không ghi log từng kết nối; trang không hiện kết nối bị cho phép/chặn. Muốn có phải thêm thu
  thập ở lớp mạng (ví dụ log của Calico), chưa làm.
- **k6** chỉ có dữ liệu khi đang chạy thử tải; trang thấy tác động qua tốc độ chấm, hàng đợi, số Worker, CPU.
- **KEDA**: cụm lab đang ở chế độ HPA theo CPU (trạng thái của thực nghiệm, không đổi). Thẻ co giãn hiện đúng điều
  này; ScaledObject chỉ hiện khi áp dụng overlay `keda` (`tools/set_scaling_mode.py keda`).
- **Worker chạy gVisor**: cAdvisor chỉ có CPU/RAM ở cấp Pod, nên biểu đồ dùng số liệu cấp Pod cho mọi thành phần.
- **Sự kiện** được hỏi định kỳ (3 s), không phải watch; sự kiện Kubernetes cũ hơn 1 giờ bị bỏ. Lịch sử sự kiện nằm
  trong bộ nhớ của từng Pod Backend: khi HPA chạy nhiều Pod Backend, mỗi Pod tự thu thập; khởi động lại Pod thì lịch sử
  bắt đầu lại từ sự kiện còn trong Kubernetes.
- **Vault**: số thao tác đếm từ audit log 15 phút gần nhất của `vault-0`. Backend đang mã hoá mã nguồn
  (`SOURCE_ENCRYPTION=vault`): Vault phải chạy và unseal liên tục; sau mỗi lần Pod Vault khởi động lại phải unseal
  (`setup-vault.sh`). Tắt Vault thì nộp bài mới lỗi 503 và bài đã mã hoá không chấm lại được cho tới khi bật lại.
- **Grafana** đang tắt theo quy tắc của repo (`profile.sh`: Gatekeeper và Grafana không chạy cùng lúc trên máy 8 GB);
  biểu đồ trên trang thay cho việc xem nhanh. Prometheus vẫn thu số liệu.
- Truy vấn bài nộp quét bảng `submissions` mỗi 3 s (13 957 dòng trên lab, chưa đo thời gian truy vấn); bảng lớn cần thêm
  chỉ mục theo `finished_at`.
- Frontend trên cụm (Ingress `cloudjudge.local`) vẫn là bản cũ; tab mới chạy qua `vite preview` trỏ API về cụm.
