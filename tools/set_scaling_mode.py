"""Explicitly opt into an isolated cloudjudge-* test context before any mutation."""
import argparse
import json
import subprocess
from pathlib import Path
p = argparse.ArgumentParser()
p.add_argument("mode", choices=("fixed", "hpa", "keda"))
p.add_argument("--test-context", required=True)
a = p.parse_args()
root = Path(__file__).resolve().parents[1]
def run(args, check=True):
    return subprocess.run(["kubectl"] + args, cwd=root, capture_output=True, text=True, encoding="utf-8", check=check)
current = run(["config", "current-context"]).stdout.strip()
if current != a.test_context or not current.startswith("cloudjudge-"):
    raise SystemExit("Refusing mutation: select an isolated cloudjudge-* test context explicitly")
ns = ["-n", "cloudjudge-judge"]
for resource, expected in [("hpa", {"grading-worker-cpu", "keda-hpa-grading-worker"}), ("scaledobject", {"grading-worker"})]:
    result = run(ns + ["get", resource, "-o", "json"])
    for obj in json.loads(result.stdout)["items"]:
        target = obj["spec"].get("scaleTargetRef", {}).get("name")
        if target == "grading-worker" and obj["metadata"]["name"] not in expected:
            raise SystemExit("Refusing to replace an unknown worker scaling controller")
run(ns + ["delete", "scaledobject", "grading-worker", "--ignore-not-found=true", "--wait=true"])
for hpa in ["keda-hpa-grading-worker", "grading-worker-cpu"]:
    if run(ns + ["get", "hpa", hpa], check=False).returncode == 0:
        if hpa == "grading-worker-cpu":
            run(ns + ["delete", "hpa", hpa, "--wait=true"])
        else:
            run(ns + ["wait", "--for=delete", "hpa/" + hpa, "--timeout=60s"])
run(ns + ["scale", "deployment", "grading-worker", "--replicas=1"])
run(["apply", "-k", "infrastructure/kubernetes/overlays/" + a.mode])
print("Applied test mode " + a.mode + "; verify readiness/metrics and correctness before measuring")
