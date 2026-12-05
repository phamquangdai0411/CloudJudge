#!/usr/bin/env bash
# Quét lỗ hổng các image CloudJudge bằng Trivy (tiêu chí 7.4: không có lỗ hổng CRITICAL chưa xử lý).
#   infrastructure/security/scan-images.sh                 # quét cloudjudge-{backend,frontend,worker}:dev
#   TAG=ci infrastructure/security/scan-images.sh          # tag khác
#   infrastructure/security/scan-images.sh img1 img2 ...   # image bất kỳ
# Thoát 1 nếu còn lỗ hổng CRITICAL không nằm trong trivy-ignore.rego. HIGH chỉ báo cáo (số có bản vá / chưa có).
# Báo cáo JSON đầy đủ ghi vào $OUT_DIR (mặc định thư mục tạm, không commit).
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
TAG="${TAG:-dev}"
OUT_DIR="${OUT_DIR:-$(mktemp -d)}"
mkdir -p "$OUT_DIR"
command -v trivy >/dev/null || { echo "Chưa cài trivy — xem infrastructure/security/README.md" >&2; exit 2; }
command -v jq >/dev/null || { echo "Cần jq" >&2; exit 2; }

if [[ $# -gt 0 ]]; then images=("$@")
else images=("cloudjudge-backend:$TAG" "cloudjudge-frontend:$TAG" "cloudjudge-worker:$TAG"); fi

echo "Trivy $(trivy --version | awk '/^Version/{print $2}'), báo cáo JSON: $OUT_DIR"
printf '%-32s %-14s %9s %16s %16s\n' IMAGE OS CRITICAL "HIGH có bản vá" "HIGH chưa vá"
failed=0
for img in "${images[@]}"; do
  out="$OUT_DIR/$(tr '/:' '__' <<<"$img").json"
  trivy image --quiet --scanners vuln --severity CRITICAL,HIGH \
    --ignore-policy "$HERE/trivy-ignore.rego" --format json -o "$out" "$img"
  read -r os crit hfix hnofix < <(jq -r '
    [.Results[]?.Vulnerabilities[]?] as $v
    | [ (.Metadata.OS | "\(.Family // "-")-\(.Name // "")"),
        ($v | map(select(.Severity == "CRITICAL")) | length),
        ($v | map(select(.Severity == "HIGH" and (.FixedVersion // "") != "")) | length),
        ($v | map(select(.Severity == "HIGH" and (.FixedVersion // "") == "")) | length) ] | @tsv' "$out")
  printf '%-32s %-14s %9s %16s %16s\n' "$img" "$os" "$crit" "$hfix" "$hnofix"
  if [[ "$crit" != 0 ]]; then
    failed=1
    jq -r '.Results[]?.Vulnerabilities[]? | select(.Severity == "CRITICAL")
      | "    CRITICAL \(.VulnerabilityID) \(.PkgName) \(.InstalledVersion) -> \(.FixedVersion // "chưa có bản vá")"' "$out"
  fi
done

if [[ $failed -eq 1 ]]; then echo "SAI: còn lỗ hổng CRITICAL chưa xử lý"; exit 1; fi
echo "ĐẠT: không có lỗ hổng CRITICAL chưa xử lý"
