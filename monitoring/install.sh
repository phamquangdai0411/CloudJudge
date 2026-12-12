#!/usr/bin/env bash
# Cài Prometheus + Grafana (kube-prometheus-stack) và dashboard CloudJudge lên cụm hiện tại.
# Cần: helm, kubectl; đã chạy infrastructure/kubernetes/scripts/create-secrets.sh (Secret grafana-admin).
# Dùng: monitoring/install.sh
set -euo pipefail

CHART_VERSION=94.5.0
DIR="$(cd "$(dirname "$0")" && pwd)"

kubectl get namespace monitoring >/dev/null 2>&1 || kubectl create namespace monitoring
kubectl -n monitoring get secret grafana-admin >/dev/null 2>&1 \
  || { echo "Thiếu Secret monitoring/grafana-admin — chạy scripts/create-secrets.sh trước"; exit 1; }

echo "==> kube-prometheus-stack $CHART_VERSION"
helm repo add prometheus-community https://prometheus-community.github.io/helm-charts >/dev/null 2>&1 || true
helm repo update prometheus-community >/dev/null
helm upgrade --install kps prometheus-community/kube-prometheus-stack \
  --version "$CHART_VERSION" -n monitoring -f "$DIR/kube-prometheus-stack-values.yaml" --wait --timeout 10m

echo "==> PodMonitor + dashboard CloudJudge"
kubectl apply -k "$DIR"

cat <<'EOF'
Xong. Prometheus đang thu số liệu; Grafana mặc định TẮT (máy 8 GB không chạy nổi cùng Gatekeeper).
Bật Grafana (tạm tắt Gatekeeper):
  infrastructure/kubernetes/scripts/profile.sh dashboard
Mở Grafana:
  kubectl -n monitoring port-forward svc/kps-grafana 3000:80
  -> http://localhost:3000  (user admin; mật khẩu:
     kubectl -n monitoring get secret grafana-admin -o jsonpath='{.data.admin-password}' | base64 -d)
EOF
