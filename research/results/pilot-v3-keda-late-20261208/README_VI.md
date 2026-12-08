# Pilot v3 KEDA/late đạt

Lượt `20261208t054910z-keda-late-0-6ea3c0`, source7df8209, seed43, node2CPU/6GiB.60lượt trong8phút đầu và240lượt trong2phút cuối,20tài khoản, giữ rate-limit;300/300bài hoàn tất đúng verdict,0mismatch/falseTLE/system_error. p50/p95DB129731.302/310503.487ms. Worker1→2→1, observed maxpending165. Đây là pilot, không tính vào30lượt chính thức; không so mode chỉ từ hai pilot khácprofile/seed.

204mẫu, gapmax10.991012s≤15s, không lỗi quan sát, phủ hết submissiontimes. Raw/hash/CSVwindow khớp vàstable-minimum/post-terminal50s đạt. Windowquan sát lớn nhất6887.18ms trong lúc tải cao; timeout2s là timeout từng thao tácI/O của thư viện, không phải cam kết tổng wall-time toàn vòng đọc. Thời lượng quan sát vàgap thật được giữ nguyên, không làm tròn để vượt gate. Samplingcó độ phân giải hữu hạn vàảnh hưởngCPUshared lab.

Toàn bộrawagent gồm startup/idle được giữ để replaycửa sổ định trước trongobserver-window.json. Dữ liệuCSV/JSONL nén gzipmtime0, không source/token/password; chỉ chuẩn hóaCRLF→LF, khai báo binary trongGit. Giải nén samples.csv.gz vàobserver-raw.jsonl.gz cùngcácJSON để gọivalidate_export. CSVsubmission giữmicroseconds đểtự tính lại p50/p95 bằng nội suy tại(n-1)*p.

Hai profilepilot đã đạt cùngworkload/measurement_protocol, controllerma trận chính thức được phép mở tại06:06:23UTC ngày2026-12-08. Source được giữ sạch trongma trận; archive này chuẩn bị ngoài trackedtree vàchỉ đưa vàoGit sau khi kết thúc hoặc dừngma trận có bằng chứng, tránh làmnguồn thay đổi giữa các lượt.


## ??nh ch?nh quy?n ri?ng t?

Summary k6 ban ??u ch?a setup_data.users.token c?a t?i kho?n test. B?n hi?n t?i ch? gi? metrics;
metrics v? k?t lu?n ?o kh?ng ??i, manifest ???c c?p nh?t. Nh?n ??nh tr??c ??y r?ng summary
kh?ng c? token l? sai. C?120JWT ?? t?ng push ??u h?t h?n (mu?n nh?t06:33:56Z ng?y08/12/2026);
JWT h?t h?n mu?n nh?t ???c ki?m th?c t? v? API tr?401. Kh?ng force-push/x?a l?ch s?, n?n c?c
JWT test ?? h?t h?n v?n c? trong l?ch s?Git. Kh?ng l? signing key. Xem
`qa/results/research-privacy-recovery.json` ?? ??i chi?u hash tr??c/sau v? bi?n ph?p ng?n t?i di?n.
