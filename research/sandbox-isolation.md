# Nghiên cứu: Cơ chế cô lập (sandbox) cho việc chấm mã nguồn

> Trạng thái: **Nghiên cứu — chưa hiện thực.** Ở Giai đoạn 1, CloudJudge **không** thực thi bất kỳ mã người dùng nào. Worker hiện từ chối khởi động nếu `WORKER_EXECUTION_ENABLED=true`.
>
> Các nhận định về công cụ bên dưới dựa trên tài liệu chính thức của từng dự án và cần được **kiểm chứng thực nghiệm ở Giai đoạn 3** trước khi đưa vào báo cáo như kết quả.

## 1. Mối đe doạ cần phòng chống

Mã nộp bài phải được coi là **thù địch**. Các hành vi cần chặn:

| # | Hành vi | Cơ chế cần có |
|---|---|---|
| T1 | Chạy vô hạn / chiếm CPU | Giới hạn CPU time + wall time |
| T2 | Cấp phát bộ nhớ quá mức | cgroup memory limit |
| T3 | Fork bomb | Giới hạn số tiến trình (`pids`) |
| T4 | Ghi file lớn, lấp đầy đĩa | Quota/`RLIMIT_FSIZE`, thư mục làm việc tạm riêng |
| T5 | Đọc file hệ thống, secret, mã của người khác | Mount namespace, chroot/filesystem tối thiểu, chạy bằng UID không đặc quyền |
| T6 | Truy cập mạng (exfiltrate, tấn công nội bộ cluster) | Network namespace rỗng + NetworkPolicy ở tầng Pod |
| T7 | Leo thang đặc quyền / thoát kernel | Không có capability, `no_new_privs`, seccomp, cập nhật kernel, cô lập node |
| T8 | Output vô hạn | Giới hạn kích thước stdout/stderr |

## 2. Các phương án

### 2.1 Isolate (IOI)

- Dự án: <https://github.com/ioi/isolate> — sandbox dùng trong kỳ thi IOI và nhiều hệ thống chấm (ví dụ Judge0, CMS).
- Cơ chế: Linux namespaces (mount, PID, network, IPC, UTS), cgroup để giới hạn bộ nhớ/CPU và đo tài nguyên, rlimit, chạy dưới UID riêng cho mỗi "box".
- Phiên bản 2.x chỉ hỗ trợ **cgroup v2** và dùng một dịch vụ quản lý cây cgroup (`isolate-cg-keeper` / systemd service).
- Ưu điểm: nhẹ (khởi tạo box nhanh, không cần container mới mỗi lần chạy), báo cáo chính xác `time`, `time-wall`, `max-rss`, `exitcode`, `status` (TO/SG/RE/XX) qua file `--meta` — khớp nhu cầu của hệ thống chấm.
- Nhược điểm: cần quyền root (setuid) và khả năng tạo namespace/cgroup → trong Kubernetes Pod Worker phải chạy `privileged` hoặc có capability rộng (`SYS_ADMIN`). Đây là rủi ro lớn nhất và cần biện pháp bù (mục 4).

### 2.2 nsjail (Google)

- <https://github.com/google/nsjail> — namespaces + cgroup + seccomp-bpf (cấu hình bằng Kafel).
- Ưu: seccomp mạnh, cấu hình linh hoạt bằng file protobuf text.
- Nhược: không chuyên cho chấm bài (phải tự đo thời gian/bộ nhớ, tự xử lý meta), cũng cần quyền tạo namespace.

### 2.3 gVisor (`runsc`)

- <https://gvisor.dev> — kernel không gian người dùng chặn syscall; tích hợp Kubernetes qua `RuntimeClass`.
- Ưu: cô lập mạnh hơn namespaces vì mã không gọi trực tiếp kernel host; Pod Worker không cần privileged.
- Nhược: overhead syscall làm sai lệch thời gian chạy (ảnh hưởng tính công bằng của time limit); cần cài runtime trên node — minikube hỗ trợ qua addon `gvisor` (chỉ với container runtime containerd), cần kiểm chứng trên Codespaces.

### 2.4 Một container mới cho mỗi bài nộp (Docker/Kubernetes Job)

- Ưu: dễ hiểu, dùng sẵn cgroup của container.
- Nhược: khởi tạo chậm (hàng trăm ms đến vài giây/lần, nhân với số test), Worker cần quyền với Docker socket hoặc Kubernetes API để tạo Pod — tương đương quyền root trên node/cluster; đo bộ nhớ/thời gian của riêng tiến trình bài nộp kém chính xác.

### 2.5 Chỉ dùng seccomp + rlimit + ptrace (kiểu DMOJ)

- Ưu: không cần privileged.
- Nhược: tự hiện thực bộ lọc syscall cho từng ngôn ngữ, dễ sai sót bảo mật; khối lượng công việc lớn so với phạm vi đồ án.

## 3. So sánh

| Tiêu chí | Isolate | nsjail | gVisor | Container/lần | seccomp tự viết |
|---|---|---|---|---|---|
| Mức cô lập | Cao (namespaces + cgroup) | Cao (+ seccomp) | Rất cao | Cao | Trung bình |
| Đo time/memory cho chấm bài | **Có sẵn, chính xác** | Tự làm | Tự làm, overhead | Kém chính xác | Tự làm |
| Overhead mỗi lần chạy | Thấp | Thấp | Trung bình | Cao | Thấp |
| Quyền cần cho Worker | privileged/SYS_ADMIN | Tương tự | Không (RuntimeClass) | Docker socket/K8s API | Không |
| Độ phổ biến trong hệ thống chấm | Rất cao | Thấp | Thấp | Trung bình | Trung bình |
| Công sức tích hợp | Thấp | Trung bình | Trung bình | Thấp | Cao |

## 4. Khuyến nghị

**Chọn Isolate 2.x làm sandbox chính**, kết hợp phòng thủ nhiều lớp ở tầng Kubernetes để bù cho việc Pod Worker cần quyền cao:

1. Worker chạy trên **node pool riêng** (`nodeSelector` + `taint judge=true:NoSchedule`) — nếu thoát sandbox thì cũng không chạm tới node chạy DB/Backend.
2. **NetworkPolicy**: Worker chỉ được kết nối tới Redis và Backend API (đã kiểm chứng 2026-12-05); chặn mọi egress khác. Isolate tạo thêm network namespace rỗng cho mỗi lần chạy.
3. `automountServiceAccountToken: false`, không mount Secret ngoài thông tin kết nối Redis (user `worker` bị ACL giới hạn).
4. Mỗi box có UID riêng, thư mục làm việc `tmpfs`, xoá sạch (`isolate --cleanup`) sau mỗi job.
5. Giới hạn: `--time`, `--wall-time`, `--mem`/`--cg-mem`, `--processes`, `--fsize`, `--open-files`; output bị cắt theo `output_limit_kb`.
6. Biên dịch cũng chạy **trong sandbox** (trình biên dịch có thể bị lạm dụng, ví dụ `#include "/dev/random"`).
7. Phương án nâng cao (nếu thời gian cho phép): đánh giá gVisor RuntimeClass cho Pod Worker để có thêm một lớp cô lập kernel, đo overhead thật trước khi quyết định.

## 5. Kiểm tra khả năng của môi trường hiện tại (đo ngày 2026-12-04)

| Kiểm tra | Kết quả | Ý nghĩa |
|---|---|---|
| `stat -fc %T /sys/fs/cgroup` | `cgroup2fs` | Có cgroup v2 |
| `/sys/fs/cgroup/cgroup.controllers` | `cpuset cpu io memory hugetlb pids rdma misc` | Có đủ controller `memory`, `pids`, `cpu` mà Isolate cần |
| `unshare --user --map-root-user true` | Thành công | Kernel cho phép user namespace không đặc quyền |
| `CapEff` của shell Codespaces | `0000000000000000` | Shell không có capability — Isolate phải chạy trong container Docker có quyền phù hợp (sẽ thử ở GĐ3) |

## 6. Kế hoạch thực nghiệm cho Giai đoạn 3

1. Build image Worker có Isolate (biên dịch từ mã nguồn, ghim commit/tag).
2. Chạy container Worker với quyền tối thiểu đủ dùng; ghi lại chính xác cờ Docker/K8s cần thiết.
3. Chạy bộ test tấn công T1–T8 (đặt tại `research/sandbox-tests/`), ghi lại kết quả thật.
4. Đo overhead khởi tạo/chạy box (lặp ≥ 100 lần, báo cáo median/p95) — **số liệu đo thật**, không ước lượng.
5. Chỉ sau khi 3.3 trong `docs/roadmap.md` đạt mới cho phép `WORKER_EXECUTION_ENABLED=true`.
