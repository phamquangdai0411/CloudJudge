# load-tests/ — Kiểm thử tải bằng k6 (Giai đoạn 7)

Chưa có kịch bản. **Không có số liệu nào trong thư mục này cho tới khi đo thật.**

Kịch bản dự kiến:

| Kịch bản | Mục đích |
|---|---|
| `browse.js` | Người dùng duyệt/tìm bài tập — đo latency API |
| `submit-burst.js` | Đột biến nộp bài — quan sát KEDA scale Worker, thời gian chờ trong hàng đợi |
| `soak.js` | Tải ổn định dài hạn — phát hiện rò rỉ tài nguyên |

Kết quả thô (`results/`, bị `.gitignore`) sẽ được tổng hợp vào báo cáo kèm điều kiện đo (cấu hình cluster, số replicas, thời điểm).
