#!/usr/bin/env bash
# Kiểm thử luật OPA Gatekeeper trên cụm đang chạy, bằng `kubectl apply --dry-run=server`
# (đi qua admission webhook nhưng KHÔNG tạo tài nguyên thật).
# Mỗi file trong policies/tests/ ghi kết quả mong đợi ở annotation policy-test/expect:
#   "allow"              -> phải được chấp nhận
#   "deny <tên luật>"    -> phải bị Gatekeeper từ chối bởi đúng luật đó (không tính bị PSA chặn)
# Dùng: infrastructure/kubernetes/scripts/test-policies.sh
set -uo pipefail

DIR="$(cd "$(dirname "$0")/../policies/tests" && pwd)"
pass=0
fail=0
for f in "$DIR"/*.yaml; do
  expect="$(sed -n 's/^ *policy-test\/expect: *"\(.*\)"$/\1/p' "$f")"
  out="$(kubectl apply --dry-run=server -f "$f" 2>&1)"
  rc=$?
  case "$expect" in
    allow)
      [[ $rc -eq 0 ]] && ok=1 || ok=0 ;;
    "deny "*)
      rule="${expect#deny }"
      [[ $rc -ne 0 && "$out" == *"validation.gatekeeper.sh"* && "$out" == *"[$rule]"* ]] && ok=1 || ok=0 ;;
    *)
      echo "Thiếu annotation policy-test/expect trong $f"; ok=0 ;;
  esac
  if [[ $ok -eq 1 ]]; then
    pass=$((pass + 1)); echo "ĐẠT   $(basename "$f")  ($expect)"
  else
    fail=$((fail + 1)); echo "SAI   $(basename "$f")  (mong đợi: $expect)"; echo "$out" | sed 's/^/      /'
  fi
done
echo "Kết quả: $pass đạt, $fail sai"
[[ $fail -eq 0 ]]
