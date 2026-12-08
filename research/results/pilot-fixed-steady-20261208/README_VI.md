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


## ??nh ch?nh quy?n ri?ng t?

Summary k6 ban ??u ch?a setup_data.users.token c?a t?i kho?n test. B?n hi?n t?i ch? gi? metrics;
metrics v? k?t lu?n ?o kh?ng ??i, manifest ???c c?p nh?t. Nh?n ??nh tr??c ??y r?ng summary
kh?ng c? token l? sai. C?120JWT ?? t?ng push ??u h?t h?n (mu?n nh?t06:33:56Z ng?y08/12/2026);
JWT h?t h?n mu?n nh?t ???c ki?m th?c t? v? API tr?401. Kh?ng force-push/x?a l?ch s?, n?n c?c
JWT test ?? h?t h?n v?n c? trong l?ch s?Git. Kh?ng l? signing key. Xem
`qa/results/research-privacy-recovery.json` ?? ??i chi?u hash tr??c/sau v? bi?n ph?p ng?n t?i di?n.
