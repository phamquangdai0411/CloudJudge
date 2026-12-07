# Pilot KEDA/late — 60+240 bài

300accepted/300terminal,0mismatch/falseTLE/system_error; maxlag1ms. Backlog quan sát178bài,
worker1→2→1. P95end-to-end khoảng410giây; thời gian quan sát gồm drain/minimum ổn định50s.
Đây là pilot của profile khác steady, không dùng hai pilot để kết luận KEDA nhanh/chậm hơn fixed.
Chi tiết DB percentile vàchất lượng sampler trong independent-analysis.json.
Raw logs chỉ giữ local. Các receipt ở đây chuẩn hóa xuống dòngLF để hash tái lậpWindows/Linux;
sha256.json cho bảnLF,sha256-raw-local.json cho byte gốc local; số liệu vàtimestamp không thay đổi.
