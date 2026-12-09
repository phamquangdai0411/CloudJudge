# Kiểm định bàn giao CloudJudge cho Lưu Lý Công

## 1. Kết luận

**Nguyễn Thị Hồng Hân — Sẵn sàng một phần.** Có bộ Kustomize, PostgreSQL/Redis bền vững, ACL, Ingress TLS, Calico, KEDA worker, HPA Backend và bộ monitoring. Đã render thành công cấu hình ứng dụng và monitoring; Redis ACL được chạy thật trong phiên. Tuy nhiên, **chưa có chế độ HPA theo CPU cho worker** để Công so sánh HPA/KEDA; HPA hiện có điều khiển Backend. Chưa kiểm chứng hoạt động của cluster, NetworkPolicy, autoscaling và Prometheus/Grafana trong phiên vì không có Kubernetes context. Lỗi CRLF khi checkout Windows đang cản dựng lại nguyên trạng. Bằng chứng: `infrastructure/kubernetes/base/backend/deployment.yaml:119`, `infrastructure/kubernetes/base/worker/keda.yaml:21`, `audit/logs/static-checks.log:1`, `audit/logs/kubectl-context-authorized.log:1`, `audit/logs/worker-entrypoint-original.log:1`.

**Phạm Quang Đại — Sẵn sàng một phần.** Worker có Consumer Redis, biên dịch C/C++/Python, Isolate, phân loại kết quả, ACK/NACK, heartbeat/reaper và metrics thật. Build image test thành công (bao gồm stage runtime), 115 test qua/38 bỏ qua ở lượt unit có dashboard; bốn test Redis ACL/phục hồi qua. Bài Python sum chạy thật qua Redis → Consumer → Isolate → results: `accepted`, 100 điểm, một test, các queue pending/processing/inflight đều hết. Đây là **Docker runc, không phải gVisor/Kubernetes**, dùng bản LF lấy từ Git trong `audit/fixtures`. Còn cửa sổ nhận job có thể bị kẹt, rò nội dung lỗi validation vào log và rủi ro verdict sai dưới tải. Chưa nghiệm thu toàn bộ bảo mật sandbox. Bằng chứng: `grading-worker/src/cloudjudge_worker/consumer.py:85`, `grading-worker/src/cloudjudge_worker/grader.py:149`, `audit/logs/worker-redis-acl.log:1`, `audit/logs/queue-grader-smoke-lf.log:1`, `audit/logs/fault-probes.log:1`.

**Công có thể bắt đầu ngay:** giao diện gọi API, luồng trạng thái/kết quả, bổ sung bộ đề theo định dạng hiện có, xây dựng QA hợp đồng và thiết kế phép đo. Chưa nên coi môi trường hiện tại đã bàn giao đầy đủ để chạy so sánh HPA worker với KEDA, demo bảo mật trên cụm hoặc nghiệm thu độ đúng dưới tải. Có hợp đồng tích hợp cụ thể trong code; không cần chờ nhóm thiết kế lại queue. Phần Web/API/bộ đề của Công chưa hoàn thiện không được dùng để kết luận Hân/Đại chưa hoàn thiện. Không dùng số commit để đánh giá đóng góp.

Bổ sung xác minh sau smoke queue: **7/7 ca sandbox vô hại qua**, gồm accepted cho C/C++/Python, compile_error cho cả ba và wrong_answer/điểm thành phần cho Python (`audit/logs/sandbox-benign-three-languages.log:1`). Chạy trên runc, network none, giới hạn container và mount isolate.cf LF từ Git; không chạy suite security hoặc test gây tải tài nguyên. Bằng chứng này xác nhận compiler/checker hoạt động thực ở runtime thử, chưa thay thế kiểm thử gVisor.

Phạm vi ảnh/phân công: đã có triển khai đáng kể và tích hợp queue thực; còn điều kiện bàn giao và bằng chứng runtime. NCKH mở rộng: chưa đủ bộ thí nghiệm RQ1–RQ4 hay thư viện mã hóa theo đề cương; **cần thống nhất người phụ trách**, không quy cho Hân hoặc Đại. Không tính phần trăm hoàn thành.

## 2. Checkout, môi trường và giới hạn

- Repository: `F:\cloud\CloudJudge`; remote `https://github.com/phamquangdai0411/CloudJudge.git`.
- Branch `main`; commit `14c4bd3cfb664920a64677a54b425f3766632f1f` (commit time 07/12/2026 15:30:33 +07:00). Phiên kiểm tra ngày **07/12/2026**, mốc kiểm tra tĩnh **23:17:57 Asia/Saigon**. Log lệnh Docker ghi UTC, cùng ngày.
- Checkout sạch trước tạo audit; sau kiểm tra chỉ có `?? audit/`, không sửa file tracked (`git diff` rỗng). Git báo ownership khác tài khoản sandbox; dùng `git -c safe.directory=F:/cloud/CloudJudge` cho từng lệnh, không sửa Git config toàn cục. Xem `audit/logs/git-revision.log:1`, `audit/logs/git-remote.log:1`, `audit/logs/git-status-initial.log:1`; log status có audit vì đã tạo runner trước khi ghi log này.
- Windows/PowerShell. Host Python 3.11.15 và Node 20.17.0 thấp hơn yêu cầu Python ≥3.12 và Node ≥22.12 (`grading-worker/pyproject.toml:10`, `package.json:9`). Không dùng host này để kết luận build Backend lỗi. Npm gặp EPERM khi đọc đường dẫn tài khoản sandbox. Pytest host chưa cài; cài thử trong audit bị chặn mạng. **Không có bộ test pytest host nào được chạy** qua mode `tests` của runner. Đã chuyển sang image Python 3.13 của dự án thay vì sửa yêu cầu phụ thuộc.
- Docker Linux hoạt động khi được cấp quyền ngoài sandbox (`audit/logs/docker-info-authorized.log:1`). Lỗi truy cập Docker ban đầu là lỗi môi trường/quyền; không kết luận thiếu Docker. `kubectl config current-context` ngoài sandbox vẫn exit 1: `current-context is not set`. Không có `minikube`, `helm`, `k6` trong PATH đã kiểm tra. Không apply vào cụm có sẵn, không tạo cloud trả phí.
- Không có AGENTS.md tracked trong repository; đã đọc chỉ dẫn người dùng cung cấp và `CLAUDE.md`. `audit/tracked-files.txt` là danh mục tìm kiếm. Đã đọc README, bàn giao, contract, hạ tầng, monitoring, worker, API/outbox/consumer, tests, CI, đề mẫu và kết quả tải.
- Test độc lập tạo network Docker **internal**, Redis riêng, không publish port, mật khẩu ngẫu nhiên đã che khi ghi log. Container/network riêng đã xóa (`audit/logs/audit-redis-cleanup.log:1`, `audit/logs/audit-network-cleanup.log:1`). Docker image/cache build được giữ để tái lập; không đụng dữ liệu người dùng.
- Chỉ chạy bài sum vô hại trong sandbox. Không chạy fork bomb, memory bomb, kill-all hay bộ tấn công đặc quyền trên host. Các test bảo mật có trong repo không đồng nghĩa đã chạy trong phiên.

## 3. Kiến trúc và hợp đồng tích hợp trích từ code

```mermaid
flowchart LR
  UI[Web của Công] -->|REST /api/v1| API[Backend]
  API -->|transaction: submission + outbox| PG[(PostgreSQL)]
  PG --> Relay[OutboxRelay]
  Relay -->|LPUSH JSON| P[Redis pending]
  P -->|BLMOVE RIGHT LEFT| W[Consumer worker]
  W --> I[Isolate: compile + từng test]
  I --> W
  W -->|LPUSH started / completed| R[Redis results]
  R --> RC[ResultConsumer Backend]
  RC -->|transaction; rồi ACK| PG
  PG --> API
  K[KEDA] -. pending + inflight .-> W
  H[HPA CPU] -. hiện chỉ Backend .-> API
```

**Không có HTTP callback kết quả từ worker** trong luồng hiện tại. Policy mở worker → API là quyền dự phòng; code gửi kết quả bằng Redis (`grading-worker/src/cloudjudge_worker/consumer.py:208`). Không tự tạo endpoint nội bộ cho Công.

### 3.1 Web/API tạo bài nộp

- Prefix `/api/v1` (`backend/src/app.ts:69`). `POST /api/v1/submissions` cần Bearer token; body `{problemId, language, sourceCode}`. `problemId` UUID, `language` là `c`, `cpp`, `python`; mã nguồn ≤65.536 **byte UTF-8**. Trả **202** `{id, status:"queued", createdAt}`. Người gọi không tự gửi test ẩn hoặc chọn giới hạn: Backend lấy từ DB (`backend/src/routes/submissions.ts:30`, `backend/src/routes/submissions.ts:114`, `backend/src/routes/submissions.ts:149`, `backend/src/routes/submissions.ts:216`).
- Backend ghi `submissions` và `outbox_events` trong cùng transaction. `submission_id` lấy từ DB; `job_id` UUID mới; `attempt=1`. Job được validate trước enqueue, tối đa 8 MiB tính trên JSON UTF-8 (`backend/src/routes/submissions.ts:163`, `backend/src/routes/submissions.ts:170`, `backend/src/routes/submissions.ts:200`).
- Relay `LPUSH cloudjudge:grading:pending`, sau đó đánh dấu outbox published; Redis lỗi thì rollback và thử lại có backoff. Có thể gửi trùng nếu LPUSH thành công nhưng commit DB thất bại; đây là cơ chế **at-least-once**, không phải exactly-once (`backend/src/services/outbox-relay.ts:8`, `backend/src/services/outbox-relay.ts:30`).

### 3.2 Payload bắt buộc, không suy diễn

Nguồn chuẩn: `contracts/grading-job.schema.json:8`; ví dụ đầy đủ tại `contracts/examples/grading-job.example.json:1`; đã validate schema + examples trong phiên.

| Trường | Hợp đồng thực tế |
|---|---|
| `schema_version` | Chuỗi `"1.0"` |
| `job_id`, `submission_id` | UUID khác vai trò: định danh job và bản ghi bài nộp |
| `attempt`, `created_at` | attempt 1..5; thời gian RFC3339/date-time |
| `language`, `source_code` | `c`/`cpp`/`python`; source gửi trực tiếp trong JSON, không URL/file upload |
| `problem` | `id`, `slug`, `version`, `limits`, `checker` đều bắt buộc |
| `problem.limits` | `time_limit_ms` 100..10.000; `memory_limit_kb` 16.384..524.288; `output_limit_kb` 1..65.536 |
| `problem.checker` | `type=exact/token/float`; float cần `float_tolerance` >0 và ≤1 |
| `test_cases` | 1..100 phần tử; mỗi test có UUID `id`, `order` ≥1, `input`, `expected_output`, `weight` 0..1000 |

Schema giới hạn source theo số ký tự, API chặn theo byte; Công phải giữ lớp kiểm tra byte khi gửi trực tiếp bằng công cụ độc lập. Schema không tự kiểm tra tổng byte 8 MiB, tính duy nhất của id/order, hay quan hệ tổng số test với kết quả; không coi validate schema là đủ bảo vệ mọi bất biến. Bằng chứng: `contracts/grading-job.schema.json:26`, `contracts/grading-job.schema.json:58`, `backend/src/routes/submissions.ts:119`.

### 3.3 Tên queue, ACK, retry và kết quả

| Khóa Redis | Bên dùng và ngữ nghĩa |
|---|---|
| `cloudjudge:grading:pending` | Backend LPUSH; worker BLMOVE RIGHT → LEFT sang processing |
| `cloudjudge:grading:processing:<WORKER_ID>` | Job đang giữ; LREM sau gửi completed là ACK |
| `cloudjudge:grading:inflight` | Dấu worker đang giữ job; trigger thứ hai giúp KEDA giữ worker khi pending rỗng |
| `cloudjudge:grading:attempts` | Hash đếm lần **nhận nội bộ**, MAX_ATTEMPTS=3; khác trường attempt của rejudge |
| `cloudjudge:grading:dead` | JSON sai schema hoặc vượt số retry; chưa có API admin đưa lại job |
| `cloudjudge:grading:results` | Worker LPUSH `started` và `completed` |
| `cloudjudge:grading:results:processing:<BACKEND_INSTANCE_ID>` | Backend BLMOVE kết quả, ghi DB rồi LREM |
| `cloudjudge:grading:heartbeat:<id>` | TTL 30s, gia hạn mỗi 10s; worker reaper chạy mỗi 15s |

Bằng chứng: `grading-worker/src/cloudjudge_worker/config.py:23`, `grading-worker/src/cloudjudge_worker/consumer.py:33`, `grading-worker/src/cloudjudge_worker/reaper.py:30`, `backend/src/services/result-consumer.ts:175`.

Kết quả luôn có envelope `schema_version,event,job_id,submission_id,attempt,worker_id,emitted_at`; `completed` có verdict/score/passed_count/total_count, max_time_ms/max_memory_kb, compile_output, started_at/finished_at/test_results; worker cũng gửi system_message. JSON Schema: `contracts/grading-result.schema.json:7`, `contracts/grading-result.schema.json:175`.

API trạng thái: `queued` → `running` → `accepted`, `wrong_answer`, `time_limit_exceeded`, `memory_limit_exceeded`, `output_limit_exceeded`, `runtime_error`, `compile_error`, `system_error`. `GET /api/v1/submissions/:id` trả camelCase: `score,passedCount,totalCount,maxTimeMs,maxMemoryKb,createdAt,startedAt,finishedAt,compileOutput,systemMessage,testResults`. Không trả test input/output ẩn. Kiểm tra quyền theo chủ bài/admin/giảng viên của lớp; người không có quyền nhận 404 (`backend/src/routes/submissions.ts:17`, `backend/src/routes/submissions.ts:100`, `backend/src/routes/submissions.ts:251`). **Chưa chạy kiểm thử phân quyền API trong phiên.**

Lỗi HTTP: `{error:{code,message,requestId?,details?}}`; quá tần suất 429 kèm `Retry-After`, source quá lớn 413; sai ngôn ngữ 400; không đủ test 409. Riêng `notFoundHandler` không có requestId, không coi luôn luôn bắt buộc (`backend/src/middleware/error-handler.ts:20`, `backend/src/routes/submissions.ts:122`). Verdict lỗi bài nộp không phải HTTP error của request polling.

Backend bỏ qua completed trùng/attempt cũ hoặc submission đã terminal. Worker **vẫn có thể chấm lại** cùng job; Backend ghi kết quả đầu tiên cho submission+attempt và không kiểm tra `job_id` trong câu UPDATE. Không chứng minh các lần chấm trùng cho kết quả nhất quán, nhất là dưới tranh chấp CPU (`backend/src/services/result-consumer.ts:127`, `grading-worker/tests/test_consumer.py:221`).

### 3.4 Cấu hình, phiên bản và đo đạc cho Công

- Backend cần `DATABASE_URL`, `REDIS_URL` (ACL user backend), `JWT_SECRET`; tùy chọn `BACKEND_PORT` 4000, `BACKEND_INSTANCE_ID` tên Pod, `CONTRACTS_DIR`, `SUBMISSION_RATE_LIMIT_PER_MIN` 10, `ALLOW_REGISTRATION`, `CORS_ORIGINS`, `JWT_EXPIRES_IN`. Không dùng cùng credentials worker và Backend (`backend/src/config/env.ts:16`, `backend/src/config/env.ts:95`).
- Worker: `REDIS_URL` ACL user worker; `WORKER_ID` duy nhất; `WORKER_EXECUTION_ENABLED=true`; `WORKER_PREFETCH=1`; `CONTRACTS_DIR`, `ISOLATE_BIN`, tên queue từ `REDIS_*`; metrics port 9102, `WORKER_TLE_RERUNS=1`, `WORKER_METRICS_FIRST_SCRAPE_WAIT_S=15` trên K8s (`grading-worker/src/cloudjudge_worker/config.py:130`, `infrastructure/kubernetes/base/worker/deployment.yaml:10`). Hai tiến trình trùng WORKER_ID không an toàn vì dùng chung processing và có thể thu hồi job của nhau.
- Phiên bản dự án: Node khuyến nghị 24; image worker Python 3.13-slim, Isolate v2.7; worker jsonschema ≥4.23,<5, redis ≥8,<9, prometheus-client ≥0.21,<1; PostgreSQL 17-alpine, Redis 8-alpine; KEDA chart 2.21.1; gVisor release 20261130.0; monitoring chart 94.5.0 (`grading-worker/Dockerfile:10`, `grading-worker/pyproject.toml:11`, `infrastructure/kubernetes/scripts/setup-minikube.sh:8`, `monitoring/install.sh:7`). Redis thực trong audit là **8.12.1**; tag alpine và phụ thuộc khoảng phiên bản không khóa tuyệt đối, nên cần lưu digest/versions của từng phép đo.
- Queue wait: histogram `cloudjudge_worker_queue_wait_seconds`; grading duration, jobs_total theo verdict, busy và reaped_jobs_total. HTTP worker `/metrics` ở 9102; PodMonitor 10s. Dashboard có queue wait p50/p95, pod và CPU (`grading-worker/src/cloudjudge_worker/metrics.py:54`, `monitoring/prometheus/podmonitors.yaml:11`). Test tên metrics và JSON generator qua, **không chứng minh scrape sống trên cluster**.
- API chưa có `/metrics` riêng; hiện dùng Ingress metrics và timestamp response để k6 đo. `createdAt→startedAt` gồm outbox+queue+cold start; `createdAt→finishedAt` end-to-end; `startedAt→finishedAt` grading. Histogram là nội suy bucket; muốn số chính xác lấy timestamp DB. Worker retry có thể làm khác mốc startedAt đầu tiên lưu DB. Không gộp số VU, HTTP requests, lượt nộp được chấp nhận và lượt chấm xong (`monitoring/README.md:63`, `load-tests/README.md:17`, `backend/src/services/result-consumer.ts:120`).

## 4. Ma trận yêu cầu ưu tiên và bằng chứng

Ký hiệu lớp bằng chứng: **TL** tài liệu; **Code** triển khai; **Test** test có trong repo; **Phiên** đã chạy; **DL** dữ liệu thực nghiệm lưu lại. Mỗi lớp được ghi riêng trong CHECKLIST.csv. “Chưa xác minh” không có nghĩa “chưa triển khai”. Các dòng ghi “Chưa có” chỉ áp dụng phạm vi repository tại commit này.

| Mã | Người phụ trách | Hạng mục | Trạng thái | Bằng chứng | Ảnh hưởng tới phần Công | Điều kiện để bàn giao |
|---|---|---|---|---|---|---|
| A1.1 | Hân | Dựng K8s, CNI, Ingress TLS | Đạt một phần | `infrastructure/kubernetes/scripts/setup-minikube.sh:18`; `infrastructure/kubernetes/base/ingress.yaml:1`; render exit 0 | Có cấu hình để dựng, chưa có môi trường truy cập trong phiên | Bàn giao cluster test hoặc chứng cứ dựng mới từ checkout LF |
| A1.2 | Hân | PostgreSQL, PVC, probes | Chưa xác minh | `infrastructure/kubernetes/base/postgres/statefulset.yaml:39`; PVC tại dòng 68 | API cần DB hoạt động; render không chứng minh PVC bind/migration thành công | DB smoke + restart giữ dữ liệu trên cụm |
| A1.3 | Hân | Redis ACL/AOF + queue | Đạt một phần | `infrastructure/kubernetes/base/redis/start-redis.sh:25`; `infrastructure/kubernetes/base/redis/redis.conf:7`; 4 test ACL qua | Có queue transport dùng được ở Docker riêng | Bổ sung PVC/restart/ACL KEDA/exporter trên cluster; chính sách mất tối đa ~1s AOF |
| A1.4 | Hân | RabbitMQ | Không áp dụng | `backend/src/server.ts:37`; `grading-worker/src/cloudjudge_worker/main.py:86` | Luồng dùng Redis, không cần RabbitMQ để tích hợp | Không thêm RabbitMQ chỉ để đủ tên công nghệ |
| A1.5 | Hân | NetworkPolicy và DNS | Chưa xác minh | `infrastructure/kubernetes/base/network/judge-policies.yaml:5`; `infrastructure/kubernetes/scripts/setup-minikube.sh:18` | Có thiết kế deny-all + Redis/API/DNS; chưa chứng minh deny/allow thật | Calico Ready; kiểm tra DNS, Redis, API được phép, DB/Internet bị chặn |
| A1.6 | Hân | HPA CPU Backend | Chưa xác minh | `infrastructure/kubernetes/base/backend/deployment.yaml:112` | Chỉ giúp API, không phải autoscaling worker | Chứng minh metrics-server và scale Backend trên cụm |
| A1.7 | Hân | KEDA worker | Đạt một phần | `infrastructure/kubernetes/base/worker/keda.yaml:20`; `load-tests/results/20261206T152559Z-submit/conditions.txt:8` | Có config và số liệu cũ, chưa chạy scale trong phiên | Kiểm tra trigger/credentials, scale up/down; chốt max phù hợp tài nguyên |
| A1.8 | Hân | Chuyển fixed/HPA-worker/KEDA | Đạt một phần | `load-tests/compare-workers.sh:5`; HPA target Backend tại `infrastructure/kubernetes/base/backend/deployment.yaml:119` | Chặn phép so sánh HPA/KEDA worker của Công | Thêm chế độ HPA worker và switch loại trừ nhau; cùng min=1/max/chu kỳ |
| A1.9 | Hân | Prometheus/Grafana | Đạt một phần | `monitoring/prometheus/podmonitors.yaml:5`; `monitoring/README.md:91`; test dashboard qua | Có dashboard khớp worker metrics; thiếu live targets/query | Bàn giao targets UP, query trả mẫu mới, ảnh dashboard/CPU/queue/pods |
| A1.10 | Hân | Hướng dẫn dựng/sử dụng | Đạt một phần | `docs/handover.md:39`; `infrastructure/kubernetes/README.md:40` | Có hướng dẫn Linux/Codespaces; Windows CRLF chưa được bảo vệ | Chốt Linux/WSL2 + checkout LF; danh sách công cụ, versions, bước xác minh |
| A2.1 | Đại | Nhận job, chấm, trả kết quả | Đạt một phần | `grading-worker/src/cloudjudge_worker/consumer.py:151`; `audit/logs/queue-grader-smoke-lf.log:1` | Sum Python thật đã qua queue; chưa full API/DB/cụm | E2E trên gVisor cả C/C++/Python, kèm submission_id và kết quả DB |
| A2.2 | Đại | Compile/checker/verdict | Đạt một phần | `grading-worker/src/cloudjudge_worker/grader.py:50`; `grading-worker/src/cloudjudge_worker/grader.py:128`; `audit/logs/sandbox-benign-three-languages.log:1` | C/C++/Python accepted/compile_error và Python WA chạy thật trên runc | Còn RE/TLE/MLE/OLE và xác minh lại trên gVisor đích |
| A2.3 | Đại | CPU/wall/RAM/process/output | Chưa xác minh | `grading-worker/src/cloudjudge_worker/sandbox.py:29`; `grading-worker/src/cloudjudge_worker/grader.py:223`; `grading-worker/tests/test_security.py:125` | Có giới hạn thật trong lệnh; chưa chứng minh an toàn dưới tải ở gVisor | Bộ thử hữu hạn trên cụm cô lập, lưu rlimit/RSS/cleanup và sai số |
| A2.4 | Đại | Cô lập secret/mạng/file | Chưa xác minh | `infrastructure/kubernetes/base/worker/deployment.yaml:50`; `grading-worker/src/cloudjudge_worker/sandbox.py:115` | Sandbox nằm cùng container worker; phải tin vào Isolate, không chỉ NP | Kiểm tra env/proc/file/localhost/Redis không đọc được từ mã nộp |
| A2.5 | Đại | ACK/NACK/retry/dead/reaper | Đạt một phần | `grading-worker/src/cloudjudge_worker/consumer.py:177`; `grading-worker/src/cloudjudge_worker/reaper.py:60`; `audit/logs/fault-probes.log:1` | Đường bình thường và TTL recovery qua; còn cửa sổ kẹt job | Khắc phục/kiểm chứng nhận job nguyên tử + reaper khi scale 0 |
| A2.6 | Đại, phối hợp Công | Job trùng/idempotency | Đạt một phần | `backend/src/services/result-consumer.ts:133`; `grading-worker/tests/test_consumer.py:245` | Backend ghi lần đầu; không bảo đảm mọi lần chấm cùng verdict | Test duplicate song song, đúng attempt, kết quả ổn định dưới tải |
| A2.7 | Đại | Graceful shutdown, cleanup | Đạt một phần | `grading-worker/src/cloudjudge_worker/main.py:99`; `grading-worker/src/cloudjudge_worker/sandbox.py:161`; grace 60s tại `infrastructure/kubernetes/base/worker/deployment.yaml:47` | Có stop nhận bài mới và cleanup; job dài có thể vượt grace | Kill/restart có kiểm soát lúc compile/test cuối, không kẹt queue/process |
| A2.8 | Đại | Dockerfile build/run/image/cold start | Đạt một phần | `grading-worker/Dockerfile:23`; `grading-worker/README.md:52`; `audit/logs/worker-entrypoint-original.log:1` | Build qua nhưng entrypoint checkout CRLF không chạy nguyên trạng | LF reproducible build; runtime smoke; đo size/cold start cùng digest |
| A2.9 | Đại | Bằng chứng sandbox/tài liệu tích hợp | Đạt một phần | `grading-worker/README.md:35`; `docs/worker-contract.md:19`; `research/spike-gvisor-isolate.md:1` | Có hợp đồng rõ và test; chưa có log bảo mật đầy đủ trong phiên | Log pytest gVisor không skip + tài nguyên/cấu hình/commit, không chỉ README |
| HĐ.1 | Đại/Hân/Công theo lớp thành phần | API → queue → kết quả | Đạt một phần | `backend/src/routes/submissions.ts:170`; `backend/src/services/outbox-relay.ts:41`; `backend/src/services/result-consumer.ts:127` | Có triển khai API thật, không phải thiết kế trống | Cần E2E full stack trên cụm; chưa chạy API test trong phiên |
| HĐ.2 | Công | Bộ đề, frontend, k6/QA | Đạt một phần | `problems/sample-sum/problem.yaml:1`; `docs/handover.md:109`; `audit/logs/static-checks.log:1` | Có 1 đề với 3 cặp test, chưa 30; không quy lỗi cho Hân/Đại | Công có thể làm ngay theo contract/format hiện có |

### Bảng lớp bằng chứng rút gọn

| Nhóm | TL | Code | Test trong repo | Đã chạy phiên này | DL/thực nghiệm |
|---|---|---|---|---|---|
| A1 K8s/NP/HPA/KEDA | Có README + handover | Có YAML/scripts | HPA load script, policy fixtures; chưa có bộ switch HPA worker | Render/YAML, không live cluster | Có logs/tables lịch sử và samples k6; không thay thế tái kiểm tra hiện tại |
| A1 Redis | Có contract | ACL + AOF/PVC | `test_consumer_redis.py` | 4 ca Redis thật; grader mock trong 4 ca | Có log phiên này; chưa test reboot/PVC |
| A1 monitoring | Có README | PodMonitors/dashboard/exporter | `test_dashboard.py`, `test_metrics.py` | Test dashboard/metrics qua; render qua | README mô tả lịch sử; không có live scrape phiên này |
| A2 worker | Có README/research/contract | Consumer/Grader/Isolate | unit + Redis + sandbox/security | 115 unit/checks qua, 4 Redis qua, 1 sum queue Python thật, 7 benign sandbox qua; fault probes | Có log độc lập; chưa số đo cold start/size mới |
| A2 sandbox security | Có nghiên cứu | rlimit + Isolate + gVisor manifest | 17 test security, 17 sandbox integration | Unit bỏ qua; lượt riêng chạy 7/17 sandbox integration và bỏ chọn 10 ca còn lại; 17 security chưa chạy | Không có chứng cứ runtime gVisor mới |

## 5. Phát hiện, ảnh hưởng và nghiệm thu

Ưu tiên: **P0** phải xử lý trước khi nhận mã không tin cậy/dùng người thật vì có thể phá cô lập hoặc chấm sai; **P1** chặn bàn giao tin cậy hoặc tính hợp lệ thí nghiệm; **P2** cải thiện vận hành/tài liệu sau khi luồng cơ bản ổn. Ưu tiên công việc không phải phán xét cá nhân. Mức nghiêm trọng dưới đây tách khỏi ưu tiên; giả thuyết chưa chạy ghi rõ.

### F01 — Cao/P1: Build qua nhưng checkout CRLF không chạy được nguyên trạng

Điều kiện: Windows với `core.autocrlf=true`, repo không có `.gitattributes` ràng buộc LF. Script entrypoint và isolate.cf bị chuyển CRLF. `grading-worker/Dockerfile:49` copy script nguyên trạng; `grading-worker/Dockerfile:48` copy config. Test target bỏ ENTRYPOINT (`grading-worker/Dockerfile:78`) nên pytest qua không phát hiện lỗi runtime.

Bằng chứng thực chạy: `audit/logs/worker-entrypoint-original.log:1` exit **255**, `exec /usr/local/bin/worker-entrypoint: no such file or directory`; `audit/logs/queue-grader-smoke.log:1` nhận **system_error**, `Error in config file, line 7: Invalid number`. Đếm bytes: `audit/logs/static-checks.log:1` — entrypoint 12 CRLF, isolate.cf 9 CRLF, Git blob đều LF. Redis chạy script CRLF ở lượt đầu dừng; sau lấy Git blob LF trong audit thì 4 test Redis qua. Đây là lỗi **tái lập/đóng gói do checkout**, không chứng minh bản Linux của nhóm lỗi tương tự.

Đề xuất bàn giao: quy định LF cho shell/config bằng Git attributes; CI chạy runtime entrypoint và sandbox self-test. Nghiệm thu: clone mới Windows/Linux, build nguyên trạng, khởi động đúng chế độ và nhận bài sum. **Phiên này không sửa nguồn**, chỉ mount bản Git LF trong audit để tách nguyên nhân.

### F02 — Cao/P1: Cửa sổ kẹt job giữa nhận job và ghi inflight

`grading-worker/src/cloudjudge_worker/consumer.py:85`: BLMOVE trước, LPUSH inflight tại dòng 90, `_dirty=True` tại dòng 91. Nếu Redis lỗi ở LPUSH, job đã chuyển processing nhưng `_dirty` vẫn false. Lượt poll tiếp không `requeue_own()`. Reaper của chính worker bỏ qua list của mình (`grading-worker/src/cloudjudge_worker/reaper.py:68`). Nếu worker sau đó chết khi pending/inflight đều trống, KEDA có thể về 0 và không còn worker chạy reaper; cần worker khác/bài mới/tác động vận hành để hồi phục.

Đã tái hiện **bằng fault injection FakeRedis**, không phải kill Pod thật: `audit/logs/fault-probes.log:1`, `pending=0, processing=1, inflight=0, dirty=false`, next poll không nhận bài. Redis BLMOVE đơn lẻ là nguyên tử nhưng toàn chuỗi nhận+dấu không nguyên tử.

Đề xuất: thiết kế claim+tracking an toàn (transaction/Lua phù hợp ACL), đánh dấu cần phục hồi trước vùng lỗi, bổ sung reaper hoạt động độc lập với scale về 0 hoặc nguồn kích hoạt dựa processing. Nghiệm thu: chèn lỗi sau từng Redis command; worker sống, restart và last-worker chết đều không bỏ quên job; có test thật trên queue và cluster. Không khẳng định job bị xóa: trong ca này job **còn trong processing nhưng kẹt**.

### F03 — Cao/P0 trước dùng thật: Dữ liệu đã lưu cho thấy verdict sai khi tăng worker

Tại `load-tests/results/20261206T155050Z-submit-burst-keda5-r1/summary.json`, metric `cj_verdict_mismatch` có `passes=2`, `fails=58`, `value=0.033333...`; `passes` ở Rate này là **2 lần điều kiện mismatch=true**, không phải 2 bài đúng. `load-tests/results/20261206T155050Z-submit-burst-keda5-r1/db-stats.txt:3` ghi 60/60 hoàn tất, 5 worker, makespan 160,5s; `load-tests/README.md:89` nhận diện 2 bài đúng thành TLE trên 2 vCPU. Config mặc định vẫn max=5 (`infrastructure/kubernetes/base/worker/keda.yaml:23`). Các retry TLE không bảo đảm hết sai lệch (`grading-worker/src/cloudjudge_worker/grader.py:10`).

Đây là **dữ liệu lịch sử trong repo, không phải tải chạy lại trong phiên**. Có đủ căn cứ yêu cầu chốt tài nguyên trước nghiệm thu; chưa đủ để kết luận mọi node/max=5 đều chấm sai. Hân chốt capacity/autoscaling, Đại xác minh CPU accounting/verdict, Công tổ chức QA tải. Nghiệm thu: đối chiếu cùng corpus với một worker không tải; 0 mismatch/false TLE ở cấu hình công bố, ≥5 lượt/tổ hợp như đề cương, lưu raw/config/commit.

### F04 — Cao/P1: Chưa có HPA CPU worker để so sánh với KEDA

Tìm toàn bộ manifests/render: chỉ một HPA, target Backend; KEDA target grading-worker. `load-tests/compare-workers.sh:48` chỉ có fixed1/keda2/keda5. Vì hai controller điều khiển hai Deployment khác nhau nên **hiện không có xung đột HPA/KEDA trên cùng target**. Thiếu chế độ HPA worker và switch không thể lấy kết quả Backend HPA làm bằng chứng thay thế.

Nghiệm thu: bộ manifest/mode riêng fixed, CPU-HPA-worker, queue-KEDA, min=1/max giống nhau, chu kỳ đo công bố; chuyển mode xóa/tạm dừng controller cũ an toàn, không cùng điều khiển worker. Hân phụ trách hạ tầng; tiêu chí nghiên cứu mới cần nhóm thống nhất.

### F05 — Trung bình/P1: Nội dung mã nguồn sai schema có thể lọt vào log

`grading-worker/src/cloudjudge_worker/contracts.py:39` đưa nguyên `jsonschema` error.message vào exception; Consumer log `str(exc)[:300]` (`grading-worker/src/cloudjudge_worker/consumer.py:126`). Với source_code quá dài, error.message chứa repr của source, cắt 300 ký tự vẫn lộ phần đầu. Đã xác nhận bằng canary giả trong `audit/logs/fault-probes.log:1`; không dùng secret/dữ liệu người dùng thật. Bằng chứng kiểm tra cấu trúc lỗi, không đưa mã nguồn vào log audit.

Đề xuất chỉ log field path, validator và mã lỗi an toàn. Nghiệm thu kiểm tra canary trong source/input/expected_output/unknown field không xuất hiện log, kể cả khi exception/truncate.

### F06 — Trung bình/P1: Độ bền và graceful shutdown còn điều kiện

- BLMOVE/processing/ACK sau completed bảo vệ trước worker chết trên đường bình thường; bốn test Redis thật gồm TTL reaper và restart cùng worker ID nhưng dùng `outcome_ok` giả (`grading-worker/tests/test_consumer_redis.py:60`, `grading-worker/tests/test_consumer_redis.py:83`). Chưa chứng minh Pod bị kill thật + job đang compile + scale 0.
- Redis `appendfsync everysec` có cửa sổ mất dữ liệu khi server/host crash (`infrastructure/kubernetes/base/redis/redis.conf:7`). Outbox đánh published sau LPUSH, chưa chờ durable fsync; không được quảng bá “không mất bài trong mọi sự cố”. Cần quy định RPO/reconcile/replay và kiểm tra riêng. Chưa thực hiện crash Redis.
- `grade()` chuyển SandboxError thành outcome `system_error`, Consumer gửi completed và ACK, **không retry lỗi sandbox này**; retry 3 lần áp dụng exception thoát ra ngoài grade (`grading-worker/src/cloudjudge_worker/grader.py:156`, `grading-worker/src/cloudjudge_worker/consumer.py:157`). Cần thống nhất lỗi hạ tầng tạm thời nào retry, lỗi nào kết thúc.
- Grace Pod 60s; riêng compile wall có thể 60s mỗi lần và chạy lại, chưa kể tối đa 100 test (`grading-worker/src/cloudjudge_worker/grader.py:84`). SIGTERM chỉ đặt stop để xong job hiện tại. Job hợp lệ có thể vượt grace; cần recovery hoạt động sau SIGKILL, không mặc định graceful luôn chấm xong.

### F07 — Trung bình/P1 nghiệm thu bảo mật: Không đồng nhất “có giới hạn” với “đã chứng minh cô lập”

Triển khai là **một container worker privileged trong Pod gVisor**, không runner sidecar riêng (`infrastructure/kubernetes/base/worker/deployment.yaml:51`). Worker có Redis credential qua envFrom, không có token SA, không có khóa giải mã danh tính trong luồng hiện tại. Isolate là ranh giới chính giữa bài nộp và worker; gVisor bảo vệ host. Không coi NetworkPolicy tách được container cùng Pod hay localhost.

CPU/wall, RLIMIT_AS (memory_limit + 256Mi headroom), process=1, file size limit có trong code; MLE dựa RSS sau chạy, không phải cgroup riêng giới hạn chính xác per-test (`grading-worker/src/cloudjudge_worker/grader.py:220`). Compile cho 64 processes/1Gi address space. Pod limit memory=1Gi; tmpfs cũng dùng memory. Cần kiểm tra nguồn bộ nhớ/CPU thực, OOM worker, child cleanup, secret/env/proc/network/localhost trên **đúng gVisor version**. Phiên này chấm sum và 7 ca accepted/compile_error/WA vô hại, không có bằng chứng cho toàn bộ giới hạn/17 ca security. Không kết luận sandbox an toàn tuyệt đối.

### F08 — Thấp/P2: Tài liệu và phép đo chưa đồng nhất

`README.md:85`/`README.md:122` vẫn nói worker chế độ khung/chưa bật, trong khi manifest bật true; `infrastructure/README.md:6` nói trừ monitoring dù thư mục monitoring đã có. `infrastructure/kubernetes/scripts/deploy.sh:38` gợi ý HTTP trong khi Ingress có ssl-redirect. `package.json:19` dùng gán biến môi trường kiểu POSIX nên lệnh db:setup đó không chạy trực tiếp trong PowerShell. Cần chỉ rõ môi trường Bash/Linux/WSL2 và một nguồn hướng dẫn chính.

Grafana replicas=0 mặc định; bật qua profile tạm tắt Gatekeeper (`monitoring/README.md:31`). Đây là đánh đổi RAM đã mô tả, không phải không có Grafana; phải ghi rõ thời điểm thu dữ liệu có policy admission đang chạy hay không. Giữ Prometheus tiếp tục scrape không tự chứng minh target UP.

## 6. Các lệnh đã chạy và log

| Lệnh/phép thử | Exit/kết quả | Phân loại | Log |
|---|---|---|---|
| git clone qua sandbox lần đầu | 1, không kết nối github.com:443; retry có quyền mạng thành công 0 | Mạng sandbox, không phải chứng cứ repo riêng tư | Lịch sử tool phiên; remote/revision lưu trong logs |
| git status/revision/remote | 0 với safe.directory per-command | Metadata | `audit/logs/git-revision.log:1`, `audit/logs/git-remote.log:1` |
| pip install --target audit/deps | 1, WinError 10013; không cài được pytest host | Môi trường; đã thay bằng deps trong Docker build thành công | `audit/logs/pip-audit-deps.log:1` |
| docker info ngoài sandbox | 0, linux | Môi trường | `audit/logs/docker-info-authorized.log:1` |
| kubectl config current-context ngoài sandbox | 1, current-context is not set | Môi trường; không có cụm để kiểm chứng | `audit/logs/kubectl-context-authorized.log:1` |
| kubectl kustomize infrastructure/kubernetes/overlays/minikube | 0; 28 tài nguyên, 9 NetworkPolicy, 1 HPA target Backend | Render offline, không apply/schema server/CNI proof | `audit/logs/kustomize.log:1` |
| kubectl kustomize monitoring | 0; 1 ConfigMap + 3 PodMonitor | Render offline, không chứng minh metrics sống | `audit/logs/monitoring-kustomize.log:1` |
| python audit/static_checks.py | 0; schema/examples hợp lệ, parse 30 infrastructure + 3 monitoring + 1 problem YAML | Kiểm tra tĩnh và phân tích dữ liệu cũ | `audit/logs/static-checks.log:1` |
| docker build -f grading-worker/Dockerfile --target test -t cloudjudge-audit-worker:20261207 . | 0; stage runtime/test build thành công | Build thật; không có nghĩa entrypoint chạy | `audit/logs/docker-build-test.log:1` |
| pytest trong container, CJ_SANDBOX_TESTS=0 | 0; **115 qua, 38 bỏ qua** khi mount monitoring read-only | Unit/contracts/metrics/dashboard, không phải sandbox suite | `audit/logs/worker-unit-with-dashboard.log:1` |
| ruff check --no-cache . / ruff format --check --no-cache . | 0 / 0; 37 file đã format | Kiểm tra code | `audit/logs/worker-lint-container.log:1`, `audit/logs/worker-format-container.log:1` |
| tests/test_consumer_redis.py, Redis ACL riêng | 0, **4/4 qua** sau dùng fixture LF | Transport/ACL/recovery thật; grade function mock | `audit/logs/worker-redis-acl.log:1` |
| entrypoint script nguyên trạng trong image | **255** | Lỗi tái lập do CRLF checkout | `audit/logs/worker-entrypoint-original.log:1` |
| sum qua Redis/Consumer/Isolate, isolate.cf CRLF | tool exit **1**, completed system_error | Config parse lỗi; không phải bài sai | `audit/logs/queue-grader-smoke.log:1` |
| sum qua Redis/Consumer/Isolate, Git LF fixture | **0**, accepted 100; 21ms, RSS 8916KiB ở lần ghi log cuối | Một phép đo smoke, không benchmark; runc, chưa API/DB/gVisor | `audit/logs/queue-grader-smoke-lf.log:1` |
| pytest sandbox integration -k "accepted or compile_error or wrong_answer" | **0**, 7 passed, 10 deselected, 1,52s | Compiler/checker thật C/C++/Python; runc, không network, cấu hình Git LF; không suite security | `audit/logs/sandbox-benign-three-languages.log:1` |
| python /audit/fault_probes.py trong image | 0, xác nhận hai ca nghi vấn | FakeRedis fault injection + validation canary giả | `audit/logs/fault-probes.log:1` |
| docker rm/network rm môi trường audit | 0 / 0 | Cleanup riêng, không xóa dữ liệu thật | `audit/logs/audit-redis-cleanup.log:1`, `audit/logs/audit-network-cleanup.log:1` |

Số test unit suy ra từ ký hiệu progress do pyproject có `-q` và command thêm `-q`, nên pytest không in summary số lượng. `static_checks.py` đếm ra 115 dấu pass/38 skip. Lượt không mount monitoring đầu tiên có thêm 3 test dashboard bị skip, không cộng hai lượt thành số ca độc lập. Bốn ca Redis và bảy ca sandbox vô hại chạy riêng thay các ca bị skip tương ứng; 10 ca sandbox integration còn lại cùng 17 ca security chưa chạy, không diễn giải thành toàn bộ suite sandbox đã chạy.

Runner cũ `run_checks.py environment` từng dừng khi in Unicode CP1252 **sau khi đã ghi log monitoring**, trước lệnh version cuối; đã sửa encoding trong **audit runner**. `static_checks.py` chạy lại render độc lập thành công. Không có build/test Backend, migration/PostgreSQL smoke, full API E2E hoặc live autoscaling nào đã chạy trong phiên. Không có khẳng định CI hiện xanh chỉ dựa vào khai báo workflow.

Tái lập các kiểm tra đã làm: tại PowerShell ở repo, build image bằng lệnh trên; chạy `python audit/docker_checks.py` khi có quyền Docker, rồi `python audit/static_checks.py` (host cần PyYAML/jsonschema). `docker_checks.py` tự sinh mật khẩu và cleanup, lấy Git blob LF vào audit, chạy sample thật qua phương thức `poll_once`; **không chạy vòng worker daemon gVisor**. Harness log từng lệnh/exit; exit 0 của harness không thay thế đọc exit_code từng phép thử. Không chạy lại toàn bộ benchmark chỉ để tạo thêm số liệu.

## 7. Thực nghiệm RQ1–RQ4 và NCKH mở rộng (tách khỏi bàn giao Hân/Đại)

| Hạng mục | Hiện diện/bằng chứng | Đánh giá và phần thiếu |
|---|---|---|
| RQ1/RQ2 fixed/HPA/KEDA | Script fixed1/keda2/keda5; 9 thư mục kết quả, gồm browse/steady/burst; `load-tests/compare-workers.sh:5` | **Đạt một phần**: có dữ liệu gốc dạng summary/samples/conditions/db-stats; chưa chế độ HPA worker, chưa ≥5 lần/tổ hợp, chưa corpus/seed cố định đầy đủ |
| Tải đều 300/10 phút | `load-tests/results/20261206T152559Z-submit/conditions.txt:3`, `load-tests/results/20261206T152559Z-submit/db-stats.txt:3` | Dữ liệu repo: **301/301**, commit f0b62f0, p95 end-to-end 25,448s, 0 mismatch. Có chênh 301 so với mục tiêu đúng 300; không tự gọi đúng 300. Chưa chạy lại ở SHA đang audit |
| Tải dồn 60/8 phút +240/2 phút | `load-tests/submit-burst.js` và README chỉ mô tả 60 gần cùng lúc (`load-tests/README.md:10`) | **Chưa có** kịch bản đúng phân bố cuối kỳ trong scripts hiện có; 60-job burst không tương đương |
| So sánh có kiểm soát | `load-tests/README.md:83`, `load-tests/results/*/conditions.txt` | Có min1 cho nhóm so sánh; max khác nhau là chủ ý sweep 1/2/5, chưa thiết kế HPA vs KEDA matched resources. Máy phát tải cùng node, thiếu baseline không tải đối chiếu toàn corpus; dữ liệu cũ có lỗi, không loại lỗi khỏi báo cáo |
| p50/p95, queue peak, scaling time, pod-phút, mismatch/false TLE/system error | samples/summary + `load-tests/run.sh:58` | Có timestamp, pending/replicas samples, latency/mismatch. Chưa script phân tích RQ đầy đủ, định nghĩa “đủ worker”, pod-phút, false TLE theo baseline. Sampler dừng khi k6 kết thúc (`load-tests/run.sh:79`), không chờ worker về min, nên thiếu đuôi scale-down |
| B1 kiến trúc đề cương | BLMOVE+reaper có code/test; worker Pod một container, không runner sidecar (`infrastructure/kubernetes/base/worker/deployment.yaml:51`) | **Đạt một phần**: kiến trúc khác đề cương, không tự coi tương đương. Secrets worker nằm cùng container ngoài Isolate. NetworkPolicy cấp Pod không tách localhost |
| B3 thư viện mã hóa | Vault infra/Transit policy + test scripts có (`infrastructure/kubernetes/scripts/setup-vault.sh:126`); Backend giữ source_code rõ (`backend/src/routes/submissions.ts:164`) | **Đạt một phần ở hạ tầng Vault**; chưa tìm thấy thư viện AES field envelope DEK/KEK theo lớp, interface KMS, blind HMAC index/AAD/rotation reconciliation/crypto-shred trong phạm vi repo. Transit key chung không đủ chứng minh thư viện theo đề cương |
| B4/RQ3 | Không tìm thấy script/data so sánh off/cache/no-cache trong tracked inventory | **Chưa có trong repository**; chưa có tích hợp encryption để đo; không coi chưa chạy AWS là thiếu toàn bộ mã hóa |
| B5/RQ4 | Gatekeeper templates/constraints/test fixtures và scripts có; CI render/build/lint/test (`.github/workflows/ci.yml:110`) | **Đạt một phần**: không tìm thấy OPA kiểm tra schema/TLS/Vault trong CI hoặc số liệu seeded misconfig/RQ4. Gatekeeper requirememorylimit chỉ kiểm tra memory, không đủ kết luận giới hạn CPU mọi container (`infrastructure/kubernetes/policies/templates.yaml:28`). Chưa chạy admission trên cluster trong phiên |
| Đối chiếu Luật 91/2025/QH15, NĐ356/2025/NĐ-CP; consent, dùng thử lớp, survey, báo cáo/bài báo/slide | Tìm tên và nội dung trong docs/research/backend/infra + tracked inventory | **Chưa tìm thấy trong phạm vi repository** các sản phẩm hoàn chỉnh/bằng chứng lớp theo yêu cầu. Không khẳng định nhóm chưa làm ngoài repo; không xác minh điều khoản pháp luật trong đợt tập trung bàn giao này, không tuyên bố chứng nhận tuân thủ |

Các việc NCKH mới trong bảng trên đều **cần thống nhất người phụ trách**. Các mô tả giao việc cũ trong docs không thay thế điều chỉnh trách nhiệm của người dùng trong phiên này. Không tự giao thư viện mã hóa/Vault/OPA/RQ mới cho Công, Hân hoặc Đại.

## 8. Việc Công có thể làm, phần bị chặn và backlog bàn giao

| Ưu tiên | Việc | File/thành phần | Phụ trách | Phụ thuộc / tiêu chí nghiệm thu |
|---|---|---|---|---|
| P0 | Chốt cấu hình không làm lệch verdict dưới tải | worker grader + KEDA/capacity | Hân/Đại phối hợp, Công QA | Baseline cùng corpus; 0 mismatch/false TLE; lưu raw/config/commit, không chỉ retry che triệu chứng |
| P1 | Bàn giao môi trường dựng lại được từ checkout LF | Dockerfile/scripts/config/handover | Hân/Đại theo thành phần | Clone sạch Windows/Linux; entrypoint chạy, Isolate self-test, Redis Ready; không cần audit workaround |
| P1 | Loại cửa sổ claim/inflight và chứng minh last-worker recovery | consumer/reaper/KEDA | Đại, Hân phối hợp scaler | Fault injection mọi điểm, kill thực trong cụm test, không kẹt job khi scale0 |
| P1 | Chế độ CPU-HPA-worker và switch 3 chế độ | infrastructure/kubernetes, compare-workers | Hân; thiết kế đo Công/nhóm chốt | min=1, max/resources/sampling tương đương, không hai controllers cùng target |
| P1 | E2E cả 3 ngôn ngữ trên gVisor | worker/API/Redis/Postgres/Ingress | Đại/Hân bàn giao thành phần; Công xác nhận API | submission_id khớp DB/outbox/job/results/API, log không lộ source/secrets |
| P1 | Bộ bằng chứng sandbox đúng runtime đích | security/integration tests + research | Đại | Giới hạn CPU/RAM/wall/process/output; network/env/file/proc/localhost; cleanup sau timeout/restart; log không skip |
| P1 | Chặn source vào log, phân loại retry infrastructure | contracts.py/consumer.py/grader.py | Đại; Công phối hợp contract trạng thái | Canary không xuất log, policy retry/system_error có tài liệu/test |
| P1 | Bằng chứng NetworkPolicy và metrics sống | network policies, monitoring | Hân | Calico, DNS/Redis allow; DB/Internet deny; Prometheus targets UP, query trả mẫu mới |
| P1 | Bắt đầu frontend theo API đã có | frontend/lib/api.ts + routes | Công | Auth, xem đề, submit202, polling, terminal verdict và lỗi429/413; không phụ thuộc HPA-worker |
| P1 | Bổ sung bộ đề thực | problems/ + import | Công | ≥30 bài duy nhất có statement/tests, lời giải chuẩn qua worker; không tính placeholder |
| P1 | Định nghĩa corpus/seed/repeats/đo tới scale-down | load-tests/analysis | Công; tham số môi trường thống nhất Hân/Đại | 2 profile đúng đề cương; ≥5 lượt/tổ hợp, timestamp/config/digest và raw; không tải lên hệ đang phục vụ người dùng |
| P2 | Sửa tài liệu mâu thuẫn, dẫn nguồn hướng dẫn chính | README/handover/monitoring | Nhóm theo file | Không nói worker chưa bật khi manifest true; nêu Grafana profile và Linux prerequisites |
| P2 | Đo image size/cold start lại cùng digest | worker runtime image | Đại | Có cách tính cold start từ lúc nào đến lúc nào, môi trường/tài nguyên/lặp, không dùng 450MB/3,5s cũ như số đo mới |
| P1/P2 sau chốt phạm vi | Library mã hóa, RQ3/RQ4, pháp lý/ethics/sản phẩm nghiên cứu | NCKH mở rộng | **Cần thống nhất người phụ trách** | Tiêu chí riêng đề cương, không gán trách nhiệm từ ảnh thiếu phân công |

**Công không bị chặn hoàn toàn:** có thể triển khai UI, quản lý payload HTTP, hiển thị errors/verdicts/timestamps và soạn đề độc lập theo code. Với phát triển DB/API local cần PostgreSQL/Redis riêng và Node phù hợp; hướng dẫn Bash có ở `docs/handover.md:23`. Có thể dùng mock ở tầng UI để phát triển, nhưng phải ghi rõ mock, không dùng làm bằng chứng nghiệm thu worker.

**Công đang bị chặn theo công việc:**

1. So sánh **HPA worker với KEDA**: thiếu mode HPA worker (F04); đây là thiếu thành phần cần Hân bàn giao.
2. Dựng và chạy đúng nguyên trạng trên **Windows checkout hiện tại**: lỗi CRLF entrypoint/isolate config (F01); cần bản hướng dẫn/checkouts/images đã kiểm chứng, không phải thiếu API.
3. Công bố worker chấm đúng dưới tải/cô lập an toàn: cần Đại/Hân bàn giao log gVisor, cấu hình capacity và khắc phục/kiểm chứng F02/F03/F07. Một sum runc không đủ.
4. Xác nhận cluster/NP/monitoring sống trong **phiên audit**: thiếu Kubernetes context/môi trường cụm test; đây là hạn chế môi trường của phiên, **không quy thành lỗi triển khai của Hân**. Có thể bàn giao qua cụm riêng hoặc log tái lập đầy đủ.
5. Demo frontend 30 đề/khảo sát hoàn chỉnh: đây là phần Công/nhóm còn phát triển hoặc cung cấp bằng chứng; **không là bằng chứng hai bạn chưa hoàn thiện**.

## 9. Hồ sơ cần hai bạn bàn giao và bằng chứng nghiệm thu

**Hân:** bộ mode fixed/HPA-worker/KEDA, cấu hình min/max/requests/limits và metrics-server; hướng dẫn cluster mới với version/CNI/runtime rõ; thao tác truy cập Ingress HTTPS/CA; cách tạo Secret tại chỗ không gửi mật khẩu; kết quả PVC/restart PostgreSQL/Redis và RPO; log CNI/NP allow-deny có timestamp; KEDA authentication/trigger/replica timeline; Prometheus targets/query và dashboard thật. Những YAML/hướng dẫn đã có thì bổ sung log/version và sửa điểm mơ hồ, không yêu cầu viết lại toàn bộ.

**Đại:** runtime image digest build/runnable từ checkout quy định; sample cả C/C++/Python theo contract1.0, log queue→compile→test→completed; log pytest gVisor + thông số thực thi/mount/runtime; kiểm tra hữu hạn các giới hạn và isolation, không chạy payload nguy hiểm trên host; crash/retry/duplicate/shutdown ở điểm chèn lỗi; chính sách system_error và retry; đo size/cold-start; kết quả khắc phục kiểm chứng claim/inflight, source logging và false TLE. Không gửi Redis credentials/mã nguồn riêng của sinh viên.

**Công/nhóm:** corpus lời giải chuẩn và sai dự kiến, đề/tests có version, run_id/seed/commit/config/digest, điều kiện tài nguyên và bộ phân tích p50/p95/peak queue/scaling time/pod-phút/mismatch/false TLE/system error; raw timeline tới queue hết và về min; thử lớp/consent/survey ẩn danh nếu thuộc giai đoạn tiếp theo. Tách báo cáo học phần khỏi các sản phẩm NCKH mở rộng chưa phân công.

Tệp phụ trợ: `audit/CHECKLIST.csv` để theo dõi từng lớp bằng chứng; `audit/logs/` lưu kết quả lệnh đã che mật khẩu; `audit/queue_smoke.py`, `audit/fault_probes.py`, `audit/docker_checks.py`, `audit/static_checks.py` là công cụ audit độc lập. Các fixture LF là bản Git blob phục vụ tách nguyên nhân, không phải bản sửa ứng dụng. Báo cáo đánh giá sản phẩm tại SHA nêu trên, không chứng minh sản phẩm đã hoàn thiện ở mọi môi trường hoặc toàn bộ đề cương NCKH.
