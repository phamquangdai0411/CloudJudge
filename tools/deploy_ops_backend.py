"""Triển khai riêng Backend có trang "Vận hành trực tiếp" lên một cụm thử nghiệm cloudjudge-*.

Chỉ apply: RBAC chỉ đọc (infrastructure/kubernetes/ops), ConfigMap backend-config, ServiceAccount và Deployment
backend. KHÔNG đụng Worker, HPA/ScaledObject, PostgreSQL, Redis, Secret hay Frontend — chế độ co giãn đang dùng cho
thực nghiệm được giữ nguyên.

Dùng:
  python tools/deploy_ops_backend.py --context cloudjudge-remediation --kubeconfig audit/kubeconfig-remediation \
      --image cloudjudge-api:ops-20261210 [--source-encryption vault]

Image phải đã có trong node (minikube image load). --source-encryption vault chỉ dùng khi Vault đã unseal và
scripts/setup-vault.sh đã cấu hình Transit + role backend.
"""
import argparse
import hashlib
import json
import subprocess
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[1]
p = argparse.ArgumentParser()
p.add_argument("--context", required=True)
p.add_argument("--kubeconfig", required=True)
p.add_argument("--image", required=True)
p.add_argument("--source-encryption", choices=("off", "vault"), default="off")
a = p.parse_args()
if not a.context.startswith("cloudjudge-"):
    raise SystemExit("Từ chối: chỉ chạy trên context thử nghiệm cloudjudge-*")
BASE = ["kubectl", "--kubeconfig", a.kubeconfig, "--context", a.context]


def run(args, stdin=None):
    p = subprocess.run(BASE + args, cwd=ROOT, input=stdin, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=300)
    if p.returncode:
        # Không in stdin/đối số dài (có thể chứa cấu hình); chỉ lỗi ngắn của kubectl
        raise SystemExit(f"kubectl {args[0]} lỗi: {p.stderr.strip()[:300]}")
    return p.stdout


nodes = json.loads(run(["get", "nodes", "-o", "json"]))["items"]
if len(nodes) != 1 or nodes[0]["metadata"]["name"] != a.context:
    raise SystemExit("Từ chối: cụm không phải node thử nghiệm mong đợi")
if a.source_encryption == "vault":
    ready = run(["-n", "vault", "get", "pod", "vault-0", "-o", "jsonpath={.status.containerStatuses[0].ready}"]).strip()
    if ready != "true":
        raise SystemExit("Từ chối SOURCE_ENCRYPTION=vault: Pod vault-0 chưa Ready (chưa unseal?)")

print(run(["apply", "-k", "infrastructure/kubernetes/ops"]).strip())

docs = list(yaml.safe_load_all(run(["kustomize", "infrastructure/kubernetes/overlays/minikube"])))
pick = []
for doc in docs:
    kind, meta = doc.get("kind"), doc.get("metadata", {})
    if meta.get("namespace") != "cloudjudge":
        continue
    if kind == "ConfigMap" and meta["name"].startswith("backend-config"):
        doc["data"]["SOURCE_ENCRYPTION"] = a.source_encryption
        digest = hashlib.sha256(json.dumps(doc["data"], sort_keys=True).encode()).hexdigest()[:10]
        config_name = f"backend-config-ops-{digest}"
        meta["name"] = config_name
        pick.append(doc)
    elif kind == "ServiceAccount" and meta["name"] == "backend":
        pick.append(doc)
    elif kind == "Deployment" and meta["name"] == "backend":
        pick.append(doc)
deployment = next(d for d in pick if d["kind"] == "Deployment")
spec = deployment["spec"]["template"]["spec"]
for c in spec["containers"] + spec.get("initContainers", []):
    c["image"] = a.image
    c["imagePullPolicy"] = "Never"
    for ref in c.get("envFrom", []):
        if "configMapRef" in ref and ref["configMapRef"]["name"].startswith("backend-config"):
            ref["configMapRef"]["name"] = config_name
print(run(["apply", "-f", "-"], yaml.safe_dump_all(pick)).strip())
print(run(["-n", "cloudjudge", "rollout", "status", "deployment/backend", "--timeout=240s"]).strip())
