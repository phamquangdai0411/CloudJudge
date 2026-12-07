# Pilot fixed/steady — 300 bài trong 10 phút

Đây là pilot đo đạc, không là kết quả ma trận NCKH chính thức. Source tree lúc chạy dirty được ghi thật.
300accepted/300terminal; không mismatch/falseTLE/system_error; max schedule lag1ms.
Đối soát DB: p50=1484.771ms,p95=10931.608ms. TimestampDB có microsecond, API Date của k6 có millisecond.
Mốc quan sát gồm setup/drain50s; Ready pod-phút không phải tiền cloud/pod lifetime billing.

Giữ nguyên verdict.json ban đầu passed=false: controller cũ đọc Rate bằng key rate nhưng k6legacy xuất value.
K6exit0, rawmetrics vàDB thật đã đúng; đã sửa parser, thêm fixture regression từ chính summary này.
independent-analysis.json kiểm lại từngID/source-hash/verdict/timestamp và rawmetric, xác nhận passed=true.
Không ghi đè receipt lỗi hoặc biến lỗiparser thành lỗi ứng dụng. Có sourcehash vàimageID trongconditions;
không có rawsource/token/password, log thô chỉ ở audit/logs (ignored).

Bản archive chuẩn hóa LF; sha256-raw-local.json giữ hash byte local trước chuẩn hóa; sha256.json cho bảnLF. independent-analysis-v2.json bổ sung gate sampler gap≤15s/phủ toàn bộsubmission, không đổi receipt gốc.
