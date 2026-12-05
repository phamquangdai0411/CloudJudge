# Quét lỗ hổng image (tiêu chí 7.4)

Tiêu chí 7.4 (`docs/roadmap.md`): **không có lỗ hổng mức CRITICAL chưa xử lý trong image**. Áp dụng cho 3
image do nhóm build: `cloudjudge-backend`, `cloudjudge-frontend`, `cloudjudge-worker`.

| File | Nội dung |
|---|---|
| `scan-images.sh` | Quét bằng Trivy; thoát 1 nếu còn CRITICAL chưa xử lý. HIGH chỉ báo cáo |
| `trivy-ignore.rego` | Lỗ hổng được chấp nhận có lý do (bỏ qua theo **gói**, xem mục 3) |

CI chạy script này trong job `docker` (`.github/workflows/ci.yml`) sau khi build image.

## 1. Cài Trivy và chạy

Dùng bản cố định **v0.76.2** và kiểm tra trước khi chạy. Không dùng `latest`, `aquasecurity/trivy-action` hay
image `aquasec/trivy` theo tag: tháng 3/2026 các tag của action và một số bản Trivy (v0.69.4, image v0.69.5–6) bị
thay bằng mã độc đánh cắp secret ([GHSA-69fq-xp46-6x23](https://github.com/aquasecurity/trivy/security/advisories/GHSA-69fq-xp46-6x23),
CVE-2026-33634). Từ đó các bản phát hành của Trivy là *immutable release* của GitHub.

```bash
D=$(mktemp -d) && cd "$D"
gh release download v0.76.2 -R aquasecurity/trivy \
  -p 'trivy_0.76.2_Linux-64bit.tar.gz' -p 'trivy_0.76.2_checksums.txt'
grep 'Linux-64bit.tar.gz$' trivy_0.76.2_checksums.txt | sha256sum -c -          # phải in "OK"
gh release verify-asset v0.76.2 trivy_0.76.2_Linux-64bit.tar.gz -R aquasecurity/trivy   # attestation của release
tar -xzf trivy_0.76.2_Linux-64bit.tar.gz trivy && install -m 755 trivy ~/.local/bin/trivy
cd - && rm -rf "$D"
```

SHA-256 của file `trivy_0.76.2_Linux-64bit.tar.gz`: `bc0fc726e017b8927a62b2d3531d7a84ee01769daf5c99ed866dced54089fdbf`.
CI kiểm tra đúng giá trị này.

```bash
infrastructure/kubernetes/scripts/deploy.sh        # build cloudjudge-*:dev (hoặc docker build như CI)
infrastructure/security/scan-images.sh              # quét cloudjudge-*:dev
TAG=ci infrastructure/security/scan-images.sh       # tag khác
```

CSDL lỗ hổng của Trivy khoảng **1,8 GB** (lưu ở `~/.cache/trivy`). Trên Codespace, đĩa gốc 32 GB đã đầy khi
cụm minikube chạy, nên đặt `TRIVY_CACHE_DIR` sang `/tmp` (đĩa riêng, nhưng mất khi Codespace khởi động lại).

## 2. Kết quả (2026-12-05)

Điều kiện: Trivy 0.76.2, CSDL cập nhật 2026-12-05 13:13 UTC, `--scanners vuln --severity CRITICAL,HIGH`.
Số liệu chỉ đúng tại thời điểm quét: CVE mới công bố sau đó có thể làm script thất bại; khi đó build lại image
(base mới + `apk upgrade`/`apt-get upgrade`) rồi quét lại.

| Image | Base | Trước khi sửa: CRITICAL / HIGH | Sau khi sửa: CRITICAL / HIGH có bản vá / HIGH chưa có bản vá |
|---|---|---|---|
| backend | node:24-alpine (Alpine 3.25.0) | 0 / 19 | **0 / 0 / 0** |
| frontend | nginx:1.30-alpine-slim (Alpine 3.24.4) | 1 / 70 | **0 / 0 / 0** |
| worker | python:3.13-slim (Debian 13.8) | 3 / 207 | **0 / 0 / 47** (+ 3 CRITICAL, 153 HIGH của `linux-libc-dev` được chấp nhận, mục 3) |

Image `:dev` cũ được giữ lại để kiểm tra ngược: script báo `SAI` và thoát 1 (frontend còn CRITICAL
CVE-2026-111497 của `brotli-libs`).

Đã sửa:

- **backend**: cả 19 HIGH nằm trong thư viện `tar` mà npm đi kèm image `node`. Runtime chỉ cần `node`, nên
  Dockerfile xoá npm, npx, corepack và yarn khỏi stage runtime, rồi chạy `apk upgrade`.
- **frontend**: `nginxinc/nginx-unprivileged` ngừng build lại từ 2026-10-19. Image này còn nginx 1.30.6 (4 CRITICAL,
  2 HIGH) và Alpine 3.23. Frontend chuyển sang image chính thức `nginx:1.30-alpine-slim` (nginx 1.30.8, không kèm
  curl/libxml2 nên ít gói hơn). Dockerfile tự cấu hình chạy non-root giống image cũ: bỏ dòng `user`, đưa pid và
  thư mục tạm vào `/tmp`, vẫn cổng 8080 và UID 101. Chạy `apk upgrade` cho mọi gói trừ `nginx`: gói nginx là
  gói của nginx.org, nâng lên thì apk thay bằng gói nginx của Alpine với cấu hình khác. Image cũng nhỏ đi:
  81,9 MB → 46,7 MB.
- **worker**: thêm `apt-get upgrade` (vá `openssl` và `libzstd1`, tức 7 HIGH có bản vá).

Kiểm tra sau khi sửa:

- Chạy thử bằng Docker như trong Pod (rootfs chỉ đọc, `--cap-drop ALL`):
  - frontend chạy UID 101; `/healthz` và route SPA đều trả 200;
  - backend đạt trạng thái `healthy` (HEALTHCHECK gọi `/health/live`).
- Triển khai lên minikube: Ingress HTTPS trả 200 cho cả frontend và `/api/v1/health`.
- Worker chạy image mới chấm 3 job `sample-sum` (C, C++, Python, mỗi job 3 test): cả 3 đều `accepted`, 100 điểm.

## 3. Lỗ hổng được chấp nhận

| Gói | Image | Số lỗ hổng | Lý do |
|---|---|---|---|
| `linux-libc-dev` | worker | 3 CRITICAL, 153 HIGH, chưa có bản vá | Gói chỉ chứa header UAPI của kernel (`/usr/include/linux`, `asm`). `libc6-dev` cần gói này để gcc biên dịch bài C/C++, nên không gỡ được. Gói không chứa mã kernel nào chạy được: CVE của nó là CVE của kernel Linux. Pod Worker chạy trên kernel giả của gVisor (Sentry); kernel thật là kernel của node, được vá bằng cách cập nhật node chứ không phải image |

Quy ước: chỉ thêm ngoại lệ vào `trivy-ignore.rego` khi có lý do kỹ thuật, ghi vào bảng này kèm ngày. Không bỏ
qua theo mã CVE để cho qua cổng kiểm tra.

**HIGH chưa có bản vá trong worker (47)**: các gói hệ thống của Debian 13 (`util-linux`, `mount`, `login`,
`libsqlite3-0`, `ncurses`, `libsystemd0`...), đều đang chờ Debian phát hành bản vá. Mã bài nộp chạy trong
Isolate bên trong gVisor và không có mạng (tiêu chí 6.5). Khi Debian có bản vá, `apt-get upgrade` lúc build sẽ
tự lấy. Không chặn CI vì 7.4 chỉ yêu cầu với mức CRITICAL.

## 4. Chưa làm

- Image bên thứ ba trên cụm (PostgreSQL, Redis, Vault, KEDA, Gatekeeper, cert-manager, Prometheus...) **chưa
  quét**. Đĩa Codespace không đủ chỗ để kéo hết các image này về. Khi nâng phiên bản, quét bằng
  `infrastructure/security/scan-images.sh <image>...` (script nhận image bất kỳ).
- Bước quét trong CI **chưa chạy trên GitHub Actions**: chưa push (chờ chủ repo đồng ý). Trên máy cục bộ đã chạy
  đúng các lệnh đó.
