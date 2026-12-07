# Ba chế độ worker cho thí nghiệm

Các overlay `fixed`, `hpa`, `keda` trong infrastructure/kubernetes/overlays đã render và kiểm tra
controller invariants bằng `python tools/check_scaling_modes.py` (cần kubectl, PyYAML).
Đây là validation offline, chưa phải kết quả scaling hay bằng chứng NetworkPolicy thực thi.

- fixed: 1 worker, không ScaledObject hoặc HPA worker.
- hpa: CPU của chính Pod worker hiện tại, target70% requests, min1/max2.
- keda: chỉ độ dài pending, min1/max2; loại trigger inflight khỏi mode nghiên cứu.
- Cùng requests/limits và image, Backend HPA giữ riêng, không điều khiển worker.

Max2 là cấu hình pilot có giới hạn, không phải khẳng định độ đúng đã bảo đảm hoặc threshold tối ưu.
HPA sync/metrics-server và KEDA polling/scrape khác nhau; phải lưu thông số thực tế từng lần đo.
Chưa có bằng chứng đủ để chọn max2 cho chấm điểm thật. Cần baseline/corpus và kiểm chứng false TLE.
Mode minikube cũ vẫn giữ cấu hình vận hành cũ pending+inflight; không lấy kết quả của mode đó giả làm
pending-only nghiên cứu. Backend reaper mới phục hồi processing khi không còn worker, không phụ thuộc
inflight. Hai loại mode không được trộn trong cùng phép so sánh.

Công cụ chuyển mode chỉ nhận context test riêng bắt đầu bằng cloudjudge- và phải khớp current-context:

```text
python tools/set_scaling_mode.py hpa --test-context cloudjudge-remediation
```

Công cụ từ chối controller worker không nhận diện, xóa ScaledObject cũ, chờ HPA KEDA được GC,
xóa HPA CPU cũ trước apply mode mới. Không chạy trên cụm đang phục vụ người dùng. Đổi controller không
phải bài thử benchmark; đo sau khi worker baseline sẵn sàng và queue được đối soát. Lưu commit/config.
Chuyển về mode trước bằng cùng công cụ; không rollback migration hay xóa PVC. Không apply nhiều overlay
chồng nhau trực tiếp bằng kubectl vì apply không tự xóa controller của mode trước.

Bước còn thiếu: dựng cluster test; xác minh gVisor/CNI, metrics-server, targets UP, scaling timelines,
PID/file cleanup, CPU accounting/độ đúng; quyết định capacity sau số đo. Chưa có kết luận NCKH từ validation.
