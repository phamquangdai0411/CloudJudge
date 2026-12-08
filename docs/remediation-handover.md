# Bàn giao bản khắc phục ngày 08/12/2026

Nhánh `cong/complete-cloudjudge`; không merge `main`. Kết quả và commit ở
[`audit/REMEDIATION_VI.md`](../audit/REMEDIATION_VI.md). Báo cáo kiểm định gốc giữ nguyên.
Các số đo 05–06/12 trong tài liệu cũ là lịch sử, không phải nghiệm thu lại bản này.

## 1. Phạm vi dùng được

API Node → transaction PostgreSQL/submission + outbox → Redis → queue worker non-root →
runner Isolate/gVisor → Redis results → result consumer → PostgreSQL → API đã chạy thật.
C/C++/Python AC, WA, CE; quyền sở hữu; restart dữ liệu; thu hồi job khi Worker chết đã có kiểm tra riêng.
Ở thời điểm bản khắc phục hạ tầng này, frontend chỉ là trang giới thiệu/kiểm tra Backend.
Đợt Web/API và bộ đề sau đó đã hoàn tất trên cùng nhánh: xem [bàn giao của Công ngày 09/12](cong-handover.md)
cho luồng sinh viên thật, 30 bài mới, QA và kết quả 30 lượt. Không dùng mô tả frontend lịch sử làm trạng thái hiện tại.

Đọc [`api.md`](api.md) **chỉ các endpoint đánh dấu đã có**, [`worker-contract.md`](worker-contract.md),
[`database.md`](database.md), `contracts/*.schema.json` và `contracts/examples/`.
Không gửi job trực tiếp từ trình duyệt hoặc đặt Redis credential vào Vite.

| Điểm nối | Hành vi hiện tại |
|---|---|
| Xác thực | `POST /api/v1/auth/register`, `/auth/login`; Bearer token. Lỗi `{error:{code,message,requestId}}` |
| Tạo bài nộp | `POST /api/v1/submissions` với `{problemId,language,sourceCode}`; trả 202 và `id` |
| Lấy kết quả | `GET /api/v1/submissions/{id}`; sinh viên khác 404, chưa đăng nhập 401; admin/giảng viên đúng lớp theo canView |
| Trạng thái | `queued` → `running` → verdict cuối; poll 1–2s, xử lý 429/Retry-After |
| Tạo job | Backend lấy đề/test ẩn/limits từ DB; outbox lưu snapshot schema1.0, không để client tự khai đáp án/limits |
| Định danh | `submission_id` là UUID bài; `job_id` UUID lần phát; `attempt` là phiên bản chấm. Bộ đếm Redis retry khác `attempt` |
| Queue | `cloudjudge:grading:pending`, `processing:<worker_id>`, `results`, `results:processing:<backend_id>`; ACK sau publish/DB commit |
| Test inline | `source_code`, `language:c/cpp/python`, `problem.{id,slug,version,limits,checker}`, `test_cases[]`; tổng payload ≤8MiB |
| Kết quả | `started`/`completed`; verdict, score, test_results, compile_output; không có đường runner → DB trực tiếp |
| Cấu hình | `.env.example`, ConfigMap backend/worker; Redis8 ACL, PostgreSQL17, Node24, Python3.13, Isolate2.7 |
| Đo lường | `/health/live`, `/health/ready`, `/api/v1/health`; worker `:9102/metrics`; Ingress/Redis/kube-state metrics |

Worker histogram end-to-end đo `job.created_at` đến publish completed; chưa gồm ACK và API poll.
Lấy `createdAt → finishedAt` từ DB/API cho phép đo bài nộp, ghi rõ mốc thời gian. Retry/delivery trùng có thể
tạo nhiều quan sát worker; không dùng histogram worker để khẳng định chính xác số bài nộp duy nhất.
Backend `/metrics` theo route chưa triển khai; request rate/latency hiện lấy tại Ingress.

## 2. Môi trường local riêng trên Windows

Cần Docker Desktop Linux, kubectl, Python≥3.12 + PyYAML; dành khoảng 6GiB RAM cho node và thêm RAM cho host/build.
Lab đã đo dùng quota Docker **2 CPU/6GiB**; capacity Kubernetes có thể hiển thị CPU/RAM của VM lớn hơn quota.
Không dùng capacity đó để suy luận có 12 CPU dành riêng. Không tạo cloud, không public dịch vụ.

PowerShell tại root repo:

```powershell
python -m pip install PyYAML
python tools/bootstrap_test_cluster.py
$env:MINIKUBE_HOME = "$PWD\audit\minikube-home"
$env:KUBECONFIG = "$PWD\audit\kubeconfig-remediation"
# File công cụ do bootstrap tải và xác minh checksum:
$mk = "$PWD\audit\bin\minikube-windows-amd64.exe"
docker build -f backend/Dockerfile -t cloudjudge-api:remediation .
docker build -f frontend/Dockerfile -t cloudjudge-frontend:remediation .
docker build -f grading-worker/Dockerfile --target runtime -t cloudjudge-worker:remediation .
docker build -f grading-worker/Dockerfile --target test -t cloudjudge-worker-test:remediation .
& $mk -p cloudjudge-remediation image load cloudjudge-api:remediation cloudjudge-frontend:remediation cloudjudge-worker:remediation cloudjudge-worker-test:remediation
python tools/deploy_test_cluster.py
python tools/enable_test_ingress_metrics.py
kubectl --context cloudjudge-remediation -n monitoring scale deployment/kps-grafana --replicas=1
kubectl --context cloudjudge-remediation -n monitoring rollout status deployment/kps-grafana --timeout=600s
```

Bootstrap pin minikube1.39.0, Kubernetes1.37.0, gVisor release20261130.0, Helm4.3.1,
KEDA chart2.21.1, cert-manager1.21.3, kube-prometheus-stack94.5.0; tạo Secret ngẫu nhiên qua stdin,
dùng lại Secret có sẵn, không tự đổi mật khẩu DB. Grafana mặc định tắt để giảm RAM; bật như trên khi cần.
Calico thực thi policy; metrics-server resolution15s. Linux x86_64 dùng cùng helper, đường executable
`audit/bin/minikube-linux-amd64`, `export MINIKUBE_HOME=...`, `export KUBECONFIG=...`.
Các bước riêng và chạy lại helper bootstrap tổng hợp trên profile đã tồn tại đều đạt.
Chưa dựng thêm một profile trống thứ hai để chứng minh toàn bộ đường fresh-install của helper.

Không xóa PVC khi chạy lại. Dữ liệu/credential local chỉ ở cluster và `audit/kubeconfig-remediation` (Git ignore).
Nếu helper báo trạng thái Secret dở dang, đối chiếu tên/key trong cụm; không sinh lại một nửa credential.
Sau build lại cùng tag phải `image load` và `rollout restart` đúng Deployment; tag không tự đổi image của Pod cũ.

## 3. Chạy kiểm tra và chuyển mode

Chạy từng lệnh sau khi hệ thống rảnh, kiểm tra exit code; không chạy fault injection cùng benchmark:

```powershell
python tools/check_linux_files.py
python tools/check_scaling_modes.py
python tools/verify_worker_runtime.py
python tools/cluster_checks.py
python tools/check_worker_network.py
python tools/check_runner_isolation.py
python tools/check_gvisor_suite.py
python tools/check_test_persistence.py
python tools/cluster_checks.py --crash-worker
python tools/check_monitoring.py
python tools/check_grafana.py
python tools/check_test_tls.py
```

`verify_worker_runtime.py`: Docker riêng, Redis ACL thật, entrypoint thật, sum, stop, suite không sandbox.
Đây là kiểm tra tương thích runc với mã lành tính; không dùng deployment runc privileged để nhận mã người dùng.
`check_gvisor_suite.py`: Pod gVisor dùng một lần, 1 CPU/1GiB, deny-all, deadline300s, tmpfs giới hạn;
17 ca verdict và 14 ca cô lập hữu hạn. Không chạy fork bomb/memory bomb/kill-all/ghi file4GiB.
`check_test_persistence.py` chỉ thay Pod khi queue/DB idle, giữ PVC; không mô phỏng mất điện.
`--crash-worker` chỉ force delete **Pod worker lab** sau khi thấy claim thật, không force delete DB/PVC.

```powershell
python tools/set_scaling_mode.py fixed --test-context cloudjudge-remediation --local-remediation-images
python tools/cluster_scaling_pilot.py fixed
python tools/set_scaling_mode.py hpa --test-context cloudjudge-remediation --local-remediation-images
python tools/cluster_scaling_pilot.py hpa
python tools/set_scaling_mode.py keda --test-context cloudjudge-remediation --local-remediation-images
python tools/cluster_scaling_pilot.py keda
```

Đợi rollout worker Ready và queue rỗng trước mỗi lượt. Công cụ chuyển mode gỡ controller cũ trước apply;
không apply ba overlay chồng nhau. HPA CPU70% requests gồm cả queue worker **và runner cùng Pod**;
KEDA chỉ pending, polling15s; min1/max2, cùng resources. Fixed1 là baseline.
Pilot 20 bài C++ dùng kiểm chứng scale/drain, không thay phép đo nghiên cứu có lặp.
Rollback mode bằng cùng công cụ; giữ schema/queue1.0, không rollback bằng xóa DB/PVC.

## 4. Ranh giới sandbox và giới hạn

`RUNNER_SOCKET=/ipc/grading.sock` bật kiến trúc hai container. Worker UID10001, drop ALL,
không privilege escalation, rootfs chỉ đọc; chỉ worker có Redis credential. Runner root/privileged **trong
gVisor**, không envFrom, không credential Redis/API/Vault/AWS/JWT, không SA token; tự kiểm tra trước listen.
Không coi privileged là an toàn trên kernel host: RuntimeClass và containerd runsc phải thực sự hoạt động.
Lab này không cài lại Gatekeeper/Vault; các kết quả lịch sử của chúng không được nhận là kiểm chứng mới.

Chỉ chia sẻ volume IPC; `/tmp` riêng, box Isolate mới cho từng test, env chương trình whitelist PATH/LANG.
Phải forward `pod_annotations = ["dev.gvisor.*"]` trong runtime containerd để mount IPC thực sự share pod;
annotations `dev.gvisor.spec.mount.ipc.*` có trong Deployment. Thiếu bước này worker từ chối nhận job.
NetworkPolicy tách Pod, **không tách container cùng Pod**. Cô lập localhost/IPC/proc/env của mã nộp dựa
trên Isolate bên trong runner; kiểm tra có transport qua socket thật, không chỉ đọc manifest.

Đã tái hiện Isolate `processes=1` không đủ chặn hữu hiệu phép fork hữu hạn trên gVisor của lab.
`cj-run` static cài seccomp fail-closed chặn fork/vfork/clone/clone3 trước exec runtime, chặn ABI x32/arch khác.
Giới hạn sản phẩm: bài chạy một process, **không hỗ trợ threads/multiprocessing**. Compiler cần subprocess
nên không qua guard này; vẫn trong Isolate riêng (CPU30s/wall60s/process64/address-space1GiB).

CPU test theo đề, wall `2*CPU+1s`, RLIMIT_AS có headroom256MiB do gVisor; maxRSS dùng phân loại MLE sau chạy.
Đây không là cgroup kill ngay tại đúng memory_limit_kb của đề. Outer runner limit1GiB, tmpfs/output có giới hạn.
TLE retry mặc định1 đã có từ trước, không tăng time limit để làm đẹp số đo; bài sát giới hạn còn cần corpus
tuần tự và dưới tải. Cấu hình max5 trên node2CPU có lịch sử sai verdict, không dùng làm demo chấm điểm.
Grace60s có thể ngắn hơn job dài; recovery delivery ít nhất một lần, không hứa exactly-once.

## 5. Rust và nghiên cứu

Node giữ vai trò backend chính. Rust chỉ executable result consumer thử nghiệm, dùng schema1.0 và giữ
HTTP/auth/ownership/rate limit ở Node. Pilot parity và số đo thật ở
[`experiments/rust-results/README_VI.md`](../experiments/rust-results/README_VI.md); chưa đủ chứng minh lợi ích.
Rollback Rust: dừng Rust consumer, bật lại `RESULT_CONSUMER_ENABLED=true`; reaper xử lý results đang giữ.

`load-tests/research-submit.js`: seed, đúng300 submissions dự kiến; steady10phút hoặc late60/8phút+240/2phút.
Xem [`load-tests/RESEARCH_VI.md`](../load-tests/RESEARCH_VI.md) và [`scaling-modes.md`](scaling-modes.md).
Chỉ chạy trên cluster test của mình; WSL/Linux cần export đúng KUBECONFIG/MINIKUBE_HOME,
`MINIKUBE_PROFILE=cloudjudge-remediation` và chọn mode trước. Ví dụ:

```bash
ISOLATED_TEST=1 PROFILE=steady SEED=1 MINIKUBE_PROFILE=cloudjudge-remediation load-tests/run.sh research-submit fixed-r1
python tools/analyze_research.py load-tests/results/<run_id>
```

Đo tới khi pending/inflight rỗng và replica về min; lưu conditions, raw samples, accepted/terminal,
schedule lag, mismatch/falseTLE/system_error và p50/p95. Không dùng số HTTP requests làm số submissions.
Nghiên cứu đầy đủ cần ≥5 lượt cho mỗi fixed/HPA/KEDA × steady/late, corpus có verdict chuẩn và điều kiện
được kiểm soát. Lab chung host quota2CPU chưa cung cấp bộ số liệu đó; không kết luận HPA/KEDA nhanh hơn.
30 đề, khảo sát lớp và tích hợp mã hóa/Vault/OPA vẫn là công việc riêng; cần thống nhất người phụ trách.
