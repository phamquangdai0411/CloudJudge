#!/usr/bin/env bash
# Điều khiển phép đo A/B Vault (docs/vault-overhead-measurement.md). Chạy tại gốc repo, trong Codespace.
#   ROUNDS=5 bash /tmp/vault-ab.sh          # đo thật: 5 vòng x 2 chế độ, 150 bài / 5 phút
#   SMOKE=1  bash /tmp/vault-ab.sh          # chạy thử cơ chế: 1 lượt vault nhỏ (6 bài / 30 s)
# Mỗi lần chuyển chế độ Backend: tạm dừng KEDA ở 0 Worker (Backend cần thêm 100m CPU để rolling update),
# đổi SOURCE_ENCRYPTION, chờ rollout, bỏ tạm dừng, chờ đúng 1 Worker Ready.
set -uo pipefail
NS=cloudjudge
NSJ=cloudjudge-judge
ROUNDS="${ROUNDS:-5}"
LOG=/tmp/vault-ab.log
INDEX=/tmp/vault-ab-index.txt
export SUBMISSIONS="${SUBMISSIONS:-150}" DURATION="${DURATION:-5m}"

log() { echo "[$(date -u +%T)] $*" | tee -a "$LOG"; }
worker_pods() { kubectl -n "$NSJ" get pods --no-headers 2>/dev/null | wc -l; }
pause_worker() {
  kubectl -n "$NSJ" annotate scaledobject grading-worker autoscaling.keda.sh/paused-replicas=0 --overwrite >/dev/null
  for _ in $(seq 1 60); do [ "$(worker_pods)" = 0 ] && return 0; sleep 5; done
  return 1
}
unpause_worker() { kubectl -n "$NSJ" annotate scaledobject grading-worker autoscaling.keda.sh/paused-replicas- >/dev/null 2>&1; }
wait_one_worker() {
  local r d
  for _ in $(seq 1 120); do
    r=$(kubectl -n "$NSJ" get deploy grading-worker -o jsonpath='{.status.readyReplicas}')
    d=$(kubectl -n "$NSJ" get deploy grading-worker -o jsonpath='{.spec.replicas}')
    if [ "${r:-0}" = 1 ] && [ "${d:-0}" = 1 ] && [ "$(worker_pods)" = 1 ]; then return 0; fi
    sleep 5
  done
  return 1
}
outbox_unpublished() {
  kubectl -n "$NS" exec -i postgres-0 -- sh -c 'psql -X -q -At -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT count(*) FROM outbox_events WHERE published_at IS NULL"'
}

switch_mode() { # $1 = off | vault
  local m=$1 n cur
  log "chuyển sang $m: tạm dừng KEDA ở 0 Worker"
  pause_worker || { log "LỖI: Worker không về 0"; return 1; }
  if [ "$m" = off ]; then
    n=$(outbox_unpublished)
    [ "$n" = 0 ] || { log "LỖI: outbox còn $n sự kiện chưa gửi, không chuyển sang off"; return 1; }
  fi
  kubectl -n "$NS" set env deploy/backend SOURCE_ENCRYPTION="$m" >/dev/null
  kubectl -n "$NS" rollout status deploy/backend --timeout=300s >/dev/null || { log "LỖI: rollout Backend"; return 1; }
  cur=$(kubectl -n "$NS" exec deploy/backend -c backend -- printenv SOURCE_ENCRYPTION)
  [ "$cur" = "$m" ] || { log "LỖI: Backend báo SOURCE_ENCRYPTION=$cur, cần $m"; return 1; }
  unpause_worker
  wait_one_worker || { log "LỖI: Worker không lên đủ 1 bản"; return 1; }
  sleep 60 # Pod Backend mới khởi động xong, Worker nguội
  log "đã ở chế độ $m, 1 Worker Ready"
}

run_one() { # $1 = chế độ, $2 = nhãn vòng
  local m=$1 r=$2 rc d key res
  switch_mode "$m" || return 1
  log "bắt đầu đo $m-$r (SUBMISSIONS=$SUBMISSIONS DURATION=$DURATION)"
  load-tests/run.sh submit "$m-$r" >"/tmp/vault-ab-run-$m-$r.out" 2>&1
  rc=$?
  d=$(ls -d load-tests/results/*-submit-"$m-$r" 2>/dev/null | tail -1)
  key=$(basename "$d" | tr 'A-Z' 'a-z' | sed 's/[^a-z0-9-]/-/g')
  res=$(kubectl -n "$NS" exec -i postgres-0 -- sh -c 'psql -X -q -At -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v run="$1"' sh "k6-$key-%" <<'SQL'
SELECT s.source_encrypted, count(*) FROM submissions s JOIN users u ON u.id = s.user_id WHERE u.email LIKE :'run' GROUP BY 1;
SQL
)
  res=$(echo "$res" | tr '\n' ' ')
  log "xong $m-$r: run.sh exit=$rc thư mục=$d source_encrypted(cờ|số bài)=[$res]"
  echo "$m $r $d exit=$rc enc=[$res]" >>"$INDEX"
}

restore() {
  log "dọn: trả KEDA min=0/max=5, gỡ ghi đè SOURCE_ENCRYPTION"
  kubectl -n "$NSJ" patch scaledobject grading-worker --type merge -p '{"spec":{"minReplicaCount":0,"maxReplicaCount":5}}' >/dev/null
  pause_worker || log "CẢNH BÁO: Worker chưa về 0 khi dọn"
  kubectl -n "$NS" set env deploy/backend SOURCE_ENCRYPTION- >/dev/null
  kubectl -n "$NS" rollout status deploy/backend --timeout=300s >/dev/null || log "CẢNH BÁO: rollout Backend khi dọn chưa xong"
  unpause_worker
  log "đã dọn. SOURCE_ENCRYPTION hiện = $(kubectl -n "$NS" exec deploy/backend -c backend -- printenv SOURCE_ENCRYPTION)"
}
trap restore EXIT

: >"$INDEX"
log "BẮT ĐẦU commit=$(git rev-parse --short HEAD) ROUNDS=$ROUNDS SMOKE=${SMOKE:-0}"
kubectl describe node | grep -A5 'Allocated resources' | grep -E 'cpu|memory' | tee -a "$LOG"
kubectl -n vault exec vault-0 -- vault status -format=json 2>/dev/null | jq -c '{initialized,sealed}' | tee -a "$LOG"
kubectl -n "$NSJ" annotate scaledobject grading-worker autoscaling.keda.sh/paused-replicas=0 --overwrite >/dev/null
kubectl -n "$NSJ" patch scaledobject grading-worker --type merge -p '{"spec":{"minReplicaCount":1,"maxReplicaCount":1}}' >/dev/null

if [ "${SMOKE:-0}" = 1 ]; then
  SUBMISSIONS=6 DURATION=30s run_one vault smoke
  log "SMOKE xong"
  exit 0
fi

for r in $(seq 1 "$ROUNDS"); do
  if [ $((r % 2)) = 1 ]; then order="off vault"; else order="vault off"; fi
  for m in $order; do
    run_one "$m" "r$r" || { log "DỪNG: lỗi ở $m vòng $r"; exit 1; }
  done
done
log "HOÀN TẤT $ROUNDS vòng"
