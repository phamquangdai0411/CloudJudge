# Pilot v3 fixed/steady đạt

Lượt `20261208t053332z-fixed-steady-0-53d6f9`, seed42, source5efc57e, node2CPU/6GiB, worker fixed1. Dữ liệu thật qua HTTPS/API/queue/gVisor/DB:300/300bài hoàn tất, 0mismatch/falseTLE/system_error. p50/p95 độc lập từDB1341.676/10708.509ms. Đây là pilot xác minh công cụ, không tính vào30lượt chính thức.

136mẫu trong cửa sổ đo, gapmax5.226958s≤15s, phủ toàn bộ bài; hash/CSV khớpraw, drain min-replica vàpost-terminal50s đạt. Ngưỡng được giữ nguyên. `observer-window.json` ghi ranh giới định trước; raw đầy đủ gồm startup để kiểm lại lựa chọn cửa sổ. CSV/JSONL nén gzip chỉ chứa số liệu/định danhfixture, không source/token/password; byte gốcrawLF khớphash trongwindow.

Sau khi pilot đã exit0 và đối soát xong, launcher dừng khi chạyGitstatus giữa hai phase với0xC000013A. Đây không phải lỗi chấm hoặc thiếu dữ liệu của pilot. Giữ cả launcher-state vàlý do chuyển phase; chưa chạyKEDA/late hoặcma trận trong launcher đó. Bản sửa chỉ chạmlauncher, không đổi hash measurementcontroller/observer/analyzers; đã so khớp lại protocol để tiếp tục từlate.

Cácfiletext chỉ chuẩn hóa CRLF→LF; gzipmtime0 vàkhai báo binary trongGit. sha256.json kiểm bytecanonicalGit. Để replaywindow, giải néngzip ra samples.csv vàobserver-raw.jsonl cùng6fileJSON; gọi research_cluster_observer.validate_export với conditions vàcsv.DictReader, không cần DBcho bước này. CSVsubmissions-with-corpus cho phép tự tính lại E2E bằng finished_at-created_at, nội suy tuyến tính tại(n-1)*p. Không đổi hàng lỗi thành0, không suy rộng pilot này thành lợi thếmode khác.


## ??nh ch?nh quy?n ri?ng t?

Summary k6 ban ??u ch?a setup_data.users.token c?a t?i kho?n test. B?n hi?n t?i ch? gi? metrics;
metrics v? k?t lu?n ?o kh?ng ??i, manifest ???c c?p nh?t. Nh?n ??nh tr??c ??y r?ng summary
kh?ng c? token l? sai. C?120JWT ?? t?ng push ??u h?t h?n (mu?n nh?t06:33:56Z ng?y08/12/2026);
JWT h?t h?n mu?n nh?t ???c ki?m th?c t? v? API tr?401. Kh?ng force-push/x?a l?ch s?, n?n c?c
JWT test ?? h?t h?n v?n c? trong l?ch s?Git. Kh?ng l? signing key. Xem
`qa/results/research-privacy-recovery.json` ?? ??i chi?u hash tr??c/sau v? bi?n ph?p ng?n t?i di?n.
