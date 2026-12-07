"""Offline invariants only; this does not prove autoscaling or NetworkPolicy enforcement."""
import subprocess
import yaml
from pathlib import Path
root = Path(__file__).resolve().parents[1]
resources = {}
for mode in ("fixed", "hpa", "keda"):
    result = subprocess.run(["kubectl", "kustomize", "infrastructure/kubernetes/overlays/" + mode], cwd=root, capture_output=True, text=True, encoding="utf-8", check=True)
    docs = list(yaml.safe_load_all(result.stdout))
    workers = [d for d in docs if d["kind"] == "Deployment" and d["metadata"]["name"] == "grading-worker"]
    assert len(workers) == 1
    containers = workers[0]["spec"]["template"]["spec"]["containers"]
    resources[mode] = {c['name']: c['resources'] for c in containers}
    runner = next(c for c in containers if c['name'] == 'runner')
    worker = next(c for c in containers if c['name'] == 'worker')
    assert 'envFrom' not in runner
    assert all(not e['name'].startswith(('REDIS_', 'VAULT_', 'DATABASE_', 'JWT_')) for e in runner.get('env', []))
    assert not worker['securityContext'].get('privileged', False)
    assert workers[0]['spec']['template']['spec']['automountServiceAccountToken'] is False
    hpas = [d for d in docs if d["kind"] == "HorizontalPodAutoscaler" and d["spec"]["scaleTargetRef"]["name"] == "grading-worker"]
    kedas = [d for d in docs if d["kind"] == "ScaledObject"]
    assert not (hpas and kedas)
    if mode == "fixed":
        assert not hpas and not kedas and workers[0]["spec"]["replicas"] == 1
    elif mode == "hpa":
        assert len(hpas) == 1 and hpas[0]["spec"]["minReplicas"] == 1 and hpas[0]["spec"]["maxReplicas"] == 2
    else:
        assert len(kedas) == 1 and kedas[0]["spec"]["minReplicaCount"] == 1 and kedas[0]["spec"]["maxReplicaCount"] == 2
        assert len(kedas[0]["spec"]["triggers"]) == 1
    print(mode + ": render and controller invariants PASS")
assert resources["fixed"] == resources["hpa"] == resources["keda"]
print("All modes have identical worker resources; live cluster checks still required")
