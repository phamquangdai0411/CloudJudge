#!/usr/bin/env bash
# Chuyển chế độ chạy cụm trên máy 8 GB RAM (GitHub Codespaces 2 vCPU):
# Grafana và OPA Gatekeeper KHÔNG chạy đồng thời được — đo 2026-12-05: bật cả hai thì Grafana không Ready
# sau 14 phút, áp lực IO ~99%, Codespace tự khởi động lại; tắt Gatekeeper thì Grafana Ready sau ~174 s.
#
#   profile.sh policies   (mặc định sau setup) Gatekeeper chạy, Grafana tắt. Prometheus vẫn thu số liệu.
#   profile.sh dashboard  Grafana chạy để xem dashboard (6.4), Gatekeeper tắt.
#                         failurePolicy=Ignore -> trong lúc này luật Pod KHÔNG được kiểm tra.
#   profile.sh status     Xem chế độ hiện tại.
#
# Luôn tắt thành phần này xong hẳn rồi mới bật thành phần kia để không có lúc cả hai cùng khởi động.
set -euo pipefail

GK_NS=gatekeeper-system
GK_DEPLOYS=(gatekeeper-controller-manager gatekeeper-audit)
GF_NS=monitoring
GF_DEPLOY=kps-grafana

replicas() { kubectl -n "$1" get deploy "$2" -o jsonpath='{.spec.replicas}' 2>/dev/null || echo "-"; }

stop_gatekeeper() {
  echo "==> Tắt Gatekeeper"
  for d in "${GK_DEPLOYS[@]}"; do kubectl -n "$GK_NS" scale deploy "$d" --replicas=0 >/dev/null; done
  kubectl -n "$GK_NS" wait --for=delete pod -l gatekeeper.sh/system=yes --timeout=180s >/dev/null 2>&1 || true
}

start_gatekeeper() {
  echo "==> Bật Gatekeeper"
  for d in "${GK_DEPLOYS[@]}"; do kubectl -n "$GK_NS" scale deploy "$d" --replicas=1 >/dev/null; done
  for d in "${GK_DEPLOYS[@]}"; do kubectl -n "$GK_NS" rollout status deploy "$d" --timeout=600s; done
}

stop_grafana() {
  echo "==> Tắt Grafana"
  kubectl -n "$GF_NS" scale deploy "$GF_DEPLOY" --replicas=0 >/dev/null
  kubectl -n "$GF_NS" wait --for=delete pod -l app.kubernetes.io/name=grafana --timeout=180s >/dev/null 2>&1 || true
}

start_grafana() {
  echo "==> Bật Grafana (khởi động mất vài phút trên node 2 vCPU)"
  kubectl -n "$GF_NS" scale deploy "$GF_DEPLOY" --replicas=1 >/dev/null
  kubectl -n "$GF_NS" rollout status deploy "$GF_DEPLOY" --timeout=900s
}

case "${1:-status}" in
  policies)
    kubectl -n "$GF_NS" get deploy "$GF_DEPLOY" >/dev/null 2>&1 && stop_grafana
    start_gatekeeper
    echo "Chế độ policies: Gatekeeper đang kiểm tra Pod. Kiểm thử: infrastructure/kubernetes/scripts/test-policies.sh"
    ;;
  dashboard)
    stop_gatekeeper
    start_grafana
    echo "Chế độ dashboard: CHÚ Ý — luật Gatekeeper đang tắt. Quay lại: $0 policies"
    echo "Mở Grafana: kubectl -n $GF_NS port-forward svc/$GF_DEPLOY 3000:80  ->  http://localhost:3000"
    ;;
  status)
    echo "Gatekeeper: controller=$(replicas "$GK_NS" gatekeeper-controller-manager) audit=$(replicas "$GK_NS" gatekeeper-audit)"
    echo "Grafana:    $(replicas "$GF_NS" "$GF_DEPLOY")"
    ;;
  *)
    echo "Dùng: $0 policies|dashboard|status" >&2
    exit 2
    ;;
esac
