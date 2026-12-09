# grading-worker/ — CloudJudge Grading Worker

Python ≥ 3.12. Nhận `GradingJob` từ hàng đợi Redis, chấm trong sandbox, gửi `GradingEvent` về Backend.

Mã bài nộp chỉ chạy trong sandbox **Isolate v2.7 bên trong Pod gVisor** (ADR-04). Mặc định
`WORKER_EXECUTION_ENABLED=false` (chế độ khung: kiểm tra cấu hình rồi thoát 0). Khi bật, Worker tự kiểm tra
sandbox trước — không tạo được box thì thoát 3 và không nhận job. Đã bật trên cụm sau khi tiêu chí 3.3 đạt.

**Bản 08/12:** manifest tách queue worker UID10001 và runner không credential trong cùng Pod gVisor,
giao tiếp `RUNNER_SOCKET=/ipc/grading.sock`. Runner tự test Isolate + `cj-run` trước khi listen;
worker chờ probe tối đa60s rồi mới claim job. Không đặt Redis URL trong runner.
Xem [bàn giao và giới hạn](../docs/remediation-handover.md#4-ranh-giới-sandbox-và-giới-hạn).
Runtime chỉ hỗ trợ một process, không threads/multiprocessing: seccomp guard chặn clone/fork;
compiler chạy Isolate riêng với giới hạn dành cho compiler. Mặc định image vẫn tắt thực thi.

## Lệnh

```bash
python3 -m venv .venv
.venv/bin/pip install -e '.[dev]'
.venv/bin/ruff check . && .venv/bin/ruff format --check .
.venv/bin/pytest
.venv/bin/cloudjudge-worker
```

## Module

| File | Vai trò |
|---|---|
| `config.py` | Đọc & kiểm tra biến môi trường (`WORKER_ID`, `WORKER_PREFETCH`, `WORKER_EXECUTION_ENABLED`, `REDIS_URL`, `REDIS_*` tên khóa, `ISOLATE_BIN`, `WORKER_METRICS_PORT`, `WORKER_METRICS_FIRST_SCRAPE_WAIT_S`, `WORKER_TLE_RERUNS`, `WORKER_RETRY_BACKOFF_S`, `WORKER_RETRY_BACKOFF_MAX_S`, `CONTRACTS_DIR`, `LOG_LEVEL`) |
| `contracts.py` | Kiểm tra message theo `contracts/*.schema.json` (JSON Schema 2020-12, kiểm tra cả `format`) |
| `consumer.py` | Vòng nhận job Redis: `BLMOVE` → `processing:<id>` + dấu `inflight`, đếm `attempts`, gửi `started`/`completed`, ACK; heartbeat; job sai schema → `dead`; lúc khởi động và sau lỗi giữa chừng trả job kẹt của chính mình về `pending` |
| `reaper.py` | Luồng nền mỗi 15 s: Worker nào mất heartbeat thì trả job trong `processing:<id>` của nó về đầu `pending`; dọn dấu `inflight` mồ côi (`docs/worker-contract.md` mục 1.3) |
| `sandbox.py` | Gọi Isolate: tạo/dọn box, giới hạn CPU/wall/bộ nhớ/tiến trình/file, đọc file `meta` |
| `grader.py` | Biên dịch & chạy từng test (mỗi test một box mới), phân loại TLE/MLE/OLE/RE; test bị TLE được chạy lại `WORKER_TLE_RERUNS` lần (mặc định 1, 0..3) — chỉ kết luận TLE khi mọi lần đều TLE (lý do: `research/spike-gvisor-isolate.md`, mục "CPU time trong gVisor") |
| `checker.py` | So output: `exact`, `token`, `float` (sai số tuyệt đối hoặc tương đối) |
| `metrics.py` | Metrics Prometheus tại `:9102/metrics` (`WORKER_METRICS_PORT`, 0 = tắt): job theo verdict, Queue Wait, thời gian chấm, job đã thu hồi — `monitoring/README.md`. Chờ lần scrape đầu tối đa `WORKER_METRICS_FIRST_SCRAPE_WAIT_S` giây (0 = không chờ; trên cụm 15) rồi mới nhận job |
| `verdict.py` | Tổng hợp kết quả từng test → verdict, điểm, thời gian/bộ nhớ lớn nhất |
| `main.py` | Điểm vào `cloudjudge-worker` |
| `entrypoint.sh` | Queue worker; nhánh root giữ cho smoke tương thích cũ |
| `runner.py`, `runner-entrypoint.sh` | Runner không credential, RPC Unix socket tuần tự, Isolate box trên tmpfs |
| `native/no_processes.c` | Guard runtime seccomp fail-closed; compiler không chạy qua guard |

## Test

| Lệnh | Cần gì |
|---|---|
| `.venv/bin/pytest` | Không cần gì; test sandbox và Redis thật tự bỏ qua |
| `python tools/check_gvisor_suite.py` (tại root repo, sau build/load test image vào lab riêng) | 17 ca verdict và 14 kiểm tra hữu hạn. Không chạy cả suite security/fork bomb trên host hoặc runc |
| `REDIS_TEST_WORKER_URL=… REDIS_TEST_BACKEND_URL=… .venv/bin/pytest tests/test_consumer_redis.py` | Redis có ACL `worker`/`backend` (ví dụ `docker-compose.dev.yml`); gồm tiêu chí 3.4: reaper của Worker (user Redis `worker`) thu hồi job của Worker đã chết; Worker khởi động lại tự thu hồi job của mình |

## Docker

```bash
docker build -f grading-worker/Dockerfile --target runtime -t cloudjudge-worker:dev .   # chạy tại gốc repo
docker run --rm cloudjudge-worker:dev   # chế độ khung
```

## Còn lại

- Image runtime 450 MB, cold start ~3,5 s (đo trên minikube 2 CPU, `research/spike-gvisor-isolate.md`); phần còn lại chủ yếu do khởi động Pod gVisor và import `redis`.
