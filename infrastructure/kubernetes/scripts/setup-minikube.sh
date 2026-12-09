#!/usr/bin/env bash
# Dựng cụm minikube cục bộ cho CloudJudge: Calico (để NetworkPolicy có hiệu lực),
# Ingress NGINX, metrics-server (cho HPA), gVisor (sandbox cho Worker), KEDA, cert-manager (TLS),
# OPA Gatekeeper + luật Pod (policies/).
# Idempotent — chạy lại an toàn. Sau khi Codespace/máy khởi động lại: chạy lại script này.
set -euo pipefail

KEDA_CHART_VERSION="${KEDA_CHART_VERSION:-2.21.1}"
MINIKUBE_CPUS="${MINIKUBE_CPUS:-2}"
MINIKUBE_MEMORY="${MINIKUBE_MEMORY:-5g}"
GVISOR_RELEASE="${GVISOR_RELEASE:-20261130.0}"
CERT_MANAGER_VERSION="${CERT_MANAGER_VERSION:-v1.21.3}"
GATEKEEPER_VERSION="${GATEKEEPER_VERSION:-3.23.1}"
K8S_DIR="$(cd "$(dirname "$0")/.." && pwd)"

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
# KHÔNG dùng addon gvisor của minikube, vì 2 lỗi đã gặp (2026-12-05):
#  1. Tải runsc từ đường dẫn "latest" đã bị bỏ -> lưu trang lỗi XML thành file chương trình
#     (exec format error; research/spike-gvisor-isolate.md, thử A).
#  2. Mỗi lần Pod addon khởi động (minikube start, addons enable) lại chèn bảng runsc vào
#     /etc/containerd/config.toml mà không kiểm tra -> bảng TOML trùng -> containerd không chạy,
#     node NotReady ("toml: table runsc already exists").
# Ngoài ra Pod addon là Pod privileged mount hostPath — bỏ đi cũng bớt bề mặt tấn công.
if [[ "$(minikube addons list -o json | jq -r '.gvisor.Status')" == "enabled" ]]; then
  minikube addons disable gvisor
  # Pod addon khôi phục config containerd khi bị dừng -> chờ nó biến mất hẳn rồi mới tự cấu hình
  kubectl -n kube-system wait --for=delete pod/gvisor --timeout=180s || true
fi

# 1) Binary cố định, kiểm tra SHA-512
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
minikube ssh -- /usr/bin/runsc --version | awk 'NR==1'  # awk đọc hết đầu vào: head -1 đóng ống sớm -> SIGPIPE (exit 141) với pipefail

# 2) Cấu hình containerd: đúng MỘT bảng runtime runsc (xoá bảng trùng nếu có, thêm nếu thiếu)
docker exec -i minikube sh -s <<'SH'
set -eu
cfg=/etc/containerd/config.toml
awk '/^\[/ { if (seen[$0]++) { skip=1; next } else skip=0 }
     skip && /^[[:space:]]*$/ { skip=0 }
     !skip { print }' "$cfg" > /tmp/config.toml.new
if ! grep -q 'containerd.runtimes.runsc\]' /tmp/config.toml.new; then
  cat >> /tmp/config.toml.new <<'TOML'

[plugins."io.containerd.grpc.v1.cri".containerd.runtimes.runsc]
  runtime_type = "io.containerd.runsc.v1"
  pod_annotations = [ "dev.gvisor.*" ]
TOML
fi
if ! cmp -s "$cfg" /tmp/config.toml.new; then
  cp "$cfg" "$cfg.bak"
  cat /tmp/config.toml.new > "$cfg"
  systemctl restart containerd
  echo "  Đã cập nhật $cfg và khởi động lại containerd"
fi
rm -f /tmp/config.toml.new
systemctl is-active --quiet containerd
SH
kubectl wait --for=condition=Ready node/minikube --timeout=300s

# 3) RuntimeClass
kubectl apply -f "$K8S_DIR/cluster/runtimeclass-gvisor.yaml"

echo "==> Gắn nhãn node chấm bài (cloudjudge.io/judge=true)"
kubectl label node minikube cloudjudge.io/judge=true --overwrite

echo "==> Cài KEDA $KEDA_CHART_VERSION"
helm repo add kedacore https://kedacore.github.io/charts >/dev/null 2>&1 || true
helm repo update kedacore >/dev/null
helm upgrade --install keda kedacore/keda --namespace keda --create-namespace \
  --version "$KEDA_CHART_VERSION" -f "$K8S_DIR/keda-values.yaml" --wait --timeout 5m >/dev/null

echo "==> Cài cert-manager $CERT_MANAGER_VERSION + CA nội bộ (TLS ở Ingress)"
helm repo add jetstack https://charts.jetstack.io >/dev/null 2>&1 || true
helm repo update jetstack >/dev/null
helm upgrade --install cert-manager jetstack/cert-manager --namespace cert-manager --create-namespace \
  --version "$CERT_MANAGER_VERSION" -f "$K8S_DIR/cert-manager-values.yaml" --wait --timeout 5m >/dev/null
kubectl apply -f "$K8S_DIR/cluster/tls-issuers.yaml"
kubectl -n cert-manager wait --for=condition=Ready certificate/cloudjudge-ca --timeout=120s

echo "==> Cài OPA Gatekeeper $GATEKEEPER_VERSION + luật CloudJudge (policies/)"
helm repo add gatekeeper https://open-policy-agent.github.io/gatekeeper/charts >/dev/null 2>&1 || true
helm repo update gatekeeper >/dev/null
# Máy 8 GB không chạy nổi Grafana cùng Gatekeeper (đo 2026-12-05, xem scripts/profile.sh) -> tắt Grafana trước
if [[ "$(kubectl -n monitoring get deploy kps-grafana -o jsonpath='{.spec.replicas}' 2>/dev/null || echo 0)" != "0" ]]; then
  echo "  Tắt Grafana (không chạy đồng thời với Gatekeeper). Xem dashboard: scripts/profile.sh dashboard"
  kubectl -n monitoring scale deploy kps-grafana --replicas=0 >/dev/null
  kubectl -n monitoring wait --for=delete pod -l app.kubernetes.io/name=grafana --timeout=180s >/dev/null 2>&1 || true
fi
helm upgrade --install gatekeeper gatekeeper/gatekeeper --namespace gatekeeper-system --create-namespace \
  --version "$GATEKEEPER_VERSION" -f "$K8S_DIR/gatekeeper-values.yaml" --wait --timeout 8m >/dev/null
# Thay hook post-install của chart (đã tắt trong gatekeeper-values.yaml): webhook bỏ qua namespace của chính
# Gatekeeper, và namespace này áp Pod Security "restricted" như chart mặc định.
kubectl label ns gatekeeper-system --overwrite \
  admission.gatekeeper.sh/ignore=no-self-managing \
  pod-security.kubernetes.io/enforce=restricted pod-security.kubernetes.io/enforce-version=latest \
  pod-security.kubernetes.io/warn=restricted pod-security.kubernetes.io/audit=restricted >/dev/null
kubectl apply -f "$K8S_DIR/policies/templates.yaml"
# Mỗi ConstraintTemplate sinh một CRD; phải có CRD rồi mới tạo được Constraint
for crd in k8srequirememorylimit k8snonrootunlessruntimeclass k8srequireruntimeclass; do
  for _ in $(seq 1 60); do
    kubectl get crd "$crd.constraints.gatekeeper.sh" >/dev/null 2>&1 && break
    sleep 2
  done
  kubectl wait --for=condition=Established "crd/$crd.constraints.gatekeeper.sh" --timeout=60s
done
kubectl apply -f "$K8S_DIR/policies/constraints.yaml"

echo "==> Bật metrics request của Ingress NGINX (tiêu chí 6.4: request rate, latency p95)"
# v1.15 mặc định --enable-metrics=false, và cổng 10254 không được khai báo (PodMonitor chỉ nhận cổng có
# khai báo). Addon có thể bị minikube ghi lại khi start -> kiểm tra mỗi lần.
ING="kubectl -n ingress-nginx get deploy ingress-nginx-controller -o jsonpath"
if ! $ING='{.spec.template.spec.containers[0].args}' | grep -q -- '--enable-metrics=true'; then
  kubectl -n ingress-nginx patch deploy ingress-nginx-controller --type=json \
    -p '[{"op":"add","path":"/spec/template/spec/containers/0/args/-","value":"--enable-metrics=true"}]'
fi
if ! $ING='{.spec.template.spec.containers[0].ports[*].containerPort}' | grep -qw 10254; then
  kubectl -n ingress-nginx patch deploy ingress-nginx-controller --type=json \
    -p '[{"op":"add","path":"/spec/template/spec/containers/0/ports/-","value":{"name":"metrics","containerPort":10254,"protocol":"TCP"}}]'
fi

echo "==> Chờ ingress controller sẵn sàng"
kubectl -n ingress-nginx rollout status deployment/ingress-nginx-controller --timeout=300s

echo "Hoàn tất. Tiếp theo: infrastructure/kubernetes/scripts/deploy.sh"
