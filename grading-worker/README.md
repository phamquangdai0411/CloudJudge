# grading-worker/ — CloudJudge Grading Worker

Python ≥ 3.12. Nhận `GradingJob` từ hàng đợi Redis, chấm trong sandbox, gửi `GradingEvent` về Backend.

> **Giai đoạn 1 — chế độ khung.** Worker chỉ nạp cấu hình, kiểm tra hợp đồng dữ liệu và **không thực thi mã**. Nếu đặt `WORKER_EXECUTION_ENABLED=true`, Worker từ chối khởi động (exit code 3) cho tới khi sandbox Isolate được hiện thực và kiểm chứng (GĐ3).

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
| `config.py` | Đọc & kiểm tra biến môi trường (`WORKER_ID`, `WORKER_PREFETCH`, `WORKER_EXECUTION_ENABLED`, `CONTRACTS_DIR`, `LOG_LEVEL`) |
| `contracts.py` | Kiểm tra message theo `contracts/*.schema.json` (JSON Schema 2020-12, kiểm tra cả `format`) |
| `verdict.py` | Tổng hợp kết quả từng test → verdict, điểm, thời gian/bộ nhớ lớn nhất |
| `main.py` | Điểm vào `cloudjudge-worker` |

## Docker

```bash
docker build -f grading-worker/Dockerfile -t cloudjudge-worker:dev .   # chạy tại gốc repo
docker run --rm cloudjudge-worker:dev
```

## Kế hoạch GĐ3

- Consumer Redis (`redis-py`): `BLMOVE` sang `processing:<WORKER_ID>`, heartbeat, tối đa 3 lần thử, list `dead` — theo `docs/worker-contract.md` mục 1.
- Sandbox Isolate: biên dịch & chạy C/C++/Python, checker `exact/token/float`.
- Metrics Prometheus: số job, thời gian chấm, phân bố verdict.
