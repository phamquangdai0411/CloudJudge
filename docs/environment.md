# Môi trường phát triển

Kết quả kiểm tra thực tế trên GitHub Codespaces ngày **2026-12-04** (Giai đoạn 1).

## 1. Tài nguyên & công cụ

| Hạng mục | Giá trị đo được | Lệnh kiểm tra |
|---|---|---|
| Hệ điều hành | Ubuntu 24.04.5 LTS, kernel 6.8.0-1070-azure | `cat /etc/os-release`, `uname -r` |
| CPU | 2 vCPU | `nproc` |
| RAM | 7.8 GiB, không có swap | `free -h` |
| Đĩa | 32 GB, trống ~18 GB | `df -h /workspaces` |
| Node.js / npm | v24.22.2 / 11.19.1 | `node -v`, `npm -v` |
| Python / pip | 3.14.2 / 26.2.2 | `python3 --version` |
| Docker / Compose | 29.9.2 / v5.6.1 | `docker --version` |
| cgroup | **v2** (`cgroup2fs`), driver `cgroupfs` | `stat -fc %T /sys/fs/cgroup` |
| kubectl / minikube / helm | 1.37.2 / 1.39.0 / 4.3.1 | `kubectl version --client`, … |

## 2. Hệ quả đối với thiết kế

- **cgroup v2** có sẵn → phù hợp Isolate 2.x (chỉ hỗ trợ cgroup v2). Trên cụm, Isolate chạy trong Pod gVisor — gVisor chỉ giả lập cgroup v1 nên Isolate dùng chế độ không cgroup (ADR-04, `research/spike-gvisor-isolate.md`).
- **2 vCPU / 7.8 GiB**: minikube nên cấp `--cpus=2 --memory=5g`; đặt `requests` nhỏ (Backend 100m/128Mi, Worker 250m/256Mi) để HPA/KEDA có thể tăng replicas khi demo. Kết quả load test trên Codespaces chỉ mang tính tương đối, sẽ ghi rõ điều kiện đo.
- **Ổ đĩa 32 GB là giới hạn thật** (gặp 2026-12-05): image + build cache + PVC của minikube làm ổ đầy 100%,
  Prometheus/Grafana báo `no space left on device`. Theo dõi bằng `df -h /`; dọn bằng `docker builder prune` và
  xoá image thử nghiệm không dùng. Không xoá image đang được Pod dùng trong node minikube.
- **RAM 8 GB dùng chung** với VS Code và công cụ khác: khi cài monitoring, áp lực RAM từng lên ~87% và load ~57
  (máy gần treo) do Grafana khởi động lại liên tục. Lúc ổn định: minikube ~2,7 GB, máy còn ~2,8–3,1 GB khả dụng.
  Thêm thành phần mới thì theo dõi `/proc/pressure/memory` và `MemAvailable`.
  Sau khi thêm OPA Gatekeeper (2026-12-05), Grafana không còn khởi động được cùng lúc (không Ready sau 14 phút,
  Codespace tự khởi động lại 1 lần) → hai thành phần chạy luân phiên bằng
  `infrastructure/kubernetes/scripts/profile.sh` (`infrastructure/kubernetes/README.md`, mục 3). Áp lực IO
  (`/proc/pressure/io`) tăng trước áp lực RAM: khi thiếu RAM, kernel đọc lại binary từ ổ đĩa liên tục.
- **Codespace có thể tự khởi động lại** (minikube dừng theo): chạy lại
  `infrastructure/kubernetes/scripts/setup-minikube.sh` để dựng lại đúng cấu hình gVisor/containerd.
- **Python worker** dùng image `python:3.13-slim` (3.13.18 khi build) thay vì 3.14 để ưu tiên độ ổn định của wheel thư viện; mã nguồn tương thích ≥ 3.12 và đã chạy test trên 3.14.2 cục bộ.

## 3. Phiên bản thư viện đã chọn

| Thành phần | Phiên bản | Ghi chú |
|---|---|---|
| TypeScript | 5.9.3 | Không dùng 7.0.2 — `typescript-eslint` yêu cầu `<6.1.0`; giữ một phiên bản cho cả monorepo |
| React / React DOM | 19.3.x | |
| Vite / @vitejs/plugin-react | 8.4.x / 6.3.x | |
| Tailwind CSS | 4.3.x (`@tailwindcss/vite`) | |
| Vitest | 5.1.x | |
| Express | 5.3.x | |
| zod / pino / helmet | 4.6.x / 10.4.x / 8.3.x | |
| oxlint | 1.x | Lint cho FE & BE |
| jsonschema (Python) | 4.26.x | |
| PostgreSQL image | `postgres:17-alpine` | |
| Redis image | `redis:8-alpine` (8.12.1) | Thay RabbitMQ từ 2026-12-05 (ADR-02) |

## 4. Lưu ý npm 11

npm 11 chặn install script mặc định. `esbuild` (phụ thuộc của `tsx`) có `postinstall` bị chặn, nhưng không ảnh hưởng vì binary được cung cấp qua gói tuỳ chọn `@esbuild/linux-x64` — đã kiểm chứng `tsx` chạy bình thường. Kiểm tra bằng `npm install-scripts ls`.
