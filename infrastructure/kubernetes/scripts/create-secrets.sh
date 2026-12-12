#!/usr/bin/env bash
# Tạo/cập nhật Kubernetes Secret từ file .env (không commit). Giá trị được truyền qua stdin
# (--from-env-file=/dev/stdin) để không xuất hiện trên dòng lệnh (ps).
# Mật khẩu chỉ gồm ký tự an toàn cho URL (vd. openssl rand -hex 24).
# Mật khẩu Redis để trống trong .env -> dùng lại giá trị đang có trong cụm, nếu chưa có thì sinh ngẫu nhiên.
set -euo pipefail

ENV_FILE="${1:-$(git rev-parse --show-toplevel)/.env}"
[[ -f "$ENV_FILE" ]] || { echo "Không tìm thấy $ENV_FILE (cp .env.example .env)"; exit 1; }

set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a

: "${POSTGRES_PASSWORD:?Cần POSTGRES_PASSWORD trong .env}"
POSTGRES_USER="${POSTGRES_USER:-cloudjudge}"
POSTGRES_DB="${POSTGRES_DB:-cloudjudge}"
REDIS_HOST_K8S="redis.cloudjudge.svc.cluster.local:6379"

# $1 tên biến, $2 namespace, $3 secret, $4 key, $5 lệnh sinh giá trị mới
reuse_or_generate() {
  local name="$1" val="${!1:-}"
  if [[ -z "$val" ]]; then
    val="$(kubectl -n "$2" get secret "$3" -o "jsonpath={.data.$4}" 2>/dev/null | base64 -d || true)"
  fi
  if [[ -z "$val" ]]; then
    val="$(eval "$5")"
    echo "Lưu ý: .env chưa có $name — đã sinh ngẫu nhiên cho cụm."
  fi
  printf -v "$name" '%s' "$val"
}

reuse_or_generate JWT_SECRET cloudjudge cloudjudge-backend JWT_SECRET "openssl rand -base64 48 | tr -d '\n'"
reuse_or_generate REDIS_BACKEND_PASSWORD cloudjudge cloudjudge-redis-users backend "openssl rand -hex 24"
reuse_or_generate REDIS_WORKER_PASSWORD cloudjudge cloudjudge-redis-users worker "openssl rand -hex 24"
reuse_or_generate REDIS_KEDA_PASSWORD cloudjudge cloudjudge-redis-users keda "openssl rand -hex 24"
reuse_or_generate REDIS_METRICS_PASSWORD cloudjudge cloudjudge-redis-users metrics "openssl rand -hex 24"
reuse_or_generate GRAFANA_ADMIN_PASSWORD monitoring grafana-admin admin-password "openssl rand -hex 16"

for v in POSTGRES_PASSWORD POSTGRES_USER REDIS_BACKEND_PASSWORD REDIS_WORKER_PASSWORD REDIS_KEDA_PASSWORD REDIS_METRICS_PASSWORD; do
  [[ "${!v}" =~ ^[A-Za-z0-9._~-]+$ ]] || { echo "$v chứa ký tự cần URL-encode — hãy dùng openssl rand -hex 24"; exit 1; }
done

# Biến môi trường của Backend. ADMIN_EMAIL + ADMIN_PASSWORD (.env, tuỳ chọn) để Backend tự tạo tài khoản admin đầu
# tiên khi khởi động (chỉ tạo khi chưa có, không đổi mật khẩu của tài khoản đã tồn tại). Thiếu một trong hai: bỏ qua.
backend_env() {
  printf 'DATABASE_URL=%s\nREDIS_URL=%s\nJWT_SECRET=%s\n' "$PG_URL" "$REDIS_URL_BACKEND" "$JWT_SECRET"
  if [[ -n "${ADMIN_EMAIL:-}" && -n "${ADMIN_PASSWORD:-}" ]]; then
    [[ "${#ADMIN_PASSWORD}" -ge 12 ]] || { echo "ADMIN_PASSWORD phải dài ít nhất 12 ký tự" >&2; return 1; }
    [[ "$ADMIN_PASSWORD" != *$'\n'* && "$ADMIN_EMAIL" != *$'\n'* ]] || { echo "ADMIN_* không được xuống dòng" >&2; return 1; }
    printf 'ADMIN_EMAIL=%s\nADMIN_PASSWORD=%s\nADMIN_FULL_NAME=%s\n' "$ADMIN_EMAIL" "$ADMIN_PASSWORD" "${ADMIN_FULL_NAME:-Quản trị viên}"
  elif [[ -n "${ADMIN_EMAIL:-}${ADMIN_PASSWORD:-}" ]]; then
    echo "Lưu ý: cần cả ADMIN_EMAIL và ADMIN_PASSWORD mới tạo admin; bỏ qua." >&2
  fi
}

PG_URL="postgresql://${POSTGRES_USER}:${POSTGRES_PASSWORD}@postgres.cloudjudge.svc.cluster.local:5432/${POSTGRES_DB}"
REDIS_URL_BACKEND="redis://backend:${REDIS_BACKEND_PASSWORD}@${REDIS_HOST_K8S}/0"
REDIS_URL_WORKER="redis://worker:${REDIS_WORKER_PASSWORD}@${REDIS_HOST_K8S}/0"

apply_secret() { # $1 namespace, $2 tên, stdin: nội dung env-file
  kubectl -n "$1" create secret generic "$2" --from-env-file=/dev/stdin \
    --dry-run=client -o yaml | kubectl apply -f - >/dev/null
  echo "  secret $1/$2"
}

kubectl apply -f "$(dirname "$0")/../base/namespaces.yaml" >/dev/null
echo "==> Tạo Secret"
printf 'POSTGRES_USER=%s\nPOSTGRES_PASSWORD=%s\nPOSTGRES_DB=%s\n' \
  "$POSTGRES_USER" "$POSTGRES_PASSWORD" "$POSTGRES_DB" | apply_secret cloudjudge cloudjudge-postgres
printf 'backend=%s\nworker=%s\nkeda=%s\nmetrics=%s\n' \
  "$REDIS_BACKEND_PASSWORD" "$REDIS_WORKER_PASSWORD" "$REDIS_KEDA_PASSWORD" "$REDIS_METRICS_PASSWORD" \
  | apply_secret cloudjudge cloudjudge-redis-users
BACKEND_ENV="$(backend_env)"   # kiểm tra xong mới gọi kubectl: ADMIN_* sai thì dừng, không áp dụng Secret dở dang
printf '%s\n' "$BACKEND_ENV" | apply_secret cloudjudge cloudjudge-backend
printf 'REDIS_URL=%s\n' "$REDIS_URL_WORKER" | apply_secret cloudjudge-judge cloudjudge-worker
printf 'username=keda\npassword=%s\n' "$REDIS_KEDA_PASSWORD" | apply_secret cloudjudge-judge keda-redis
kubectl create namespace monitoring --dry-run=client -o yaml | kubectl apply -f - >/dev/null
printf 'admin-user=admin\nadmin-password=%s\n' "$GRAFANA_ADMIN_PASSWORD" | apply_secret monitoring grafana-admin
