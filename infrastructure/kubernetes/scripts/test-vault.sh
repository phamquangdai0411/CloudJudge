#!/usr/bin/env bash
# Kiểm thử Vault Transit trên cụm đang chạy (sau scripts/setup-vault.sh). Tạo 2 Pod thử trong namespace cloudjudge
# (image Vault có sẵn CLI), xoá khi xong:
#   vault-test-backend : ServiceAccount backend + token projected audience "vault" + nhãn Backend (giống Pod Backend)
#   vault-test-other   : ServiceAccount default, không có nhãn Backend
# Không cần quyền gì trong Vault từ phía người chạy; không đọc secrets/vault-init.json.
set -uo pipefail

NS=cloudjudge
MARK="cloudjudge-vault-test-$(date +%s)-$RANDOM"   # "mã nguồn" thử, để tìm trong audit log
IMG="$(kubectl -n vault get statefulset vault -o jsonpath='{.spec.template.spec.containers[0].image}')"
pass=0
fail=0

result() { # $1 = 1 nếu đạt, $2 = mô tả, $3 = output khi sai
  if [[ "$1" == 1 ]]; then pass=$((pass + 1)); echo "ĐẠT   $2"
  else fail=$((fail + 1)); echo "SAI   $2"; printf '%s\n' "$3" | sed 's/^/      /' | head -8; fi
}
in_pod() { kubectl -n "$NS" exec -i "$1" -- sh -c "$2" 2>&1; }

cleanup() { kubectl -n "$NS" delete pod vault-test-backend vault-test-other --ignore-not-found --wait=false >/dev/null; }
trap cleanup EXIT

# Pod thử mang nhãn Backend để NetworkPolicy cho qua; readiness luôn "chưa sẵn sàng" để Service backend
# không chuyển request thật vào Pod này.
make_pod() { # $1 tên, $2 serviceAccount, $3 nhãn app.kubernetes.io/name
  cat <<EOF
apiVersion: v1
kind: Pod
metadata:
  name: $1
  namespace: $NS
  labels: { app.kubernetes.io/name: $3, cloudjudge.io/test: vault }
spec:
  serviceAccountName: $2
  automountServiceAccountToken: false
  securityContext: { runAsNonRoot: true, runAsUser: 100, runAsGroup: 1000, seccompProfile: { type: RuntimeDefault } }
  containers:
    - name: c
      image: $IMG
      command: [sleep, "600"]
      env:
        - { name: VAULT_ADDR, value: "https://vault.vault.svc:8200" }
        - { name: VAULT_CACERT, value: /etc/cloudjudge/vault-ca/ca.crt }
        - { name: VAULT_CLIENT_TIMEOUT, value: "6s" }
        - { name: VAULT_MAX_RETRIES, value: "0" }
      readinessProbe: { exec: { command: ["false"] }, periodSeconds: 600 }
      resources: { requests: { cpu: 5m, memory: 32Mi }, limits: { memory: 96Mi } }
      securityContext: { allowPrivilegeEscalation: false, readOnlyRootFilesystem: true, capabilities: { drop: [ALL] } }
      volumeMounts:
        - { name: vault-token, mountPath: /var/run/secrets/vault, readOnly: true }
        - { name: vault-ca, mountPath: /etc/cloudjudge/vault-ca, readOnly: true }
  volumes:
    - name: vault-token
      projected: { sources: [{ serviceAccountToken: { path: token, audience: vault, expirationSeconds: 3600 } }] }
    - name: vault-ca
      configMap: { name: vault-ca }
EOF
}

{ make_pod vault-test-backend backend backend; echo "---"; make_pod vault-test-other default vault-test; } \
  | kubectl apply -f - >/dev/null || exit 1
for p in vault-test-backend vault-test-other; do
  kubectl -n "$NS" wait --for=jsonpath='{.status.phase}'=Running "pod/$p" --timeout=120s >/dev/null || exit 1
done

LOGIN='VAULT_TOKEN=$(vault write -field=token auth/kubernetes/login role=backend jwt=@/var/run/secrets/vault/token) || exit 9; export VAULT_TOKEN;'

# 1) Đăng nhập + mã hoá + giải mã
out="$(in_pod vault-test-backend "$LOGIN
  ct=\$(vault write -field=ciphertext transit/encrypt/cloudjudge-source plaintext=\$(printf '%s' '$MARK' | base64)) || exit 1
  echo \"ct=\$ct\"
  vault write -field=plaintext transit/decrypt/cloudjudge-source ciphertext=\"\$ct\" | base64 -d; echo")"
ct="$(sed -n 's/^ct=//p' <<<"$out")"
[[ "$ct" == vault:v*:* && "$(tail -1 <<<"$out")" == "$MARK" ]] && ok=1 || ok=0
result $ok "Backend đăng nhập bằng ServiceAccount, mã hoá rồi giải mã đúng (bản mã: ${ct:0:12}…)" "$out"
[[ "$ct" != *"$MARK"* ]] && ok=1 || ok=0
result $ok "Bản mã không chứa bản rõ" "$ct"

# 2) Token Backend chỉ có encrypt/decrypt/rewrap
for cmd in "vault read transit/keys/cloudjudge-source" \
           "vault write -f transit/keys/cloudjudge-source/rotate" \
           "vault write transit/encrypt/khoa-khac plaintext=YQ==" \
           "vault secrets list" \
           "vault policy read cloudjudge-backend"; do
  out="$(in_pod vault-test-backend "$LOGIN $cmd")"
  [[ "$out" == *"permission denied"* ]] && ok=1 || ok=0
  result $ok "Token Backend bị cấm: $cmd" "$out"
done

# 3) Token sai audience / sai ServiceAccount không đăng nhập được
#    spec = ServiceAccount | audience (rỗng = mặc định của Kubernetes API) | lỗi mong đợi từ Vault
for spec in "backend||invalid audience" "default|vault|service account name not authorized"; do
  IFS='|' read -r sa aud want <<<"$spec"
  out="$(kubectl -n "$NS" create token "$sa" --duration=10m ${aud:+--audience="$aud"} \
    | kubectl -n "$NS" exec -i vault-test-backend -- sh -c 'vault write auth/kubernetes/login role=backend jwt=-' 2>&1)"
  [[ "$out" == *"$want"* ]] && ok=1 || ok=0
  result $ok "Từ chối đăng nhập: ServiceAccount '$sa', audience '${aud:-Kubernetes API}' ($want)" "$out"
done

# 4) Token audience "vault" không dùng được với Kubernetes API
code="$(kubectl -n "$NS" create token backend --audience=vault --duration=10m \
  | sed 's/^/Authorization: Bearer /' \
  | curl -s -o /dev/null -w '%{http_code}' --cacert "$HOME/.minikube/ca.crt" -H @- \
      "https://$(minikube ip):8443/api/v1/namespaces/$NS/pods")"
[[ "$code" == 401 ]] && ok=1 || ok=0
result $ok "Kubernetes API từ chối token audience 'vault' (HTTP $code)" "HTTP $code"

# 5) NetworkPolicy + TLS
out="$(in_pod vault-test-other 'vault status')"
[[ "$out" == *"deadline exceeded"* || "$out" == *"timeout"* ]] && ok=1 || ok=0
result $ok "NetworkPolicy chặn Pod không phải Backend tới Vault" "$out"
out="$(in_pod vault-test-backend 'unset VAULT_CACERT; vault status')"
[[ "$out" == *"certificate"* ]] && ok=1 || ok=0
result $ok "TLS: không có CA của cụm thì client từ chối chứng chỉ Vault" "$out"

# 6) Audit log có ghi thao tác nhưng không chứa mã nguồn (Vault HMAC các trường nhạy cảm)
logs="$(kubectl -n vault logs vault-0 --since=10m 2>/dev/null)"
b64="$(printf '%s' "$MARK" | base64)"
[[ "$logs" == *"transit/encrypt/cloudjudge-source"* && "$logs" != *"$MARK"* && "$logs" != *"$b64"* ]] && ok=1 || ok=0
result $ok "Audit log ghi thao tác encrypt nhưng không chứa bản rõ" "(không in log)"

echo "Kết quả: $pass đạt, $fail sai"
[[ $fail -eq 0 ]]
