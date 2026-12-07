# Kịch bản nghiên cứu có seed (chưa có kết quả 5 lượt/tổ hợp)

Hai profile research-submit.js dùng cùng corpus theo SEED:
- PROFILE=steady:300 bài/600s, mỗi2s một bài ở giữa khoảng.
- PROFILE=late:60 bài/480s đầu,240 bài/120s cuối.

Plan shuffle tất định300 indices, shared-iterations300,300VU để mỗi iteration ngủ tới mốc tuyệt đối.
Đo schedule lag vì VU/client/API có thể trễ: 300 lịch dự kiến không bảo đảm 300 HTTP202.
Các counters cj_submissions_accepted/terminal phân biệt submission thành công với VU/HTTP requests;
threshold yêu cầu đúng300. PROFILE và SEED ghi vào conditions. Counter false TLE đối chiếu lời giải expected
accepted; chưa thay thế baseline corpus chấm tuần tự không tải.

Chỉ khi đã xác minh sandbox, giới hạn ngoài và cụm test riêng, chạy bằng Bash:

```bash
ISOLATED_TEST=1 PROFILE=steady SEED=42 MIN_WORKERS=1 load-tests/run.sh research-submit pilot-fixed
ISOLATED_TEST=1 PROFILE=late SEED=42 MIN_WORKERS=1 load-tests/run.sh research-submit pilot-keda
```

run.sh cần Ingress TLS/CA từ cert-manager, minikube, kubectl, k6; không tắt TLS để làm test qua.
Môi trường pilot chưa có CA thật thì dùng bước kiểm chứng riêng trước, không coi default TLS cert tương đương.
Chọn mode bằng tools/set_scaling_mode.py, ghi min/max/metrics/sampling/resources và seed.
Sau k6 vẫn lấy mẫu tới queue/inflight rỗng và worker trở về min, chờ thêm cửa sổ recovery50s; deadline drain
mặc định1800s. Ready pods=0 biểu diễn rỗng trong Kubernetes phải chuẩn hóa0. Sampler5s có sai số và đang
đọc trạng thái toàn queue test; không chia sẻ namespace/queue với tải khác. Job kẹt vẫn cần đối soát DB.

```text
node --test load-tests/research-plan.test.js
docker run --rm --network none -v <repo>/load-tests:/scripts:ro grafana/k6:2.4.0 inspect /scripts/research-submit.js
python tools/analyze_research.py load-tests/results/<run-id>
```

Hai plan tests và k6 inspect đã qua. Chưa chạy benchmark nghiên cứu300/10phút hoặc >=5 repeats trong thay đổi này.
Analyzer chỉ đọc dữ liệu có thật: p50/p95 từ k6, maxpending, Ready pod-phút tích phân hình thang, lần đầu Ready>=2
so với sample đầu; không định nghĩa ngầm thành thời điểm đủ năng lực xử lý. Gaps>15s loại khỏi pod-phút,
time-only CSV cũ bị loại (cần timestamp đầy đủ). Muốn nghiệm thu RQ cần baseline, >=5 lần/tổ hợp,
định nghĩa scaling time chính thức, kiểm soát host/noise, lỗi hệ thống/false TLE và ảnh đồ thị timeline.
Không tạo số đo, tự nhận30 đề hay khảo sát lớp từ scripts này.
