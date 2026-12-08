# Pilot KEDA/late — 60+240 bài

300accepted/300terminal,0mismatch/falseTLE/system_error; maxlag1ms. Backlog quan sát178bài,
worker1→2→1. P95end-to-end khoảng410giây; thời gian quan sát gồm drain/minimum ổn định50s.
Đây là pilot của profile khác steady, không dùng hai pilot để kết luận KEDA nhanh/chậm hơn fixed.
Chi tiết DB percentile vàchất lượng sampler trong independent-analysis.json.
Raw logs chỉ giữ local. Các receipt ở đây chuẩn hóa xuống dòngLF để hash tái lậpWindows/Linux;
sha256.json cho bảnLF,sha256-raw-local.json cho byte gốc local; số liệu vàtimestamp không thay đổi.


## ??nh ch?nh quy?n ri?ng t?

Summary k6 ban ??u ch?a setup_data.users.token c?a t?i kho?n test. B?n hi?n t?i ch? gi? metrics;
metrics v? k?t lu?n ?o kh?ng ??i, manifest ???c c?p nh?t. Nh?n ??nh tr??c ??y r?ng summary
kh?ng c? token l? sai. C?120JWT ?? t?ng push ??u h?t h?n (mu?n nh?t06:33:56Z ng?y08/12/2026);
JWT h?t h?n mu?n nh?t ???c ki?m th?c t? v? API tr?401. Kh?ng force-push/x?a l?ch s?, n?n c?c
JWT test ?? h?t h?n v?n c? trong l?ch s?Git. Kh?ng l? signing key. Xem
`qa/results/research-privacy-recovery.json` ?? ??i chi?u hash tr??c/sau v? bi?n ph?p ng?n t?i di?n.
