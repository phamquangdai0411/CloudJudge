#!/bin/sh
set -eu
for dir in /var/local/lib/isolate /run/isolate; do
  mkdir -p "$dir"
  mountpoint -q "$dir" || mount -t tmpfs -o "size=${SANDBOX_TMPFS_SIZE:-256m},mode=755" tmpfs "$dir"
done
exec python -m cloudjudge_worker.runner
