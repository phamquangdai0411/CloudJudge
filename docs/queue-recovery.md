# Phục hồi queue (Redis lists, delivery ít nhất một lần)

Backend phải có ít nhất một replica. ResultReaper của Backend quét processing:* mỗi 15s và khi khởi động,
thu hồi job không còn heartbeat về pending bằng LMOVE; không phụ thuộc inflight hay worker còn chạy.
Worker vẫn có reaper riêng. KEDA sẽ thấy pending để bật worker lại. Nếu cả Backend ngừng thì recovery
chờ Backend trở lại; đây không phải cam kết sẵn sàng cao khi mọi thành phần cùng chết.

Worker đặt dirty trước BLMOVE: cả lỗi trả lời BLMOVE và lỗi ghi inflight đều đi qua requeue_own ở poll sau.
Không đưa blocking BLMOVE vào Lua/MULTI. BLMOVE chỉ chuyển nguyên tử giữa hai lists, không nguyên tử với
tracking của ứng dụng. Cơ chế phục hồi xử lý cửa sổ này; không hứa exactly-once.

Heartbeat TTL30s, worker reaper và Backend reaper mỗi15s; thời gian phát hiện còn phụ thuộc lịch chạy,
kết nối Redis và khả năng hoạt động của Backend. LMOVE nguyên tử giúp nhiều reaper không lấy cùng phần tử;
network partition/heartbeat hết hạn khi worker còn sống có thể tạo chấm trùng. Backend chỉ cập nhật cùng
attempt khi submission còn queued/running; kết quả attempt cũ không ghi đè attempt mới hay trạng thái cuối.
Kết quả đầu tiên được ghi giữ lại; độ đúng dưới tải và consistency giữa lần chấm trùng vẫn cần nghiệm thu.

AOF everysec không có RPO=0: khi Redis/host crash có thể mất phần đuôi chưa fsync (thường khoảng một giây,
không phải giới hạn tuyệt đối mọi lỗi storage). PVC không thay thế backup. PostgreSQL submissions/outbox
vẫn là nguồn để đối soát: sau khôi phục kiểm tra queued/running, job/attempt và outbox đã published nhưng
không còn trong queue/results. Chưa có reconciliation tự động trong thay đổi này; không tự replay tất cả
job đang chạy và gây bão duplicate. Quy trình replay cần hoàn thiện, kiểm thử riêng trước tuyên bố không mất bài.

Shutdown worker hiện chờ job, Pod grace60s có thể ngắn hơn job dài. Cần kiểm thử SIGKILL trong compile/test/
result, retry lỗi hạ tầng và restart persistence riêng. Thay đổi claim/reaper này không tự nghiệm thu các mục đó.

Nguồn chính thức kiểm tra 08/12/2026, semantics áp dụng Redis8.x dùng trong test:
- https://redis.io/docs/latest/commands/blmove/
- https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/

Tái lập: python tools/verify_worker_runtime.py (120 pass,34 skip ở lần ghi nhận Mốc2);
build docker image bằng tools/node-checks.Dockerfile rồi python tools/verify_backend.py.
Chỉ chạy runner Backend với DB test tự tạo của nó vì integration test xóa schema public của DB test.
