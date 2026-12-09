#!/bin/sh
# Khởi động Redis cho CloudJudge: sinh file ACL từ biến môi trường (mật khẩu lưu dạng SHA-256,
# file nằm trong /tmp — emptyDir bộ nhớ, không ghi xuống đĩa), rồi chạy redis-server.
# Dùng chung cho Kubernetes (ConfigMap) và Docker Compose (bind mount).
#
# Người dùng Redis (tài khoản "default" bị tắt — kết nối không xác thực bị từ chối):
#   backend : đọc/ghi mọi khóa cloudjudge:*  (đẩy job, đọc kết quả), không lệnh nguy hiểm
#   worker  : chỉ các list hàng đợi chấm bài, chỉ lệnh list/hash cần thiết (BLMOVE, LREM, ...); SCAN +
#             EXISTS heartbeat:* cho reaper (thu hồi job của Worker đã chết)
#   keda    : chỉ LLEN trên list chờ và list inflight — đủ để KEDA đọc độ dài hàng đợi
#   metrics : (tuỳ chọn, khi có REDIS_METRICS_PASSWORD) cho redis_exporter — INFO, độ dài list, giá trị
#             heartbeat; KHÔNG đọc được nội dung job (mã nguồn bài nộp), không ghi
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
user worker on #$(h "$REDIS_WORKER_PASSWORD") resetkeys ~${P}:pending ~${P}:processing* ~${P}:dead ~${P}:results ~${P}:attempts ~${P}:inflight resetchannels -@all +@connection +blmove +lmove +lrem +lpush +rpush +llen +lrange +lindex +hincrby +hget +hdel +scan -@dangerous (~${P}:heartbeat:* resetchannels +set +exists)
user keda on #$(h "$REDIS_KEDA_PASSWORD") resetkeys ~${P}:pending ~${P}:inflight resetchannels -@all +@connection +llen +type +eval +evalsha -@dangerous
ACLEOF
# Thứ tự quy tắc ACL có ý nghĩa (áp từ trái sang phải): INFO thuộc nhóm @dangerous nên -@dangerous
# phải đứng TRƯỚC +info, nếu không INFO bị thu hồi và redis_exporter báo redis_up=0.
if [ -n "${REDIS_METRICS_PASSWORD:-}" ]; then
  echo "user metrics on #$(h "$REDIS_METRICS_PASSWORD") resetkeys %R~cloudjudge:* resetchannels -@all +@connection -@dangerous +info +ping +llen +scan +type +select (%R~${P}:heartbeat:* +get +strlen)" >> "$ACL"
fi

exec redis-server /etc/redis/redis.conf --aclfile "$ACL" "$@"
