#!/usr/bin/env bash
# Chạy một kịch bản k6 với cụm minikube và lưu kết quả vào load-tests/results/<RUN_ID>/.
#   load-tests/run.sh browse|submit|submit-burst|research-submit [nhãn]
# Biến của kịch bản (SUBMISSIONS, DURATION, BURST, RATE, USERS...) truyền qua môi trường.
#
# Kết quả (tiêu chí 7.1):
#   summary.json      tóm tắt k6 (--summary-export)
#   report.html       báo cáo HTML của k6 web dashboard
#   k6.log            đầu ra k6
#   samples.csv       mỗi 5 s: số Worker (desired/ready), số Pod Backend, độ dài hàng đợi pending
#   db-stats.txt      thống kê từ CSDL cho bài nộp của đúng lần chạy này (makespan, thông lượng, verdict)
#   conditions.txt    điều kiện đo: thời điểm, commit, tài nguyên node, cấu hình scale, phiên bản k6
#   submissions.csv   số liệu thô: mỗi bài nộp của lần chạy một dòng, mốc thời gian do server ghi (không có mã nguồn, email)
#   k6-metrics.csv.gz số liệu thô của k6: mọi mẫu đo (mỗi request, mỗi metric riêng cj_*), nén gzip
set -euo pipefail

SCENARIO="${1:?Dùng: run.sh browse|submit|submit-burst|research-submit [nhãn]}"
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
TARGET_IP="$(minikube -p "${MINIKUBE_PROFILE:-minikube}" ip)"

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
  echo "worker_scaledobject_min_max=$(kubectl -n cloudjudge-judge get scaledobject grading-worker -o jsonpath='{.spec.minReplicaCount}-{.spec.maxReplicaCount}' 2>/dev/null || true)"
  echo "worker_hpa=$(kubectl -n cloudjudge-judge get hpa -o json 2>/dev/null || true)"
  echo "worker_resources=$(kubectl -n cloudjudge-judge get deploy grading-worker -o jsonpath='{range .spec.template.spec.containers[*]}{.name}: {.resources}; {end}')"
  echo "metrics_server_args=$(kubectl -n kube-system get deploy metrics-server -o jsonpath='{.spec.template.spec.containers[0].args}')"
  if [[ "${MINIKUBE_PROFILE:-minikube}" == cloudjudge-* ]] && command -v docker >/dev/null; then
    echo "outer_docker_limits=$(docker inspect --format '{{.HostConfig.NanoCpus}} {{.HostConfig.Memory}}' "$MINIKUBE_PROFILE" 2>/dev/null || true)"
  fi
  echo "backend_hpa_min_max=$(kubectl -n cloudjudge get hpa backend -o jsonpath='{.spec.minReplicas}-{.spec.maxReplicas}')"
  echo "rate_limit_per_min=$(kubectl -n cloudjudge get cm -l app.kubernetes.io/part-of=cloudjudge -o jsonpath='{range .items[*]}{.data.SUBMISSION_RATE_LIMIT_PER_MIN}{end}')"
  echo "pending_before=$(redis_llen "$PENDING_KEY")"
  for v in SUBMISSIONS DURATION BURST RATE USERS WORKER_MODE PROFILE SEED ISOLATED_TEST; do
    [[ -n "${!v:-}" ]] && echo "$v=${!v}"
  done
} > "$OUT/conditions.txt"

# Lấy mẫu trạng thái cụm mỗi 5 s trong lúc chạy
(
  echo "time_utc,worker_desired,worker_ready,backend_ready,pending,inflight"
  while true; do
    printf '%s,%s,%s,%s,%s,%s\n' "$(date -u +%FT%TZ)" \
      "$(kubectl -n cloudjudge-judge get deploy grading-worker -o jsonpath='{.spec.replicas}')" \
      "$(kubectl -n cloudjudge-judge get deploy grading-worker -o jsonpath='{.status.readyReplicas}')" \
      "$(kubectl -n cloudjudge get deploy backend -o jsonpath='{.status.readyReplicas}')" \
      "$(redis_llen "$PENDING_KEY")" \
      "$(redis_llen cloudjudge:grading:inflight)"
    sleep 5
  done
) > "$OUT/samples.csv" &
SAMPLER_PID=$!

echo "==> k6 $SCENARIO -> $OUT"
set +e
SSL_CERT_FILE="$TMP/ca.crt" TARGET_IP="$TARGET_IP" RUN_ID="$RUN_ID" \
  K6_WEB_DASHBOARD=true K6_WEB_DASHBOARD_OPEN=false K6_WEB_DASHBOARD_EXPORT="$OUT/report.html" \
  k6 run --quiet --summary-export "$OUT/summary.json" --out "csv=$OUT/k6-metrics.csv.gz" \
  "$LT/$SCENARIO.js" 2>&1 | tee "$OUT/k6.log"
K6_EXIT=${PIPESTATUS[0]}
set -e
# summary.json chứa setup_data (JWT của tài khoản thử); che token trước khi kết quả được commit
if [[ -s "$OUT/summary.json" ]]; then
  jq '(.setup_data.users[]?.token) |= "REDACTED"' "$OUT/summary.json" > "$TMP/summary.json" &&
    mv "$TMP/summary.json" "$OUT/summary.json"
fi
# Keep sampling after k6: queue must drain and worker desired/ready return to mode minimum.
DRAIN_EXIT=0
DRAIN_DEADLINE=$((SECONDS + ${DRAIN_TIMEOUT_S:-1800}))
if [[ -z "${MIN_WORKERS:-}" ]]; then
  MIN_WORKERS=$(kubectl -n cloudjudge-judge get scaledobject grading-worker -o jsonpath='{.spec.minReplicaCount}' 2>/dev/null || true)
  [[ -n "$MIN_WORKERS" ]] || MIN_WORKERS=$(kubectl -n cloudjudge-judge get hpa grading-worker-cpu -o jsonpath='{.spec.minReplicas}' 2>/dev/null || true)
  MIN_WORKERS="${MIN_WORKERS:-1}"
fi
while true; do
  pending=$(redis_llen "$PENDING_KEY")
  inflight=$(redis_llen cloudjudge:grading:inflight)
  desired=$(kubectl -n cloudjudge-judge get deploy grading-worker -o jsonpath='{.spec.replicas}')
  ready=$(kubectl -n cloudjudge-judge get deploy grading-worker -o jsonpath='{.status.readyReplicas}')
  ready="${ready:-0}"
  if [[ "$pending" == 0 && "$inflight" == 0 && "$desired" == "$MIN_WORKERS" && "$ready" == "$MIN_WORKERS" ]]; then
    # Allow heartbeat-based recovery of a claim without an inflight marker before declaring drain.
    sleep 50
    current_desired=$(kubectl -n cloudjudge-judge get deploy grading-worker -o jsonpath='{.spec.replicas}')
    current_ready=$(kubectl -n cloudjudge-judge get deploy grading-worker -o jsonpath='{.status.readyReplicas}')
    if [[ "$(redis_llen "$PENDING_KEY")" == 0 && "$(redis_llen cloudjudge:grading:inflight)" == 0 && "$current_desired" == "$MIN_WORKERS" && "${current_ready:-0}" == "$MIN_WORKERS" ]]; then break; fi
  fi
  if (( SECONDS >= DRAIN_DEADLINE )); then DRAIN_EXIT=1; break; fi
  sleep 5
done
kill "$SAMPLER_PID" 2>/dev/null || true
echo "drain_exit=$DRAIN_EXIT" >> "$OUT/conditions.txt"
echo "minimum_workers=$MIN_WORKERS" >> "$OUT/conditions.txt"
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
# Số liệu thô từng bài nộp: bảng báo cáo tính từ tệp này (load-tests/summarize_run.py), không đọc từ biểu đồ.
# Chỉ lấy mốc thời gian và kết quả; không xuất mã nguồn, email hay user_id.
kubectl -n cloudjudge exec -i postgres-0 -- sh -c 'psql -X -q -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v run="$1"' \
  sh "k6-$RUN_KEY-%" > "$OUT/submissions.csv" <<'SQL'
COPY (
  SELECT s.id AS submission_id, p.slug AS problem, s.language, s.status, s.passed_count, s.total_count,
         s.max_time_ms, s.max_memory_kb, s.attempt, s.worker_id,
         to_char(s.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at,
         to_char(s.started_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS started_at,
         to_char(s.finished_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS finished_at,
         round(extract(epoch FROM s.started_at - s.created_at) * 1000) AS queue_wait_ms,
         round(extract(epoch FROM s.finished_at - s.started_at) * 1000) AS grading_ms,
         round(extract(epoch FROM s.finished_at - s.created_at) * 1000) AS end_to_end_ms
  FROM submissions s JOIN users u ON u.id = s.user_id JOIN problems p ON p.id = s.problem_id
  WHERE u.email LIKE :'run'
  ORDER BY s.created_at, s.id
) TO STDOUT WITH (FORMAT csv, HEADER true)
SQL
echo "pending_after=$(redis_llen "$PENDING_KEY")" >> "$OUT/conditions.txt"
cat "$OUT/db-stats.txt"
echo "==> Kết quả: $OUT (k6 exit $K6_EXIT)"
if (( K6_EXIT != 0 )); then exit "$K6_EXIT"; fi
exit "$DRAIN_EXIT"
