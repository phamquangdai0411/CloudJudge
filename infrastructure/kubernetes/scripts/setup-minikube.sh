#!/usr/bin/env bash
# Dựng cụm minikube cục bộ cho CloudJudge: Calico (để NetworkPolicy có hiệu lực),
# Ingress NGINX, metrics-server (cho HPA), gVisor (sandbox cho Worker), KEDA (Helm).
# Idempotent — chạy lại an toàn.
set -euo pipefail

KEDA_CHART_VERSION="${KEDA_CHART_VERSION:-2.21.1}"
MINIKUBE_CPUS="${MINIKUBE_CPUS:-2}"
MINIKUBE_MEMORY="${MINIKUBE_MEMORY:-5g}"
GVISOR_RELEASE="${GVISOR_RELEASE:-20261130.0}"

if ! minikube status >/dev/null 2>&1; then
  echo "==> Khởi động minikube (cpus=$MINIKUBE_CPUS, memory=$MINIKUBE_MEMORY, CNI=calico)"
  minikube start --driver=docker --cpus="$MINIKUBE_CPUS" --memory="$MINIKUBE_MEMORY" --cni=calico
else
  echo "==> minikube đang chạy"
fi

echo "==> Bật addon ingress, metrics-server"
minikube addons enable ingress
minikube addons enable metrics-server

echo "==> Cài gVisor $GVISOR_RELEASE (RuntimeClass gvisor cho Worker — ADR-04)"
# Addon gvisor cấu hình containerd + tạo RuntimeClass, NHƯNG tải runsc từ đường dẫn "latest" đã bị
# bỏ và lưu trang lỗi thành file chương trình (research/spike-gvisor-isolate.md, thử A).
# => bật addon rồi ghi đè binary bằng bản cố định đã kiểm tra SHA-512.
minikube addons enable gvisor
kubectl -n kube-system wait --for=condition=Ready pod/gvisor --timeout=300s
if ! minikube ssh -- "/usr/bin/runsc --version 2>/dev/null | grep -q release-$GVISOR_RELEASE"; then
  work="$(mktemp -d)"
  url="https://storage.googleapis.com/gvisor/releases/release/$GVISOR_RELEASE/x86_64"
  curl -fsSL -o "$work/gvisor.tar.bz2" "$url/gvisor.tar.bz2"
  curl -fsSL -o "$work/gvisor.tar.bz2.sha512" "$url/gvisor.tar.bz2.sha512"
  (cd "$work" && sha512sum -c gvisor.tar.bz2.sha512)
  tar -xjf "$work/gvisor.tar.bz2" -C "$work"
  docker cp "$work/runsc" minikube:/usr/bin/runsc
  docker cp "$work/containerd-shim-runsc-v1" minikube:/usr/bin/containerd-shim-runsc-v1
  docker cp "$work/gvisor-bin" minikube:/usr/bin/gvisor-bin
  rm -rf "$work"
fi
minikube ssh -- /usr/bin/runsc --version | head -1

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
