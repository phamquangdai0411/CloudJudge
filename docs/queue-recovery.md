# Phục hồi queue — Redis lists, delivery ít nhất một lần

Cập nhật08/12/2026. Giữ payload/schema1.0, không chuyển Streams và không hứa exactly-once.
Backend phải có ít nhất1replica. ResultReaper quét processing:* của worker và results processing mỗi15s
và lúc startup; job không heartbeat về pending bằng LMOVE. Không cần inflight hoặc worker còn sống.
Worker vẫn có reaper riêng. Nếu cả Backend ngừng, thu hồi chờ Backend trở lại.

Worker đặt dirty trước BLMOVE để cả timeout phản hồi BLMOVE và LPUSH inflight lỗi đều requeue_own ở poll sau.
BLMOVE chỉ nguyên tử giữa hai list; không đưa blocking move vào Lua/MULTI rồi coi tracking là nguyên tử.
HeartbeatTTL30s/gia hạn10s; thời gian phục hồi còn phụ thuộc lịch15s,kết nối và Backend. Nhiều reaper dùng
LMOVE; partition/heartbeat hết hạn khi worker vẫn sống có thể chấm trùng. ACK sau publish completed,
Backend ACK sau transaction. Chỉ cập nhật submission queued/running của cùng attempt; không ghi đè terminal
hoặc attempt mới. Payload malformed vào dead; trường lạ/giá trị source/test/credential không đi vào log lỗi.

## Lỗi, shutdown và retry

Runner RPC chuyển system_error hạ tầng thành lỗi transport chung, Consumer NACK và giữ attempts hash;
chấm tối đa3lượt, lượt nhận tiếp theo phát completed system_error và vào dead. Không retry verdict CE/WA/TLE
như lỗi hạ tầng. Attempts Redis đếm delivery, không phải submissions.attempt (phiên bản rejudge).
Nhánh local tương thích không RUNNER_SOCKET vẫn có thể kết thúc system_error ngay từ grader.
Sau lượt thất bại thứ n (n<3) Worker chờ `WORKER_RETRY_BACKOFF_S×2^(n-1)` giây (mặc định 5 s rồi 10 s, tối đa
`WORKER_RETRY_BACKOFF_MAX_S`, jitter ±20%, `0` = tắt) rồi mới NACK; job nằm trong processing của Worker lúc chờ và SIGTERM
cắt ngang thời gian chờ (`docs/worker-contract.md` mục 1.3). Tổng thời gian chờ mặc định chỉ khoảng 15 s: outage runner dài hơn vẫn
làm hết lượt và cần operator xem dead/rejudge; giá trị mặc định chưa được đo trên sự cố thật. Không coi completed system_error là bài chấm đúng.

SIGTERM worker chờ job; runner cũng đợi handler đang chạy nếu còn grace. Pod grace60s ngắn hơn job dài;
khi SIGKILL, processing còn để reaper thu hồi. RPC timeout7500s là timeout transport, không bảo đảm job dài
sống qua grace. Job có100tests/multiple reruns phải tính ngân sách; không dùng replay trong khi job còn chạy.

## Persistence và đối soát sau sự cố

AOF everysec có thể mất đuôi chưa fsync khi Redis/host crash (thường khoảng1s, không phải trần mọi lỗi storage).
PVC không thay backup và một Redis/Postgres replica không có HA. PostgreSQL submissions/outbox là nguồn
đối soát. Khi Redis phục hồi, dừng tạo tải, chờ recovery, kiểm tra queued/running, attempts, processing,
pending và results. Không FLUSHDB, không replay mọi bài đang chạy.

Có CLI operator `backend/dist/cli/queue-replay.js`, **không tự gọi trong API/startup**:
- Mặc định dry-run; chọn tối đa100 outbox grading.job đã published quá7500s, submission còn queued/running,
  cùng attempt. Khóa DB FOR UPDATE SKIP LOCKED khi chọn/reset.
- Apply chỉ đặt published_at=NULL; relay sẽ gửi lại snapshot nguyên gốc với cùng job_id/attempt.
- Không đụng terminal, không phát job_id mới, không sửa source/limits, không reset attempts hash tự động.
- Tuổi7500s chỉ là chốt tối thiểu, **không chứng minh job đã chết**. So timeline/cấu hình dài nhất và queue
  trước; tăng QUEUE_REPLAY_AGE_SECONDS hoặc chưa apply khi còn mơ hồ. Có thể phát trùng, vẫn at-least-once.

Chạy trên DB test đã đối soát, trong container Backend có DATABASE_URL sẵn (không in URL):

```bash
node dist/cli/queue-replay.js
CONFIRM_QUEUE_REPLAY=at-least-once-isolated-test node dist/cli/queue-replay.js --apply
```

Chỉ xuất numeric outbox IDs, không payload/credentials. Xử lý từng batch, chờ relay/queue/DB rồi kiểm tra lại.
Đây là công cụ khôi phục có chủ ý, không là bảo đảm không mất bài khi mất cả DB và backup.

## Bằng chứng và tái lập

- `python tools/verify_worker_runtime.py`: Redis8 ACL thật, fault trước tracking inflight, entrypoint thật,
  sum và graceful stop; bản cuối130pass37skip, không gọi suite sandbox runc là bằng chứng bảo mật.
- `tools/verify_backend.py`: DB test riêng,35tests Backend+4Frontend; reaper không worker/inflight,
  terminal/attempt guard, invalid-event log canary, replay dry-run/apply/currentattempt/terminal/age guard.
  Chỉ chạy runner DB test tự tạo vì integration test xóa schema public của **DB test**.
- `python tools/cluster_checks.py --crash-worker`: force delete Pod thật sau khi thấy Redis processing claim;
  job được thu hồi,5verdict đúng. Chưa phải fault matrix xác định chính xác từng instruction compile/write/ACK.
- `python tools/check_test_persistence.py`: Redis/Postgres thay Pod có trật tự khi idle, marker/count giữ trênPVC;
  không chứng minh hard crash/fsync tail. Xem audit/REMEDIATION_VI.md và evidence đã lọc.

Nguồn Redis chính thức đã đối chiếu semantics dùng với Redis8:
https://redis.io/docs/latest/commands/blmove/ và
https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/.
