#!/usr/bin/env bash
# Tiêu chí 7.2: so sánh thông lượng chấm bài khi Worker cố định 1 bản sao và khi KEDA tự co giãn.
#   load-tests/compare-workers.sh            # mặc định BURST=60, REPEATS=2
#
# Các chế độ (đề cương: lượt đo so sánh dùng minReplicaCount=1 để mọi chế độ cùng bắt đầu với 1 Worker đang chạy):
#   fixed1 : ScaledObject min=1, max=1
#   keda2  : ScaledObject min=1, max=2 (= số vCPU của node minikube)
#   keda5  : ScaledObject min=1, max=5 (max như cấu hình cụm)
# Chọn chế độ bằng MODES (mặc định "fixed1 keda2 keda5").
# Mỗi lượt chạy load-tests/run.sh submit-burst <mode>-r<n>; makespan/thông lượng nằm trong db-stats.txt của lượt đó.
# Xen kẽ các chế độ để giảm sai lệch do trạng thái máy thay đổi theo thời gian. Kết thúc (kể cả khi lỗi) trả
# ScaledObject về cấu hình gốc min=0, max=5.
set -euo pipefail

ROOT="$(git rev-parse --show-toplevel)"
NS=cloudjudge-judge
REPEATS="${REPEATS:-2}"
MODES="${MODES:-fixed1 keda2 keda5}"
export BURST="${BURST:-60}"

restore() {
  kubectl -n "$NS" patch scaledobject grading-worker --type merge \
    -p '{"spec":{"minReplicaCount":0,"maxReplicaCount":5}}' >/dev/null
  echo "==> Đã trả ScaledObject về min=0, max=5"
}
trap restore EXIT

set_mode() {
  local max=$1
  kubectl -n "$NS" patch scaledobject grading-worker --type merge \
    -p "{\"spec\":{\"minReplicaCount\":1,\"maxReplicaCount\":$max}}" >/dev/null
}

# Chờ đúng 1 Worker Ready và không còn Worker nào đang dừng (sau lượt KEDA scale lên 5)
wait_one_worker() {
  for _ in $(seq 1 120); do
    local desired ready pods
    desired=$(kubectl -n "$NS" get deploy grading-worker -o jsonpath='{.spec.replicas}')
    ready=$(kubectl -n "$NS" get deploy grading-worker -o jsonpath='{.status.readyReplicas}')
    pods=$(kubectl -n "$NS" get pods -l app.kubernetes.io/name=grading-worker --no-headers 2>/dev/null | wc -l)
    if [[ "$desired" == 1 && "$ready" == 1 && "$pods" == 1 ]]; then return 0; fi
    sleep 5
  done
  echo "Quá 10 phút chưa về 1 Worker" >&2
  return 1
}

for r in $(seq 1 "$REPEATS"); do
  for mode in $MODES; do
    case "$mode" in
      fixed1) set_mode 1 ;;
      keda2) set_mode 2 ;;
      keda5) set_mode 5 ;;
      *) echo "Chế độ không hợp lệ: $mode" >&2; exit 2 ;;
    esac
    echo "==> Lượt $r, chế độ $mode: chờ 1 Worker sẵn sàng"
    wait_one_worker
    sleep 10 # Worker vừa Ready chờ Prometheus scrape lần đầu (WORKER_METRICS_FIRST_SCRAPE_WAIT_S)
    # Lượt không đạt ngưỡng k6 (ví dụ verdict sai) vẫn là số đo: ghi lại rồi chạy tiếp các lượt khác
    WORKER_MODE="$mode" "$ROOT/load-tests/run.sh" submit-burst "$mode-r$r" | tail -12 || true
  done
done
