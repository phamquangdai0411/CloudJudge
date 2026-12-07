"""Real runtime entrypoint smoke; disposable bounded runc lab, not gVisor security proof."""
from pathlib import Path
import argparse
import os
import sys
sys.stdout.reconfigure(encoding="utf-8")
import secrets
import subprocess
import time
import uuid
parser = argparse.ArgumentParser()
parser.add_argument("--context", type=Path, default=Path(__file__).resolve().parents[1])
root = parser.parse_args().context.resolve()
name = "cj-smoke-" + uuid.uuid4().hex[:10]
pw = secrets.token_hex(24)
env = dict(os.environ, REDIS_BACKEND_PASSWORD=pw, REDIS_WORKER_PASSWORD=pw, REDIS_KEDA_PASSWORD=pw)
def run(cmd, timeout=180, check=True):
    p = subprocess.run(cmd, cwd=root, env=env, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout)
    if check and p.returncode:
        print((p.stdout + p.stderr).replace(pw, "<redacted>")[-5000:])
        raise RuntimeError(f"{cmd[0]} {cmd[1]} exited {p.returncode}")
    return p
for target in ("runtime", "test"):
    run(["docker", "build", "-f", "grading-worker/Dockerfile", "--target", target, "-t", name + ":" + target, "."], 900)
    print("Built " + target, flush=True)
run(["docker", "run", "--rm", "--network", "none", "--memory", "256m", "--pids-limit", "64", name + ":runtime"])
print("Real non-root entrypoint disabled: PASS", flush=True)
network = False
containers = []
try:
    run(["docker", "network", "create", "--internal", name]); network = True
    common = ["docker", "run", "-d", "--network", name, "--pids-limit", "128", "--cpus", "1"]
    redis_name = name + "-redis"
    worker_name = name + "-worker"
    run(common + ["--name", redis_name, "--memory", "384m", "-e", "REDIS_BACKEND_PASSWORD", "-e", "REDIS_WORKER_PASSWORD", "-e", "REDIS_KEDA_PASSWORD", "-v", str(root / "infrastructure/kubernetes/base/redis") + ":/etc/redis:ro", "redis:8-alpine", "sh", "/etc/redis/start-redis.sh"])
    containers.append(redis_name)
    for _ in range(50):
        p = run(["docker", "exec", redis_name, "redis-cli", "ping"], check=False)
        if "NOAUTH" in p.stdout + p.stderr: break
        time.sleep(0.1)
    else: raise RuntimeError("Disposable Redis not ready")
    env["REDIS_URL"] = f"redis://worker:{pw}@{redis_name}:6379/0"
    run(common + ["--name", worker_name, "--memory", "1g", "--privileged", "--user", "root", "--read-only", "--tmpfs", "/tmp:rw,size=256m", "--tmpfs", "/var/local/lib/isolate:rw,size=256m", "--tmpfs", "/run/isolate:rw,size=16m", "-e", "REDIS_URL", "-e", "WORKER_ID=runtime-smoke", "-e", "WORKER_EXECUTION_ENABLED=true", "-e", "WORKER_METRICS_PORT=0", name + ":runtime"])
    containers.append(worker_name)
    env["REDIS_URL"] = f"redis://backend:{pw}@{redis_name}:6379/0"
    p = run(["docker", "run", "--rm", "--network", name, "--memory", "256m", "--pids-limit", "64", "-e", "REDIS_URL", "-v", str(root / "tools") + ":/checks:ro", name + ":test", "python", "/checks/runtime_sum_client.py"], 90)
    print(p.stdout.strip(), flush=True)
    run(["docker", "stop", "--time", "15", worker_name], 30)
    assert run(["docker", "inspect", "--format", "{{.State.ExitCode}}", worker_name]).stdout.strip() == "0"
    env["REDIS_TEST_WORKER_URL"] = f"redis://worker:{pw}@{redis_name}:6379/0"
    env["REDIS_TEST_BACKEND_URL"] = f"redis://backend:{pw}@{redis_name}:6379/0"
    suite = run(["docker", "run", "--rm", "--network", name, "--memory", "512m", "--pids-limit", "128",
        "-e", "CJ_SANDBOX_TESTS=0", "-e", "REDIS_TEST_WORKER_URL", "-e", "REDIS_TEST_BACKEND_URL",
        "-v", str(root / "monitoring") + ":/app/monitoring:ro", name + ":test",
        "pytest", "-o", "addopts=", "-q", "-p", "no:cacheprovider", "-rs"])
    print(suite.stdout.strip(), flush=True)
    print("Real enabled entrypoint + Redis ACL + Isolate sum + graceful stop: PASS (runc)", flush=True)
finally:
    for container in reversed(containers): run(["docker", "rm", "-f", "-v", container], check=False)
    if network: run(["docker", "network", "rm", name], check=False)
