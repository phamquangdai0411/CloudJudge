# Phát triển trên Windows và Linux

Script triển khai Kubernetes yêu cầu Bash: dùng Linux/Codespaces hoặc WSL2 với Docker Linux,
minikube, kubectl và Helm. Không chạy Bash script trực tiếp trong PowerShell.
Node khuyến nghị 24, Python >=3.12 cho worker.

.gitattributes giữ LF cho shell, isolate.cf, Redis/nginx config và Dockerfile dù core.autocrlf=true.
Không thay đổi Git config toàn cục. Với checkout cũ có CRLF, giữ thay đổi cá nhân và clone mới
để build, không reset/clean checkout đang làm. Chỉ chuẩn hóa các file Linux cần thiết.

Chạy từ repo root bằng PowerShell hoặc Bash:

```text
python tools/check_linux_files.py
python tools/verify_worker_runtime.py
```

Phép thử runtime build image runtime/test, chạy ENTRYPOINT thật ở chế độ khung, rồi bật worker
chấm bài sum qua Redis ACL riêng. Network internal, không publish port, mật khẩu ngẫu nhiên;
container/network tự dọn, image/cache giữ lại. Có timeout và giới hạn CPU/RAM/process bên ngoài.
Worker privileged trên runc chỉ dành cho lab chương trình vô hại: quyền này cho phép mount/namespace
của Isolate trong VM Docker, không phải mô hình cô lập được chấp nhận cho mã người dùng thật.
Không mount Docker socket, host secrets hoặc dữ liệu thật. Chưa chứng minh gVisor; cần kiểm chứng
runtime đích trước triển khai nhận mã không tin cậy.

Docker COPY --chmod=755 cấp executable bit cho entrypoint (Git mode100644 có chủ ý).
Redis script gọi qua sh không cần executable bit. Script triển khai gọi trực tiếp có Git mode100755.
Nên đặt checkout WSL2 trong filesystem Linux để giữ quyền Unix. Test target bỏ ENTRYPOINT nên không
thay thế runtime smoke. Lệnh npm db:setup gán biến kiểu POSIX phải chạy trong Bash; PowerShell cần
đặt biến môi trường PROBLEMS_DIR rồi gọi npm run db:setup -w backend.
