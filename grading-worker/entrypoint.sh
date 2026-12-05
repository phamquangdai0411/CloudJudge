#!/bin/sh
# Khởi động Worker. Khi chạy bằng root (Pod gVisor — ADR-04): mount tmpfs cho thư mục box và
# lock của Isolate. Lý do: overlay/9p của gVisor trả st_dev khác nhau cho từng file, Isolate từ
# chối ("Unexpected mountpoint") — research/spike-gvisor-isolate.md, thử C.
set -eu
if [ "$(id -u)" = "0" ]; then
  for dir in /var/local/lib/isolate /run/isolate; do
    mkdir -p "$dir"
    mountpoint -q "$dir" || mount -t tmpfs -o "size=${SANDBOX_TMPFS_SIZE:-512m},mode=755" tmpfs "$dir"
  done
fi
exec cloudjudge-worker "$@"
