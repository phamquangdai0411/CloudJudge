#!/usr/bin/env bash
# Chạy một kịch bản k6 với cụm minikube và lưu kết quả vào load-tests/results/<RUN_ID>/.
#   load-tests/run.sh browse|submit|submit-burst [nhãn]
# Biến của kịch bản (SUBMISSIONS, DURATION, BURST, RATE, USERS...) truyền qua môi trường.
#
# Kết quả (tiêu chí 7.1):
#   summary.json      tóm tắt k6 (--summary-export)
#   report.html       báo cáo HTML của k6 web dashboard
#   k6.log            đầu ra k6
#   samples.csv       mỗi 5 s: số Worker (desired/ready), số Pod Backend, độ dài hàng đợi pending
#   db-stats.txt      thống kê từ CSDL cho bài nộp của đúng lần chạy này (makespan, thông lượng, verdict)
#   conditions.txt    điều kiện đo: thời điểm, commit, tài nguyên node, cấu hình scale, phiên bản k6
set -euo pipefail

SCENARIO="${1:?Dùng: run.sh browse|submit|submit-burst [nhãn]}"
LABEL="${2:-}"
ROOT="$(git rev-parse --show-toplevel)"
LT="$ROOT/load-tests"
[[ -f "$LT/$SCENARIO.js" ]] || { echo "Không có kịch bản $SCENARIO.js" >&2; exit 2; }
command -v k6 >/dev/null || { echo "Cần cài k6 (load-tests/README.md mục 1)" >&2; exit 2; }

RUN_ID="$(date -u +%Y%m%dT%H%M%SZ)-$SCENARIO${LABEL:+-$LABEL}"
OUT="$LT/results/$RUN_ID"
mkdir -p "$OUT"
TMP="$(mktemp -d)"
trap 'kill "${SAMPLER_PID:-}" 2>/dev/null || true; rm -rf "$TMP"' EXIT

# CA của cụm (cert-manager) để k6 kiểm tra TLS của Ingress thật, không tắt xác minh chứng chỉ
kubectl -n cert-manager get secret cloudjudge-ca -o jsonpath='{.data.ca\.crt}' | base64 -d > "$TMP/ca.crt"
TARGET_IP="$(minikube ip)"

PENDING_KEY=cloudjudge:grading:pending
redis_llen() {
  # Mật khẩu user keda (chỉ LLEN) đi qua stdin, không nằm trên dòng lệnh
  kubectl -n cloudjudge get secret cloudjudge-redis-users -o jsonpath='{.data.keda}' | base64 -d |
    kubectl -n cloudjudge exec -i redis-0 -c redis -- sh -c \
      'REDISCLI_AUTH="$(cat)" redis-cli --no-auth-warning --user keda LLEN '"$1" 2>/dev/null || echo NA
}

{
  echo "run_id=$RUN_ID"
  echo "scenario=$SCENARIO"
  echo "started_utc=$(date -u +%FT%TZ)"
  echo "git_commit=$(git -C "$ROOT" rev-parse --short HEAD)$(git -C "$ROOT" diff --quiet || echo '-dirty')"
  echo "k6=$(k6 version | head -1)"
  echo "host_cpus=$(nproc) host_mem=$(free -g | awk '/Mem:/{print $2}')G"
  echo "minikube_node=$(kubectl get node -o jsonpath='{.items[0].status.capacity.cpu} CPU, {.items[0].status.capacity.memory}')"
  echo "worker_scaledobject_min_max=$(kubectl -n cloudjudge-judge get scaledobject grading-worker -o jsonpath='{.spec.minReplicaCount}-{.spec.maxReplicaCount}')"
  echo "worker_resources=$(kubectl -n cloudjudge-judge get deploy grading-worker -o jsonpath='{.spec.template.spec.containers[0].resources}')"
  echo "backend_hpa_min_max=$(kubectl -n cloudjudge get hpa backend -o jsonpath='{.spec.minReplicas}-{.spec.maxReplicas}')"
  echo "rate_limit_per_min=$(kubectl -n cloudjudge get cm -l app.kubernetes.io/part-of=cloudjudge -o jsonpath='{range .items[*]}{.data.SUBMISSION_RATE_LIMIT_PER_MIN}{end}')"
  echo "pending_before=$(redis_llen "$PENDING_KEY")"
  for v in SUBMISSIONS DURATION BURST RATE USERS WORKER_MODE; do
    [[ -n "${!v:-}" ]] && echo "$v=${!v}"
  done
} > "$OUT/conditions.txt"

# Lấy mẫu trạng thái cụm mỗi 5 s trong lúc chạy
(
  echo "time_utc,worker_desired,worker_ready,backend_ready,pending"
  while true; do
    printf '%s,%s,%s,%s,%s\n' "$(date -u +%T)" \
      "$(kubectl -n cloudjudge-judge get deploy grading-worker -o jsonpath='{.spec.replicas}')" \
      "$(kubectl -n cloudjudge-judge get deploy grading-worker -o jsonpath='{.status.readyReplicas}')" \
      "$(kubectl -n cloudjudge get deploy backend -o jsonpath='{.status.readyReplicas}')" \
      "$(redis_llen "$PENDING_KEY")"
    sleep 5
  done
) > "$OUT/samples.csv" &
SAMPLER_PID=$!

echo "==> k6 $SCENARIO -> $OUT"
set +e
SSL_CERT_FILE="$TMP/ca.crt" TARGET_IP="$TARGET_IP" RUN_ID="$RUN_ID" \
  K6_WEB_DASHBOARD=true K6_WEB_DASHBOARD_OPEN=false K6_WEB_DASHBOARD_EXPORT="$OUT/report.html" \
  k6 run --quiet --summary-export "$OUT/summary.json" "$LT/$SCENARIO.js" 2>&1 | tee "$OUT/k6.log"
K6_EXIT=${PIPESTATUS[0]}
set -e
kill "$SAMPLER_PID" 2>/dev/null || true
echo "finished_utc=$(date -u +%FT%TZ)" >> "$OUT/conditions.txt"
echo "k6_exit=$K6_EXIT" >> "$OUT/conditions.txt"

# Thống kê từ CSDL cho bài nộp của lần chạy này (email k6-<run_id>-*). Mốc thời gian do server ghi.
RUN_KEY="$(echo "$RUN_ID" | tr 'A-Z' 'a-z' | sed 's/[^a-z0-9-]/-/g')"
kubectl -n cloudjudge exec -i postgres-0 -- sh -c 'psql -X -q -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v run="$1"' \
  sh "k6-$RUN_KEY-%" > "$OUT/db-stats.txt" <<'SQL'
\pset footer off
WITH s AS (
  SELECT s.* FROM submissions s JOIN users u ON u.id = s.user_id WHERE u.email LIKE :'run'
)
SELECT count(*) AS submissions,
       count(*) FILTER (WHERE finished_at IS NOT NULL) AS finished,
       round(extract(epoch FROM max(finished_at) - min(created_at))::numeric, 1) AS makespan_s,
       round((count(*) FILTER (WHERE finished_at IS NOT NULL) * 60.0
              / NULLIF(extract(epoch FROM max(finished_at) - min(created_at)), 0))::numeric, 1) AS throughput_per_min,
       round(avg(extract(epoch FROM started_at - created_at))::numeric, 2) AS avg_queue_wait_s,
       round((percentile_cont(0.95) WITHIN GROUP (ORDER BY extract(epoch FROM started_at - created_at)))::numeric, 2) AS p95_queue_wait_s,
       round(avg(extract(epoch FROM finished_at - started_at))::numeric, 2) AS avg_grading_s,
       count(DISTINCT worker_id) AS workers_used
FROM s;
SELECT status, count(*) FROM (
  SELECT s.status FROM submissions s JOIN users u ON u.id = s.user_id WHERE u.email LIKE :'run'
) x GROUP BY status ORDER BY status;
SQL
echo "pending_after=$(redis_llen "$PENDING_KEY")" >> "$OUT/conditions.txt"
cat "$OUT/db-stats.txt"
echo "==> Kết quả: $OUT (k6 exit $K6_EXIT)"
exit "$K6_EXIT"
