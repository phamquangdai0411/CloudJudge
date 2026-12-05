# grading-worker/ — CloudJudge Grading Worker

Python ≥ 3.12. Nhận `GradingJob` từ hàng đợi Redis, chấm trong sandbox, gửi `GradingEvent` về Backend.

Mã bài nộp chỉ chạy trong sandbox **Isolate v2.7 bên trong Pod gVisor** (ADR-04). Mặc định
`WORKER_EXECUTION_ENABLED=false` (chế độ khung: kiểm tra cấu hình rồi thoát 0). Khi bật, Worker tự kiểm tra
sandbox trước — không tạo được box thì thoát 3 và không nhận job. Đã bật trên cụm sau khi tiêu chí 3.3 đạt.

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
| `config.py` | Đọc & kiểm tra biến môi trường (`WORKER_ID`, `WORKER_PREFETCH`, `WORKER_EXECUTION_ENABLED`, `REDIS_URL`, `REDIS_*` tên khóa, `ISOLATE_BIN`, `WORKER_METRICS_PORT`, `WORKER_TLE_RERUNS`, `CONTRACTS_DIR`, `LOG_LEVEL`) |
| `contracts.py` | Kiểm tra message theo `contracts/*.schema.json` (JSON Schema 2020-12, kiểm tra cả `format`) |
| `consumer.py` | Vòng nhận job Redis: `BLMOVE` → `processing:<id>`, đếm `attempts`, gửi `started`/`completed`, ACK; heartbeat; job sai schema → `dead` |
| `sandbox.py` | Gọi Isolate: tạo/dọn box, giới hạn CPU/wall/bộ nhớ/tiến trình/file, đọc file `meta` |
| `grader.py` | Biên dịch & chạy từng test (mỗi test một box mới), phân loại TLE/MLE/OLE/RE; test bị TLE được chạy lại `WORKER_TLE_RERUNS` lần (mặc định 1, 0..3) — chỉ kết luận TLE khi mọi lần đều TLE (lý do: `research/spike-gvisor-isolate.md`, mục "CPU time trong gVisor") |
| `checker.py` | So output: `exact`, `token`, `float` (sai số tuyệt đối hoặc tương đối) |
| `metrics.py` | Metrics Prometheus tại `:9102/metrics` (`WORKER_METRICS_PORT`, 0 = tắt): job theo verdict, Queue Wait, thời gian chấm — `monitoring/README.md` |
| `verdict.py` | Tổng hợp kết quả từng test → verdict, điểm, thời gian/bộ nhớ lớn nhất |
| `main.py` | Điểm vào `cloudjudge-worker` |
| `entrypoint.sh` | Mount tmpfs cho box Isolate (bắt buộc trong gVisor) rồi chạy Worker |

## Test

| Lệnh | Cần gì |
|---|---|
| `.venv/bin/pytest` | Không cần gì; test sandbox và Redis thật tự bỏ qua |
| `docker build -f grading-worker/Dockerfile --target test -t cloudjudge-worker-test .` rồi chạy trong Pod gVisor (hoặc `docker run --privileged`) | Chạy toàn bộ, gồm test sandbox (`CJ_SANDBOX_TESTS=1`) và 17 test tấn công `tests/test_security.py` |
| `REDIS_TEST_WORKER_URL=… REDIS_TEST_BACKEND_URL=… .venv/bin/pytest tests/test_consumer_redis.py` | Redis có ACL `worker`/`backend` (ví dụ `docker-compose.dev.yml`); gồm tiêu chí 3.4 với reaper tạm `tests/reaper_stub.py` |

## Docker

```bash
docker build -f grading-worker/Dockerfile --target runtime -t cloudjudge-worker:dev .   # chạy tại gốc repo
docker run --rm cloudjudge-worker:dev   # chế độ khung
```

## Còn lại

- Image runtime 450 MB, cold start ~3,5 s (đo trên minikube 2 CPU, `research/spike-gvisor-isolate.md`); phần còn lại chủ yếu do khởi động Pod gVisor và import `redis`.
