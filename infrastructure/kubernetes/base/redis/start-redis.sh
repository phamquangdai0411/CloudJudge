#!/bin/sh
# Khởi động Redis cho CloudJudge: sinh file ACL từ biến môi trường (mật khẩu lưu dạng SHA-256,
# file nằm trong /tmp — emptyDir bộ nhớ, không ghi xuống đĩa), rồi chạy redis-server.
# Dùng chung cho Kubernetes (ConfigMap) và Docker Compose (bind mount).
#
# Người dùng Redis (tài khoản "default" bị tắt — kết nối không xác thực bị từ chối):
#   backend : đọc/ghi mọi khóa cloudjudge:*  (đẩy job, đọc kết quả), không lệnh nguy hiểm
#   worker  : chỉ các list hàng đợi chấm bài, chỉ lệnh list/hash cần thiết (BLMOVE, LREM, ...)
#   keda    : chỉ LLEN trên list chờ — đủ để KEDA đọc độ dài hàng đợi
set -eu

: "${REDIS_BACKEND_PASSWORD:?Thiếu REDIS_BACKEND_PASSWORD}"
: "${REDIS_WORKER_PASSWORD:?Thiếu REDIS_WORKER_PASSWORD}"
: "${REDIS_KEDA_PASSWORD:?Thiếu REDIS_KEDA_PASSWORD}"
P="${REDIS_KEY_PREFIX:-cloudjudge:grading}"

h() { printf '%s' "$1" | sha256sum | cut -d' ' -f1; }

ACL=/tmp/users.acl
umask 077
cat > "$ACL" <<ACLEOF
user default off resetkeys resetchannels -@all
user backend on #$(h "$REDIS_BACKEND_PASSWORD") resetkeys ~cloudjudge:* resetchannels -@all +@connection +@read +@write +@list +@hash +@string +@keyspace -@dangerous
user worker on #$(h "$REDIS_WORKER_PASSWORD") resetkeys ~${P}:pending ~${P}:processing* ~${P}:dead ~${P}:results ~${P}:attempts resetchannels -@all +@connection +blmove +lmove +lrem +lpush +rpush +llen +lrange +lindex +hincrby +hget +hdel -@dangerous (~${P}:heartbeat:* resetchannels +set)
user keda on #$(h "$REDIS_KEDA_PASSWORD") resetkeys ~${P}:pending resetchannels -@all +@connection +llen +type +eval +evalsha -@dangerous
ACLEOF

exec redis-server /etc/redis/redis.conf --aclfile "$ACL" "$@"
