# CloudJudge — kết quả khắc phục và bàn giao

Ngày08/12/2026 (Asia/Saigon), repo `F:/cloud/CloudJudge`, remote
`https://github.com/phamquangdai0411/CloudJudge.git`, nhánh `cong/complete-cloudjudge`, nền `14c4bd3`.
Được Công cho phép triển khai/commit/push trong yêu cầu đính kèm; không merge main, không force push.
Không dùng số commit để đánh giá đóng góp cá nhân. Các kết luận dưới đánh giá sản phẩm theo phạm vi phân công;
phần khắc phục mới là thay đổi được Công ủy quyền, không suy ngược mức hoàn thiện của từng người ở thời điểm trước.

Giữ nguyên `audit/REPORT_VI.md` gốc, SHA256
`655dc338019c50bbb1e5990d1fa00a52c4edb1f36cde2f89697584b8e75be5b2`.
Báo cáo/script/fixture audit cũ vốn untracked vẫn để nguyên, không đưa vào commit khắc phục.
Không commit log thô, kubeconfig, Secret, mã nộp từ người dùng, cache hay binary.

## 1. Kết luận dùng để bàn giao

**Hân — Sẵn sàng tích hợp trong lab local đã kiểm chứng.** PostgreSQL/Redis/PVC, API/Ingress/TLS,
Calico NetworkPolicy, HPA CPU/KEDA pending-only và Prometheus/Grafana chạy thật. Có cách dựng/chọn mode và
bằng chứng allow/deny, scale lên/xuống. Không suy ra HA/production, khả năng chịu crash storage hay kết luận NCKH.

**Đại — Sẵn sàng một phần.** Luồng queue/compile/run/chấm/kết quả đã E2E, worker chết có recovery,
runner không credential, sandbox limits và process guard đã kiểm chứng hữu hạn. Công dùng được để phát triển
Web/API, đề và QA trong lab. Chưa nghiệm thu chấm điểm thật với corpus rộng/bài sát giới hạn; RAM của đề
chưa có cgroup kill ngay đúng ngưỡng; retry hạ tầng có giới hạn nhưng chưa delayed backoff, fault matrix chưa đủ.

| Người phụ trách | Hạng mục | Trạng thái | Bằng chứng | Ảnh hưởng tới phần Công | Điều kiện để bàn giao |
|---|---|---|---|---|---|
| Hân (phạm vi hạ tầng) | PostgreSQL17,Redis8,PVC,migration,Ingress | Đã chạy trong lab | StatefulSets trong infrastructure/kubernetes/base; evidence/persistence.json,e2e.json,tls.json | Dùng API/DB/queue test ngay | Giữ Secret/PVC; dùng đúng context test |
| Hân | NetworkPolicy | Đã kiểm tra thực thi | base/network/judge-policies.yaml:6; tools/check_worker_network.py; evidence/network.json | Worker ra Redis/API/DNS; bị chặn PG/Internet/APIK8s | Calico phải Ready; không coi policy tách container cùng Pod |
| Hân | fixed/HPA/KEDA | Đã scale/drain với pilot | overlays/{fixed,hpa,keda}; tools/set_scaling_mode.py; evidence/pilot-* | Công chuyển mode để đo được | Một controller worker, min1/max2, cùng resources, ghi điều kiện |
| Hân | Monitoring/TLS | Dữ liệu thật | worker/metrics.py:80; evidence/prometheus.json,grafana.json,tls.json | Có queue wait,E2E,verdict,queue/pod/active jobs và Ingress latency | Grafana bật khi dùng; Backend route metrics còn thiếu |
| Đại (phạm vi worker) | Nhận job,chấm,C/C++/Python,trả kết quả | Đã E2E trong lab | consumer.py:83; grader.py:309; evidence/e2e.json | Làm UI submit/poll/test case được | Theo contracts schema1.0; không tự đặt đáp án/limits từ client |
| Đại | Recovery/retry/idempotence | Đạt các ca đã thử | consumer.py:86; result-reaper.ts:53; result-consumer.ts; evidence/worker-crash.json | Không bị chặn bởi thiếu Web khi thử worker | At-least-once; operator đối soát khi outage; chưa đủ mọi crash window |
| Đại | Runner/secret/process/file/network | Đã kiểm tra hữu hạn | runner.py:48; native/no_processes.c; deployment.yaml:42; evidence/runner-isolation.json | Mã thử không đọc được queue credential qua các probe đã thử | gVisor thật, IPC hints, không threads/multiprocessing; không chứng nhận an toàn tuyệt đối |
| Đại | CPU/RAM/time/output/verdict | 17ca đạt, còn giới hạn | sandbox.py; grader.py:220; evidence/test-counts.json | QA cơ bản được; chưa nên chấm điểm bài sát limit | Corpus rộng, xác minh RAM/accounting và falseTLE dưới tải |
| Công | Web/API,bộ đề,QA/nghiên cứu | Có nền để bắt đầu; chưa hoàn tất sản phẩm | frontend/src/App.tsx; docs/api.md; problems/sample-sum; load-tests/RESEARCH_VI.md | UI,30đề,baseline,thử nghiệm có lặp còn phải làm | Không quy thiếu frontend thành lỗi Hân/Đại |
| Cần thống nhất người phụ trách | Mã hóa,Vault,OPA mở rộng | Ngoài nghiệm thu mới | Tài liệu lịch sử đã có nhưng lab mới chưa tái kiểm chứng | Chặn các tuyên bố NCKH về các mục này | Thống nhất phạm vi/người nhận và tiêu chí trước triển khai |

Các đường dẫn evidence trong bảng thuộc `audit/evidence/remediation-20261208/`; tên file source rút gọn
xem đường đầy đủ ở các mục sau. Hướng dẫn sử dụng: `docs/remediation-handover.md`.

## 2. Phát hiện → nguyên nhân → sửa → kiểm chứng

### Checkout Windows

CRLF từ core.autocrlf=true làm shebang/Isolate config hỏng; tái hiện theo log audit rồi kiểm tra blob/checkout.
`.gitattributes` chỉ LF cho shell/config/Dockerfile cần chạy Linux; không chuẩn hóa hàng loạt file ứng dụng.
`tools/check_linux_files.py`:27file Linux đạt ở bản có runner mới. `verify_worker_runtime.py` đã build từ
checkout export sạch với core.autocrlf=true ở Mốc1: entrypoint disabled/enabled thật, Redis ACL sum AC100,
stop exit0. Test stage không thay thế kiểm tra ENTRYPOINT runtime. Runtime/test cuối cũng build và chạy đạt.
Giới hạn: smoke Docker runc privileged chỉ dùng mã lành tính, không chứng minh bảo mật gVisor.

### Queue, lỗi và dữ liệu

Cửa sổ BLMOVE→LPUSH inflight có thể giữ job khi lỗi tracking: đặt dirty trước BLMOVE
(`grading-worker/src/cloudjudge_worker/consumer.py:86`), requeue_own ở poll sau. BLMOVE không bị nhét vào Lua.
Backend reaper startup/15s (`backend/src/services/result-reaper.ts:53`) quét worker processing không phụ thuộc
worker/inflight. Thử Redis8 ACL thật chèn lỗi trước tracking, orphan không worker, duplicate/attempt cũ đều có test.

Force delete worker Pod sau khi quan sát processing claim thật: tự phục hồi,5bài AC/WA/CE đúng;
bài đầu hoàn tất37.424s từ tạo bài (không gọi đó là thời gian reaper thuần). Không định vị instruction crash
chính xác vào compile/test/write/ACK, nên không tự nhận đủ toàn bộ fault matrix.

Runner system_error hạ tầng thành lỗi RPC chung để Consumer NACK, tối đa3lượt chấm rồi completed system_error/dead;
CE/WA/TLE là verdict bài, không retry như lỗi hạ tầng. Retry hạ tầng chưa có delayed backoff riêng; runner outage
ngắn có thể hết lượt nhanh. SIGTERM chờ job nhưng grace60s có thể hết trước job dài; recovery là ít nhất một lần.
Backend ghi đúng attempt khi còn queued/running, không ghi đè terminal; trùng có thể chấm lại, không exactly-once.

AOF everysec không RPO0; có thể mất đuôi chưa fsync, PVC không thay backup. CLI đối soát
`backend/src/services/queue-replay.ts:6`: default dry-run, tối đa100 outbox đã published quá7500s,
submission chưa terminal và cùng attempt; apply opt-in chỉ reset published_at, giữ snapshot/job_id/attempt.
Tuổi tối thiểu không chứng minh job chết: phải đối soát queue/timeline trước apply; không tự auto replay.
Test DB thật có dry-run/apply/attempt/terminal/age guard; CLI trong runtime API trên lab trả empty dry-run khi idle.
`tools/check_test_persistence.py` thay Redis/Postgres Pod có trật tự lúc idle, marker/count giữ trênPVC,
Ready6.05s/5.11s. Không mô phỏng mất điện/host disk failure. Quy trình và giới hạn: `docs/queue-recovery.md`.

### Log, runner và sandbox

jsonschema error.message và traceback có thể chứa source/test/token: worker chỉ log field/keyword/exception class;
canary source,input,expected_output,unknown key và unexpected exception đã thử. Backend invalid submission_id
cũng có thể chứa payload: UUID whitelist (`backend/src/services/result-consumer.ts:45`) + canary test không rò.
Không log message thô từ runner, không chuyển lỗi nội bộ thành nội dung API.

Worker UID10001/dropALL/read-only, chỉ worker có Redis credential. Runner root/privileged **trong gVisor**,
không envFrom, không Redis/API/Vault/AWS/JWT env, không SA token; fail closed khi thấy credential
(`grading-worker/src/cloudjudge_worker/runner.py:55`). Shared Unix socket8MiB, tuần tự1box;
probe trước claim (`main.py:72`), tự test Isolate+cj-run trước listen (`main.py:32`).

gVisor shared volume ban đầu không làm socket hiện giữa container: thêm pod-scoped IPC mount hints
(`infrastructure/kubernetes/base/worker/deployment.yaml:42`) và containerd pod_annotations dev.gvisor.*.
NetworkPolicy là ranh giới Pod; mã nộp phải bị Isolate cô lập khỏi localhost/IPC/proc/env bên trong Pod.
5probe qua socket runner thật đều BLOCKED: worker metrics,runner IPC,tmp riêng,credential env,fork hữu hạn.

Tái hiện fork hữu hạn8lần không bị Isolate processes=1 chặn trên gVisor lab; lưu failure trong earlier-failures.json.
`grading-worker/native/no_processes.c` static seccomp fail-closed chặn fork/vfork/clone/clone3, arch/x32 guard;
`grader.py:309` chỉ bọc runtime, compiler vẫn trong Isolate riêng với CPU30s/wall60s/process64/address-space1GiB.
Sản phẩm hiện không hỗ trợ threads/multiprocessing. Không chạy fork bomb/memory bomb/kill-all/4GiB file tests.

TestCPU theo đề, wall2*CPU+1s; không tăng limit để che falseTLE. Address-space có headroom256MiB vì gVisor;
maxRSS phân loại MLE sau chạy, chưa hard kill ngay ngưỡngRAMđề. Outer runner1CPU/1GiB và tmpfs/output có giới hạn.
Các kiểm tra hữu hạn không là chứng nhận bảo mật, compiler/memory/correctness sát limit vẫn cần kiểm chứng thêm.

## 3. Bằng chứng thực chạy

Lab riêng cloudjudge-remediation, không production/cloud trả phí: Kubernetes1.37.0/containerd2.3.4,
Calico Ready, gVisor release20261130.0 kiểmSHA512; Pod báo4.19.0-gvisor.
Docker quota node2CPU/6GiB; Kubernetes capacity có thể báo12CPU/VM RAM, không dùng làm tài nguyên dành riêng.
KEDA2.21.1, metrics-server15s, Ingress NGINX1.15.1, cert-manager1.21.3, Prom-stack94.5.0.
Helper bootstrap tổng hợp đã chạy lại thành công trên profile hiện có: checksum/download,
containerd/runsc, HelmKEDA/cert-manager/Prom-stack và CA Ready. Chưa dựng profile trống thứ hai;
không gọi phép chạy lại này là chứng minh sạch toàn bộ đường fresh-install.
Deploy helper chạy lại đã gỡ CPU HPA trước chuyển KEDA, giữ Secret/PVC; rollout5thành phần đạt.
E2E5bài,Prometheus,Grafana23panel,TLS200/308 kiểm lại sau bootstrap/deploy đều đạt; xem evidence/post-bootstrap.json.

| Kiểm tra | Kết quả thực tế | Giới hạn |
|---|---|---|
| Node24 npm run check, PG17/Redis8 riêng |35Backend+4Frontend; lint/typecheck/build đạt|Không phải toàn bộ tính năng dự kiến của sản phẩm|
| Runtime entrypoint thật + Redis ACL + sum + stop |Đạt;130pytest passed,37skipped|37ca sandbox không được tính là pass ở smoke runc|
| Ruff worker |check/format29file đạt|C/container build dùng gcc-Wall-Wextra-Werror|
| gVisor Pod riêng1CPU/1GiB/deadline300s |17verdict tests57.48s;14isolation tests5.12s,6deselected|AC/WA/CE/RE/TLE/MLE/OLE; không chạy ca bomb|
| Kubernetes E2E |5/5 C/C++/Python AC/WA/CE,401/404,ID/attempt/outbox khớp|Corpus sample-sum nhỏ|
| Worker thật NetworkPolicy |allowDNS/Redis/API;denyPG/Internet/KubernetesAPI|Không chỉ dựa probe client có policy tạm|
| Abrupt worker death |5bài cuối đúng,claim được thu hồi|Không đủ mọi instruction crash window|
| Redis/Postgres graceful Pod replacement |Marker/count giữ trênPVC|Không hard crash/storage RPO proof|
| Prometheus |3target CloudJudge UP; queue_wait/E2E/jobs/redis_up/replica có mẫu|Worker metrics có thể đếm trùng retry|
| Grafana13.3.2 |DBok,dashboard23panel,datasource Prom trả sample thật|Đã xác minh API query, không thay ảnh demo người dùng|
| TLS |CA+hostname kiểm thật: / và /api/v1/health200;HTTP308→HTTPS|CA local, không public cert; không insecureSkipTLSVerify|
| Research plan/k6 |2plan tests,k6inspect,bash-n đạt|Chưa300/10phút×≥5lượt/tổ hợp|

Dữ liệu đã lọc: `audit/evidence/remediation-20261208/`; test-counts.json lấy số từ log thật,
provenance.json có SHA256log local/source và hash báo cáo gốc. Log thô ở audit/logs (Git ignore), không gửi source/token.
Pilot chạy trên tree dirty được ghi thật trong conditions; hash source lúc export không bị gán giả cho mọi image lịch sử.

## 4. Autoscaling — pilot chức năng, không benchmark nhân quả

Cùng worker+runner resources, min1/max2; HPA Pod CPU70% tổng requests550m phản ánh runner cùngPod;
KEDA research chỉpending,polling15s. `tools/set_scaling_mode.py` chọn context test tường minh, xóa controller
cũ trước apply; không đồng thời HPA độc lập và KEDA. Mode minikube cũ pending+inflight/max5 vẫn là lịch sử,
không lấy phép đo cũ làm kết quả pending-only. Không dùng cấu hìnhmax5 để demo chấm điểm trên2CPU.

| Lượt đã lưu riêng | Bài đúng/mismatch | MaxReady | Trở về1 | Thời gian quan sát gồm drain/stabilization |
|---|---|---|---|---|
| fixed20C++ |20/20,0|1|Có|58.937s,11samples|
| hpa20C++ |20/20,0|2|Có|190.047s,26samples|
| keda20C++ |20/20,0|2|Có|103.328s,18samples|

Thời gian là toàn bộ vòng sampler, **không là makespan hay kết luận KEDA nhanh hơn HPA**. Không chạy ngẫu nhiên
nhiều lặp, host/build/monitoring gây nhiễu; CPU metrics có độ trễ. HPA lần đầu resolution60s không tăng trên1
trong burst ngắn dù20bài AC; đã giữ failure. Sau resolution15s thấy tăng2 và về1. Pilot HPA15s trước đó có suite
sandbox chạy cạnh, không dùng so hiệu năng. Client cũ từng mang worker selector làm nhiễu HPA; đã tách nhãn,
chỉ bộ per-run có nhãn đúng được export. Một số tên CSVroot lịch sử bị dùng lại, không giả nhận chuỗi hoàn chỉnh.
Chưa chứng minh không falseTLE với mọi đề/cấu hình; cần baseline tuần tự/corpus sát limit, khảo sát throttling,
compiler overhead, CPU accounting và lặp điều kiện được kiểm soát trước kết luận nguyên nhân/hiệu năng.

## 5. Rust — giữ Node chính

Commit0965f97 triển khai executable Rust result consumer, không thay HTTP/auth/ownership/rate limit hoặc worker.
Tokio1.47.1/SQLx0.8.6/redis0.32.7/jsonschema0.33.0,Rust1.93,Cargo.lock; fmt/test/clippy-Dwarnings/release đạt.
Hai mode Docker E2E5bài và100duplicate started sau completed đều giữ terminal; chưa full parity/fault matrix.
Pilot100HTTP/4VU,warmup20,ngân sách tổngAPI/consumer1CPU512MiB: Nodep95=49.04ms/127.09req/s,
hybridp95=99.28ms/75.52req/s;ACKupper-boundp95=7.35/7.73ms. Một lượt nhiễu, HTTP vẫn Node,
CPU/RAM chỉ snapshotidle và coldstartprobe-inclusive; không kết luận Rust cải thiện hay sửa falseTLE.
Giữ Node, không xóa backend cũ hoặc deploy Rust production. Raw pilot/digests/hashes/giới hạn và rollback:
`experiments/rust-results/README_VI.md`, `pilot/node.json`, `pilot/rust.json`.

## 6. Commit và push

| SHA | Nội dung | Trạng thái push origin/cong/complete-cloudjudge |
|---|---|---|
|c8f74e4|LF Windows + real runtime/clean checkout|Đã push|
|ea75633|Claim recovery + Backend worker reaper|Đã push|
|da0b70a|Worker log redaction/canary|Đã push|
|cb06fad|fixed/HPA/KEDA exclusive overlays|Đã push|
|0965f97|Rust result slice + E2E/pilot|Đã push|
|fd4240b|Seeded research schedules + sample through drain|Đã push|
|dbfbf43|Secret-free runner + process guard + live sandbox checks|Đã push|
|377f1e8|Outbox reconciliation + safe invalid IDs + persistence procedure|Đã push|
|5445d6b|Lab bootstrap/deploy,live scaling/monitoring,evidence,bàn giao|Đã push|

CI remote đã xác minh **8/8 job success** của commit code5445d6b:
https://github.com/phamquangdai0411/CloudJudge/actions/runs/47897587290 .
Có evidence/ci.json từ GitHub Actions API, không lấy test local thay cho CI.
Bản chốt sau5445d6b chỉ cập nhật tài liệu/evidenceCI, không đổi code; workflow bỏ qua docs-only push.
SHA của commit tài liệu chứa báo cáo này xem git log; không nhúng SHA tự tham chiếu vào nội dung commit.
Các commit code hoàn thành đã push và HEAD được đối chiếu origin; không merge main.
Workflow bổ sung trigger nhánh khắc phục/manual; worker sandbox cluster vẫn là bước local tường minh,
CI pytest thường skip các ca cần Isolate/gVisor; runtime CI smoke chỉ chứng minh tương thích runc.

## 7. Công làm được ngay và phần còn chặn

Bàn giao thao tác đầy đủ: `docs/remediation-handover.md`, hợp đồng `docs/worker-contract.md` và schema/examples.
Công bắt đầu UI đăng nhập/danh sách đề/editor/submit/poll/history bằng API hiện có; thêm đề từ sample-sum,
dùng fixtures worker và5ca trong tools/system_smoke_client.py làm baseline QA. Không tự bịa30đề đã hoàn tất.

| Việc | Thành phần/điều kiện đang chặn | Bằng chứng / bước tiếp theo |
|---|---|---|
| UI submit/poll,đề mới,QA cơ bản |Không còn bị chặn bởi hạ tầng/worker lab|E2E5bài; theoAPI202/camelCase/errors/ownership|
| Demo sinh viên end-to-end qua giao diện |Frontend chưa hiện thực flow; đây thuộc phần Công|frontend/src/App.tsx là trang giới thiệu/status; cần UI + browser E2E|
| Chấm điểm thật/bài sát limit |Cần corpus chuẩn rộng,accounting/RAM/falseTLE review|Pilot20bài không thay baseline toàn corpus; không tăng time limit che lỗi|
| Kết luận HPA vs KEDA NCKH |Chưa≥5lượt×3mode×2profile và điều kiện host kiểm soát|RESEARCH_VI.md; lịch300/600s và60+240 cóseed đã chuẩn bị|
| Không mất bài/HA/storage disaster |Single replicas,AOFtail,backup/reconciliation cần vận hành|queue-recovery.md; mới graceful restart + worker crash, không RPO0|
| Backend route-level metrics,SSE,refresh,admin/rejudge UI |Chức năng API chưa có/thiết kế thêm|docs/api.md phân biệtĐãcó/Thiếtkế; Ingress/workermetrics dùng được|
| Chọn Rust chính |Chưa full parity/lặp benchmark/CPU-RAM time-series|GiữNode; pilotRust lưu được và rollback rõ|
|30đề/khảo sát/mãhóa-Vault/OPA |Chưa hoàn thiện/tái nghiệm thu trong phạm vi này|Cần thống nhất người phụ trách và kế hoạch nghiệm thu riêng|

Không có trở ngại cần Công cấp Docker/Kubernetes hoặc credential để hoàn thành các kiểm tra local trên.
Các giới hạn còn lại là nghiệm thu/chức năng/điều kiện nghiên cứu nêu rõ, không bị đánh tráo thành pass.
