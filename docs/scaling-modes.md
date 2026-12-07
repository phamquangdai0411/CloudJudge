# Ba chế độ worker cho thí nghiệm

Các overlay `fixed`, `hpa`, `keda` trong infrastructure/kubernetes/overlays đã render và kiểm tra
controller invariants bằng `python tools/check_scaling_modes.py` (cần kubectl, PyYAML).
Ngày08/12 đã kiểm tra live trên lab `cloudjudge-remediation`: fixed giữ1; HPA CPU và KEDA đều có
tăng1→2 rồi về1 với20 bài C++ đúng. Bằng chứng, điều kiện và các lượt thất bại ở
[`audit/REMEDIATION_VI.md`](../audit/REMEDIATION_VI.md). Đây là pilot chức năng, chưa là kết luận hiệu năng NCKH.

- fixed: 1 worker, không ScaledObject hoặc HPA worker.
- hpa: CPU Pod gồm cả queue worker và runner, target70% tổng requests550m, min1/max2.
- keda: chỉ độ dài pending, min1/max2, polling15s; loại trigger inflight khỏi mode nghiên cứu.
- Cùng requests/limits và image, Backend HPA giữ riêng, không điều khiển worker.

Max2 là cấu hình pilot có giới hạn, không phải khẳng định độ đúng đã bảo đảm hoặc threshold tối ưu.
HPA sync/metrics-server và KEDA polling/scrape khác nhau; phải lưu thông số thực tế từng lần đo.
20 bài pilot không mismatch chỉ chứng minh corpus nhỏ đó. Cần baseline/corpus rộng hơn, bài sát time limit
và kiểm chứng false TLE trước chấm điểm thật. Lab quota2CPU/6GiB cùng host không là hạ tầng benchmark dành riêng.
Mode minikube cũ vẫn giữ cấu hình vận hành cũ pending+inflight; không lấy kết quả của mode đó giả làm
pending-only nghiên cứu. Backend reaper mới phục hồi processing khi không còn worker, không phụ thuộc
inflight. Hai loại mode không được trộn trong cùng phép so sánh.

Công cụ chuyển mode chỉ nhận context test riêng bắt đầu bằng cloudjudge- và phải khớp current-context:

```text
python tools/set_scaling_mode.py hpa --test-context cloudjudge-remediation
```

Lab dùng local image tag `:remediation` thêm `--local-remediation-images`; xem
[dựng và chạy lại](remediation-handover.md). Metrics-server đặt resolution15s; lần đầu để60s HPA
không kịp scale trong burst ngắn dù20 bài đạt verdict, đã giữ lại thất bại đó trong báo cáo.

Công cụ từ chối controller worker không nhận diện, xóa ScaledObject cũ, chờ HPA KEDA được GC,
xóa HPA CPU cũ trước apply mode mới. Không chạy trên cụm đang phục vụ người dùng. Đổi controller không
phải bài thử benchmark; đo sau khi worker baseline sẵn sàng và queue được đối soát. Lưu commit/config.
Chuyển về mode trước bằng cùng công cụ; không rollback migration hay xóa PVC. Không apply nhiều overlay
chồng nhau trực tiếp bằng kubectl vì apply không tự xóa controller của mode trước.

Bước còn thiếu: phép đo nghiên cứu>=5 lượt/tổ hợp, corpus rộng và kiểm soát CPU/noise; fault matrix đầy đủ.
gVisor/CNI/targets UP và scale/drain đã có kiểm chứng local; không suy ra throughput hoặc cải thiện nhân quả.
