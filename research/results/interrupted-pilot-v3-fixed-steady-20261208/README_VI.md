# Pilot v3 bị gián đoạn khi lab dừng

Lượt fixed/steady `20261207t225159z-fixed-steady-0-3f4e54`, code6533453, đã nộp đủ300bài và clientk6 thoát0. Controller host không còn tồn tại sau gián đoạn. NodeDocker dừng137 lúc23:03:28.04554761Z ngày2026-12-07, OOMKilled=false. Chưa có bằng chứng nguyên nhân cụ thể; không quy thành lỗi thiếu RAM hoặc lỗi chấm.

Thu hồi sau khi phục hồi đúng node/PVC:300/300bài hoàn tất, đối chiếu riêng từngsource_md5/language với6fixture versioned cho0mismatch/falseTLE/system_error. Đề không chạy lại khi thu hồi. Dữ liệu hồi phục vàp50/p95 chỉ chứng minh độ đúng/timestamp của tập bài cũ; không dùng thành một pilot đo đạt hoặc lượt chính thức.

Logagent thu hồi được136mẫu, cuối23:03:18.797548UTC. Thiếu receipt cửa sổ drain/post-terminal50s và normal controller completion, nên `qualifies_as_pilot=false`. Giữ nguyên thiếu bằng chứng, không dựng lại receipt pass từ số bài đã xong. KEDA/late v3 nối sau đã không chạy vì controller/pipeline bị dừng.

Phục hồi lab: cổngAPI Docker đổi từ52052 sang56463; chỉ sửa kubeconfig riêng. Khởi động dịch vụ trực tiếp trước bướcMinikube resume khiếnPodkube-proxy giữ filehosts trước khi aliascontrol-plane được khôi phục; sau resume profile cũ đã tạo lại đúngPodkube-proxy để nhận alias, rồiCalico/dịch vụ phục hồi. Containerdconfig giữ nguyênhash2e84955487d58c7d8d2722abd632bd520c6292026ec956fc37ecd0e2f502b36e; quota2CPU/6GiB, không tạo cluster mới, không xóa DB/PVC/Redis.

CácCSV/JSONL số liệu nén gzip cómtime0; không có source/token/password/logk6. Chỉ chuẩn hóaCRLF→LF. sha256.json kiểm bytecanonical của các file đã lưu. Lần chạy tiếp theo dùng launcher nền và yêu cầu giữ máy thức tạm thời; vẫn phải pilot lại đủ hai profile và đạt gate15s trước ma trận.
