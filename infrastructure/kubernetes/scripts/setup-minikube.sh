#!/usr/bin/env bash
# Dựng cụm minikube cục bộ cho CloudJudge: Calico (để NetworkPolicy có hiệu lực),
# Ingress NGINX, metrics-server (cho HPA), KEDA (Helm). Idempotent — chạy lại an toàn.
set -euo pipefail

KEDA_CHART_VERSION="${KEDA_CHART_VERSION:-2.21.1}"
MINIKUBE_CPUS="${MINIKUBE_CPUS:-2}"
MINIKUBE_MEMORY="${MINIKUBE_MEMORY:-5g}"

if ! minikube status >/dev/null 2>&1; then
  echo "==> Khởi động minikube (cpus=$MINIKUBE_CPUS, memory=$MINIKUBE_MEMORY, CNI=calico)"
  minikube start --driver=docker --cpus="$MINIKUBE_CPUS" --memory="$MINIKUBE_MEMORY" --cni=calico
else
  echo "==> minikube đang chạy"
fi

echo "==> Bật addon ingress, metrics-server"
minikube addons enable ingress
minikube addons enable metrics-server

echo "==> Gắn nhãn node chấm bài (cloudjudge.io/judge=true)"
kubectl label node minikube cloudjudge.io/judge=true --overwrite

echo "==> Cài KEDA $KEDA_CHART_VERSION"
helm repo add kedacore https://kedacore.github.io/charts >/dev/null 2>&1 || true
helm repo update kedacore >/dev/null
helm upgrade --install keda kedacore/keda --namespace keda --create-namespace \
  --version "$KEDA_CHART_VERSION" -f "$(dirname "$0")/../keda-values.yaml" --wait --timeout 5m >/dev/null

echo "==> Chờ ingress controller sẵn sàng"
kubectl -n ingress-nginx wait --for=condition=Available deployment/ingress-nginx-controller --timeout=300s

echo "Hoàn tất. Tiếp theo: infrastructure/kubernetes/scripts/deploy.sh"
