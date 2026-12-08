# Lượt chính thức bị loại vì chất lượng sampler

Lượt `20261207t220153z-keda-late-1-7f1748`, commit `a06bef6`, seed 43, là lượt đầu của protocol 30 lượt. Ma trận đã tự dừng sau lượt này; 29 lượt còn lại chưa chạy. Không tính lượt này vào số lượt đủ điều kiện so sánh chính thức.

DB xác nhận 300 bài được nhận và 300 bài hoàn tất, 0 mismatch, 0 false TLE, 0 system error. p50/p95 end-to-end độc lập từ DB là 388838.348/584239.514 ms. Số HTTP request là 65116, khác số submission; tỷ lệ HTTP lỗi khoảng 0.000798575, vẫn có thể lấy lại kết quả khi poll tiếp.

Lý do loại: một khoảng lấy mẫu 38.50215 giây, từ 22:13:32.986203 đến 22:14:11.488353 UTC ngày 2026-12-07, vượt ngưỡng 15 giây đã quy định. `verdict.json` chỉ kiểm k6/độ đúng nên true; `independent-analysis.json` kiểm thêm sampler nên false và chặn ma trận. Không sửa hai receipt để biến lượt này thành đạt.

Collector cũ thực hiện ba truy vấn nối tiếp, từng truy vấn có timeout 60 giây. Chưa định vị được truy vấn cụ thể gây gap vì phiên bản đó không ghi thời lượng từng truy vấn. Thay đổi tiếp theo chỉ xử lý công cụ đo: truy vấn độc lập song song, timeout 3 giây, giữ chu kỳ khởi đầu mẫu 5 giây, ghi độ dài cửa sổ quan sát; giữ gate 15 giây và yêu cầu pilot lại đúng phiên bản collector trước khi mở ma trận.

Các file số liệu được chuẩn hóa duy nhất CRLF → LF; `sha256-raw-local.json` lưu hash byte gốc local, `sha256.json` cho bản lưu Git. Log k6 và CA giữ tại thư mục local bị ignore, không đưa vào Git. Không loại lượt này khỏi lịch sử, không coi kết quả này là hoàn tất ma trận 30 lượt.


## ??nh ch?nh quy?n ri?ng t?

Summary k6 ban ??u ch?a setup_data.users.token c?a t?i kho?n test. B?n hi?n t?i ch? gi? metrics;
metrics v? k?t lu?n ?o kh?ng ??i, manifest ???c c?p nh?t. Nh?n ??nh tr??c ??y r?ng summary
kh?ng c? token l? sai. C?120JWT ?? t?ng push ??u h?t h?n (mu?n nh?t06:33:56Z ng?y08/12/2026);
JWT h?t h?n mu?n nh?t ???c ki?m th?c t? v? API tr?401. Kh?ng force-push/x?a l?ch s?, n?n c?c
JWT test ?? h?t h?n v?n c? trong l?ch s?Git. Kh?ng l? signing key. Xem
`qa/results/research-privacy-recovery.json` ?? ??i chi?u hash tr??c/sau v? bi?n ph?p ng?n t?i di?n.
