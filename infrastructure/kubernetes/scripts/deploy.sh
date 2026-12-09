#!/usr/bin/env bash
# Build image, nạp vào minikube, tạo Secret và apply manifest CloudJudge.
# Dùng: infrastructure/kubernetes/scripts/deploy.sh [--skip-build]
set -euo pipefail

ROOT="$(git rev-parse --show-toplevel)"
K8S="$ROOT/infrastructure/kubernetes"
TAG=dev

if [[ "${1:-}" != "--skip-build" ]]; then
  echo "==> Build image (tag :$TAG)"
  docker build -q -f "$ROOT/backend/Dockerfile" -t "cloudjudge-backend:$TAG" "$ROOT"
  docker build -q -f "$ROOT/frontend/Dockerfile" -t "cloudjudge-frontend:$TAG" "$ROOT"
  docker build -q -f "$ROOT/grading-worker/Dockerfile" --target runtime -t "cloudjudge-worker:$TAG" "$ROOT"
fi

echo "==> Nạp image vào minikube"
for img in cloudjudge-backend cloudjudge-frontend cloudjudge-worker; do
  minikube image load --overwrite=true "$img:$TAG"
done

"$K8S/scripts/create-secrets.sh"

echo "==> Apply manifest (overlay minikube)"
kubectl apply -k "$K8S/overlays/minikube"
# RBAC chỉ đọc cho trang "Vận hành trực tiếp" (cần namespace của Gatekeeper và Vault — docs/ops-live-monitoring.md)
if kubectl get ns gatekeeper-system vault >/dev/null 2>&1; then
  kubectl apply -k "$K8S/ops"
else
  echo "  Bỏ qua RBAC trang vận hành: chưa có namespace gatekeeper-system/vault (chạy lại sau setup-vault.sh)"
fi
# Image tag :dev không đổi giữa các lần build -> restart để Pod lấy image mới
kubectl -n cloudjudge rollout restart deployment/backend deployment/frontend >/dev/null

echo "==> Chờ các thành phần sẵn sàng"
kubectl -n cloudjudge rollout status statefulset/postgres --timeout=300s
kubectl -n cloudjudge rollout status statefulset/redis --timeout=300s
kubectl -n cloudjudge rollout status deployment/backend --timeout=180s
kubectl -n cloudjudge rollout status deployment/frontend --timeout=180s
kubectl -n cloudjudge-judge get scaledobject grading-worker

echo
echo "Truy cập: thêm '$(minikube ip) cloudjudge.local' vào /etc/hosts, hoặc:"
echo "  curl -H 'Host: cloudjudge.local' http://$(minikube ip)/api/v1/health"
