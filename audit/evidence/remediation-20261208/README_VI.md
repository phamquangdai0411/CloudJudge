# Bằng chứng lab khắc phục 08/12/2026

File JSON/CSV được xuất bằng `tools/export_test_evidence.py` từ kết quả thực chạy tại local.
Không chứa mã bài nộp, đáp án test, token, mật khẩu hoặc raw logs. UUID chỉ của bài thử synthetic.
`provenance.json` ghi hash raw log local/source lúc export và báo cáo gốc; các raw log không commit.
Các pilot có tree dirty được ghi đúng; không gán lại thành số đo trên commit sạch.

- e2e.json:5bài C/C++/Python,AC/WA/CE qua API/DB/queue/runner/result consumer.
- worker-crash.json: kết quả sau abrupt Pod death với processing claim đã được quan sát.
- runner-isolation.json và network.json: probe qua runner socket thật và từ queue worker thật.
- persistence.json: restart Pod graceful khi idle trên cùng PVC, không phải crash storage/RPO0.
- prometheus.json,grafana.json,tls.json: target/query thật,23panel,CA/hostname200/308.
- test-counts.json: đếm từ log thật; không đổi skipped/deselected thành pass.
- pilot-fixed/hpa/keda:20bài C++ mỗi mode,conditions,submissions,samples vàsummary thật.
- earlier-failures.json: HPA không tăng ở lần đầu và fork hữu hạn không bị chặn trước guard.
- cluster-state.json: snapshot lúc export, thông tin runtime/quota/Ready/imageID, không Secret.

CSV sampling là khoảng5s cộng chi phí kubectl, có gaps dài hơn; không có độ chính xác1ms cho thời điểm scale.
summary.seconds gồm drain/stabilization của sampler, không phải makespan. Đây là pilot chức năng;
không suy ra so sánh tốc độ HPA/KEDA, không đủ nghiên cứu5lượt/tổ hợp hoặc bảo đảm mọi corpus không falseTLE.
Điều kiện host và thời điểm giữa các lượt khác nhau; xem audit/REMEDIATION_VI.md và docs/remediation-handover.md.

`ci.json`: GitHub Actions run47897587290, code5445d6b,8/8job success.
`post-bootstrap.json`: helper chạy lại thành công trên profile có sẵn, E2E/monitoring/TLS kiểm lại; chưa thử profile trống thứ hai.
