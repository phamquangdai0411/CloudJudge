# Pilot collector v2 không đạt chất lượng lấy mẫu

Pilot `20261207t222653z-keda-late-0-c7bcf9`, seed43, chạy collector v2 ở commit a10fde3. Lịch tải và tài nguyên worker giữ như lượt trước. 300/300 bài hoàn tất, không mismatch/false TLE/system error; p50/p95 DB307880.232/462501.861ms.

Bốn timeout quan sát tạo một gap15.292256s, vượt gate15s. Receipt độ đúng/k6 true, đối soát phép đo false; đây là pilot không đủ điều kiện mở ma trận. Không tính vào30lượt chính thức. Prototypev2 có truy vấn song song, timeout3s nhưng vẫn phụ thuộc việc khởi động kubectl và nhận câu trả lời trên host trong lúc cụm bão hòa.

Bản tiếp theo chuẩn bị Pod thu mẫu trong cluster, ghi timestamp/sample vào stdout trước khi host lấy log. Quota nhỏ và RBAC chỉ đọc được ghi vào conditions; phải kiểm runtime và pilot lại cả hai profile. Gate15s giữ nguyên. Kết quả v2 được giữ đầy đủ, không thay đổi verdict hoặc loại bỏ khỏi lịch sử.

Chỉ CRLF được chuẩn hóa thành LF khi đóng gói. sha256-raw-local.json lưu byte gốc; sha256.json đối chiếu byte canonical của Git. Post-processing và export có hash nguồn trong provenance.json; khi chụp, các file controller v3 đang được chuẩn bị, không gán prototype này thành một lần chạy code v3 sạch. Log k6 giữ local bị ignore; các file ở đây chỉ có dữ liệu đo tổng hợp và định danh synthetic fixture.


## ??nh ch?nh quy?n ri?ng t?

Summary k6 ban ??u ch?a setup_data.users.token c?a t?i kho?n test. B?n hi?n t?i ch? gi? metrics;
metrics v? k?t lu?n ?o kh?ng ??i, manifest ???c c?p nh?t. Nh?n ??nh tr??c ??y r?ng summary
kh?ng c? token l? sai. C?120JWT ?? t?ng push ??u h?t h?n (mu?n nh?t06:33:56Z ng?y08/12/2026);
JWT h?t h?n mu?n nh?t ???c ki?m th?c t? v? API tr?401. Kh?ng force-push/x?a l?ch s?, n?n c?c
JWT test ?? h?t h?n v?n c? trong l?ch s?Git. Kh?ng l? signing key. Xem
`qa/results/research-privacy-recovery.json` ?? ??i chi?u hash tr??c/sau v? bi?n ph?p ng?n t?i di?n.
