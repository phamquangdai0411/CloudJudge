# syntax=docker/dockerfile:1
# Build từ thư mục gốc repo:  docker build -f frontend/Dockerfile -t cloudjudge-frontend .

FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY frontend/package.json frontend/package.json
RUN npm ci -w frontend --include-workspace-root=false --ignore-scripts
COPY frontend frontend
RUN npm run build -w frontend

# Image nginx chính thức, nhánh stable, bản slim (không kèm curl/libxml2/module ảnh -> ít gói phải vá).
# Không dùng nginxinc/nginx-unprivileged: image đó ngừng build lại từ 2026-10-19 nên còn nginx 1.30.6 có lỗ
# hổng CRITICAL (tiêu chí 7.4, infrastructure/security/scan-images.sh). Tự chuyển sang chạy non-root giống image đó: bỏ
# `user`, pid và thư mục tạm vào /tmp (Pod mount /tmp là emptyDir, rootfs chỉ đọc).
# `apk upgrade`: lấy bản vá bảo mật của Alpine lúc build — trừ gói nginx (gói của nginx.org; nếu nâng thì apk
# thay bằng gói nginx của Alpine, khác cấu hình). nginx được vá bằng cách build lại với tag 1.30 mới.
FROM nginx:1.30-alpine-slim AS runtime
RUN apk upgrade --no-cache $(apk info | grep -vx nginx) \
 && sed -i -e '/^user /d' -e 's#^pid .*#pid        /tmp/nginx.pid;#' \
      -e '/^http {/a\    client_body_temp_path /tmp/client_temp;\n    proxy_temp_path /tmp/proxy_temp;\n    fastcgi_temp_path /tmp/fastcgi_temp;\n    uwsgi_temp_path /tmp/uwsgi_temp;\n    scgi_temp_path /tmp/scgi_temp;' \
      /etc/nginx/nginx.conf \
 && rm -f /etc/nginx/conf.d/default.conf
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/frontend/dist /usr/share/nginx/html
USER 101
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1
