#!/usr/bin/env bash
# Dựng HashiCorp Vault + Transit cho CloudJudge (Quyết định phạm vi 2026-12-05; phụ trách: Hân).
# Backend dùng Vault để mã hoá mã nguồn bài nộp trước khi lưu CSDL (tích hợp: Công) — README mục Vault.
#
# Idempotent: lần đầu cài + init + unseal + cấu hình; các lần sau (sau khi Pod Vault hoặc Codespace khởi động
# lại, Vault luôn ở trạng thái sealed) chỉ unseal và áp lại cấu hình. Cần chạy sau setup-minikube.sh (cert-manager).
#
# Bí mật (đều trong secrets/vault-init.json — thư mục secrets/ đã .gitignore, quyền 600):
#  - Khóa unseal. MẤT FILE NÀY = MẤT mọi dữ liệu đã mã hoá. Sao lưu ra nơi an toàn (vd. trình quản lý mật khẩu
#    của nhóm), không gửi qua chat.
#  - Token quản trị "cloudjudge-admin" (policy vault/policy-admin.hcl: chỉ cấu hình Transit/policy Backend/
#    Kubernetes auth/audit, KHÔNG mã hoá/giải mã được). Token periodic 32 ngày, gia hạn mỗi lần chạy script.
#  - Root token KHÔNG được giữ: chỉ dùng lúc init để tạo policy + token quản trị, rồi thu hồi ngay (kể cả khi
#    script lỗi giữa chừng). Vault 2.0 bắt xác thực cho sys/generate-root (HCSEC-2026-08), nên không sinh lại
#    root token từ khóa unseal được — xem README mục Vault nếu mất token quản trị.
#  - Khóa/token chỉ đi qua stdin của `kubectl exec`, không nằm trên dòng lệnh.
set -euo pipefail

VAULT_CHART_VERSION="${VAULT_CHART_VERSION:-0.35.0}"
K8S_DIR="$(cd "$(dirname "$0")/.." && pwd)"
REPO_DIR="$(cd "$K8S_DIR/../.." && pwd)"
INIT_FILE="${VAULT_INIT_FILE:-$REPO_DIR/secrets/vault-init.json}"
NS=vault
POD=vault-0
TRANSIT_KEY=cloudjudge-source
TOKEN=""      # token đang dùng để cấu hình (root lúc init, sau đó là token quản trị)
ROOT_TOKEN="" # chỉ khác rỗng trong lần init

vx() { kubectl -n "$NS" exec -i "$POD" -- "$@"; }
# Chạy lệnh vault với $TOKEN: token là dòng đầu của stdin, phần còn lại của stdin chuyển cho lệnh
vt() { { printf '%s\n' "$TOKEN"; cat; } | vx sh -c 'read -r VAULT_TOKEN; export VAULT_TOKEN; exec "$@"' sh "$@"; }

update_init_file() { # $1 = biểu thức jq
  jq "$1" "$INIT_FILE" >"$INIT_FILE.tmp" && chmod 600 "$INIT_FILE.tmp" && mv "$INIT_FILE.tmp" "$INIT_FILE"
}

cleanup() {
  if [[ -n "$ROOT_TOKEN" ]]; then
    TOKEN="$ROOT_TOKEN"
    vt vault token revoke -self </dev/null >/dev/null 2>&1 || echo "CẢNH BÁO: chưa thu hồi được root token" >&2
  fi
  ROOT_TOKEN=""
  TOKEN=""
}
trap cleanup EXIT

vault_status() { vx vault status -format=json 2>/dev/null || true; } # exit 2 = sealed, vẫn in JSON

echo "==> Namespace vault, chứng chỉ TLS (CA nội bộ), NetworkPolicy"
kubectl apply -f "$K8S_DIR/vault/vault.yaml"
kubectl -n "$NS" wait --for=condition=Ready certificate/vault-tls --timeout=120s

echo "==> Cài Vault (chart $VAULT_CHART_VERSION)"
helm repo add hashicorp https://helm.releases.hashicorp.com >/dev/null 2>&1 || true
helm repo update hashicorp >/dev/null
# Không dùng --wait: Pod chỉ Ready sau khi unseal (bước dưới)
helm upgrade --install vault hashicorp/vault -n "$NS" --version "$VAULT_CHART_VERSION" \
  -f "$K8S_DIR/vault-values.yaml" >/dev/null

status=""
for _ in $(seq 1 100); do
  status="$(vault_status)"
  [[ -n "$status" ]] && break
  sleep 3
done
[[ -n "$status" ]] || { echo "Vault không phản hồi (kubectl -n $NS describe pod $POD)" >&2; exit 1; }

if [[ "$(jq -r .initialized <<<"$status")" != true ]]; then
  if [[ -e "$INIT_FILE" ]]; then
    echo "Vault chưa khởi tạo nhưng đã có $INIT_FILE (của lần cài trước, PVC đã bị xoá?)." >&2
    echo "Chuyển file đó đi nơi khác rồi chạy lại — không ghi đè để tránh mất khóa cũ." >&2
    exit 1
  fi
  echo "==> Khởi tạo Vault (1 khóa unseal) -> $INIT_FILE"
  mkdir -p "$(dirname "$INIT_FILE")"
  chmod 700 "$(dirname "$INIT_FILE")"
  # /workspaces có default ACL nên umask không đủ: tạo file với quyền 600 trước rồi mới ghi
  install -m 600 /dev/null "$INIT_FILE.tmp"
  vx vault operator init -key-shares=1 -key-threshold=1 -format=json >"$INIT_FILE.tmp"
  mv "$INIT_FILE.tmp" "$INIT_FILE"
  status="$(vault_status)"
fi
[[ -r "$INIT_FILE" ]] || { echo "Thiếu $INIT_FILE — không unseal được." >&2; exit 1; }
chmod 600 "$INIT_FILE"

# sys/unseal không cần token. `vault write ... key=-` đọc khóa từ stdin (`vault operator unseal` đòi TTY).
if [[ "$(jq -r .sealed <<<"$status")" == true ]]; then
  echo "==> Unseal"
  jq -r '.unseal_keys_b64[0]' "$INIT_FILE" | vx vault write -format=json sys/unseal key=- >/dev/null
fi
kubectl -n "$NS" wait --for=condition=Ready "pod/$POD" --timeout=120s >/dev/null

# Lần init (hoặc lần trước dừng giữa chừng khi còn root token): tạo policy + token quản trị, rồi bỏ root
if jq -e 'has("root_token")' "$INIT_FILE" >/dev/null; then
  ROOT_TOKEN="$(jq -r .root_token "$INIT_FILE")"
  TOKEN="$ROOT_TOKEN"
  if vt vault token lookup </dev/null >/dev/null 2>&1; then
    echo "==> Tạo policy + token quản trị cloudjudge-admin (rồi thu hồi root token)"
    vt vault policy write cloudjudge-admin - <"$K8S_DIR/vault/policy-admin.hcl" >/dev/null
    admin="$(vt vault token create -orphan -policy=cloudjudge-admin -period=768h \
      -display-name=cloudjudge-admin -format=json </dev/null | jq -r .auth.client_token)"
    [[ "$admin" == hvs.* ]] || { echo "Không tạo được token quản trị" >&2; exit 1; }
    # token đi qua stdin của jq, không qua tham số dòng lệnh
    printf '%s' "$admin" | jq -R -s --slurpfile init "$INIT_FILE" '$init[0] + {admin_token: .}' >"$INIT_FILE.tmp"
    chmod 600 "$INIT_FILE.tmp" && mv "$INIT_FILE.tmp" "$INIT_FILE"
    unset admin
  else
    ROOT_TOKEN=""
  fi
  update_init_file 'del(.root_token)'
  cleanup # thu hồi root token ngay, phần còn lại chỉ dùng token quản trị
fi

TOKEN="$(jq -r '.admin_token // empty' "$INIT_FILE")"
[[ -n "$TOKEN" ]] || { echo "Thiếu admin_token trong $INIT_FILE (xem README mục Vault)." >&2; exit 1; }
vt vault token renew </dev/null >/dev/null \
  || { echo "Token quản trị hết hạn/không hợp lệ (xem README mục Vault)." >&2; exit 1; }

echo "==> Transit engine + khóa $TRANSIT_KEY (aes256-gcm96, tự xoay khóa 90 ngày, không cho xoá/xuất)"
if ! vt vault secrets list -format=json </dev/null | jq -e 'has("transit/")' >/dev/null; then
  vt vault secrets enable transit </dev/null
fi
if ! vt vault read -format=json "transit/keys/$TRANSIT_KEY" </dev/null >/dev/null 2>&1; then
  vt vault write -f "transit/keys/$TRANSIT_KEY" type=aes256-gcm96 </dev/null >/dev/null
fi
vt vault write "transit/keys/$TRANSIT_KEY/config" deletion_allowed=false auto_rotate_period=2160h </dev/null >/dev/null

echo "==> Policy cloudjudge-backend + đăng nhập bằng ServiceAccount cloudjudge/backend"
vt vault policy write cloudjudge-backend - <"$K8S_DIR/vault/policy-backend.hcl"
if ! vt vault auth list -format=json </dev/null | jq -e 'has("kubernetes/")' >/dev/null; then
  vt vault auth enable kubernetes </dev/null
fi
# Vault tự dùng token ServiceAccount của chính nó (ClusterRole system:auth-delegator) để gọi TokenReview
vt vault write auth/kubernetes/config kubernetes_host=https://kubernetes.default.svc </dev/null >/dev/null
# audience=vault: chỉ chấp nhận token projected dành riêng cho Vault (token này không dùng được với kube-apiserver)
vt vault write auth/kubernetes/role/backend \
  bound_service_account_names=backend bound_service_account_namespaces=cloudjudge audience=vault \
  token_policies=cloudjudge-backend token_ttl=1h token_max_ttl=4h </dev/null >/dev/null

echo "==> Audit log ra stdout (dữ liệu nhạy cảm được HMAC, không ghi mã nguồn): kubectl -n $NS logs $POD"
if ! vt vault audit list -format=json </dev/null 2>/dev/null | jq -e 'has("stdout/")' >/dev/null 2>&1; then
  vt vault audit enable -path=stdout file file_path=stdout </dev/null
fi

echo "==> ConfigMap cloudjudge/vault-ca (chứng chỉ CA công khai để Backend xác minh TLS của Vault)"
ca="$(mktemp)"
kubectl -n "$NS" get secret vault-tls -o jsonpath='{.data.ca\.crt}' | base64 -d >"$ca"
kubectl -n cloudjudge create configmap vault-ca --from-file=ca.crt="$ca" --dry-run=client -o yaml | kubectl apply -f -
rm -f "$ca"

echo "Hoàn tất. Vault: https://vault.vault.svc:8200, khóa Transit: $TRANSIT_KEY, role: backend."
echo "Kiểm thử: infrastructure/kubernetes/scripts/test-vault.sh"
