# Rust result consumer: lát cắt thử nghiệm, chưa thay Backend chính

Quyết định: giữ Backend Node làm chính. Lát cắt Rust chỉ nhận GradingEvent từ Redis và ghi PostgreSQL;
không viết lại worker hoặc bỏ auth/ownership/rate limit. API vẫn là Node. Bật thử bằng
RESULT_CONSUMER_ENABLED=false ở Node và một Rust consumer có BACKEND_INSTANCE_ID duy nhất;
Node ResultReaper vẫn chạy để thu hồi processing của consumer chết. Rollback: dừng Rust, bật lại
RESULT_CONSUMER_ENABLED=true; chờ heartbeat Rust hết hạn và Node reaper đưa kết quả còn sót về queue.
Không đổi schema DB/queue, không cần migration dữ liệu; không chạy hai consumer cùng instance ID.

## Build và tái lập

```text
docker build -f backend/Dockerfile -t cloudjudge-api:remediation .
docker build -f grading-worker/Dockerfile --target runtime -t cloudjudge-worker:remediation .
docker build -f experiments/rust-results/Dockerfile -t cloudjudge-rust-results:pilot .
python tools/verify_system.py --result-mode node
python tools/verify_system.py --result-mode rust
```

Docker Rust dùng Rust1.93, Cargo.lock, pinned Tokio1.47.1/SQLx0.8.6/redis0.32.7/jsonschema0.33.0;
fmt/test/clippy -D warnings/release build đã đạt. Pool5, acquire/statement timeout5s, Redis connect/response
5s, BLMOVE2s, SIGTERM/INT stop, heartbeat30s và ACK sau transaction. Validation schema2020-12 bật format.
Lỗi schema/log không in payload; narrowing integer có kiểm tra, query parameterized, không unwrap/expect
lỗi request. Đây là executable Linux, không HTTP service Axum: scope không cần framework HTTP.

Mỗi mode tạo DB/Redis/network/container riêng, không host port, mật khẩu ngẫu nhiên và tự dọn. Worker
privileged runc chỉ chạy sample vô hại với outer resource limits; không chứng minh sandbox an toàn.

## Pilot đã chạy (dữ liệu pilot/node.json và pilot/rust.json)

Cả hai: API auth/ownership (401/404 truy cập chéo), Python/C/C++ accepted, Python WA, C CE, 5/5 correlation
submission_id/job_id/attempt/outbox, 100 started event gửi sau completed đều ACK/giữ terminal status.
Backend integration test Node kiểm tra duplicate/attempt cũ; Rust chưa có cùng toàn bộ fault/parity matrix.
Không coi 5 ca E2E là parity đầy đủ tính năng Backend.

| Pilot | Node chính | Node HTTP + Rust results |
|---|---:|---:|
| Tổng budget API/consumer | 1CPU/512MiB | Node0,5CPU/256MiB + Rust0,5CPU/256MiB |
| HTTP đọc: p95(ms) | 49,04 | 99,28 |
| HTTP đọc: requests/s | 127,09 | 75,52 |
| Lỗi HTTP/100 requests | 0 | 0 |
| ACK p95 upper bound(ms), polling5ms | 7,35 | 7,73 |

Một lượt mỗi mode, warmup20 HTTP, đo100 HTTP/concurrency4 và100 duplicate deliveries tuần tự. Build/cluster
có thể gây nhiễu hệ host; không dùng làm kết luận tốc độ Rust. HTTP vẫn Node nên không phải benchmark
Rust HTTP. ACK gồm client/network/Redis/polling, không phải latency thuần SQL. Cold start trong raw là
thời gian từ docker run đến quan sát heartbeat bằng docker exec, upper bound gồm probe; Node khoảng
11,68s/13,14s, Rust1,28s, không cùng scope chức năng nên không so sánh trực tiếp.
Image size/digest trong JSON; docker stats sau tải là snapshot lúc rảnh, chưa CPU/RAM peak/time-series.
Source hash được ghi cùng commit nền cb06fad và tracked_dirty=true: phép đo có thay đổi chưa commit,
không gán số liệu giả cho commit sạch. Muốn kết luận cần nhiều lượt xen kẽ, commit sạch, cùng corpus,
full parity/fault matrix, thu CPU/RAM suốt tải và benchmark riêng result consumer/submit/DB.

Để chuyển thật: còn crash/retry/reaper/parity cùng contract tests cho mọi event, overflow/permanent DB errors,
Redis ACL/timeout/shutdown, telemetry/tracing metrics và security review. Không triển khai pilot trong manifest
production; không bỏ Node hoặc tuyên bố Rust sửa false TLE.

Nguồn chính thức theo phiên bản kiểm tra08/12/2026:
https://docs.rs/redis/0.32.7/redis/struct.Client.html
https://docs.rs/sqlx/0.8.6/sqlx/struct.Transaction.html
https://docs.rs/tokio/1.47.1/tokio/
https://docs.rs/jsonschema/0.33.0/jsonschema/
