"""All Node checks with disposable Postgres/Redis; never uses a host DB or cluster."""
import os
import sys
sys.stdout.reconfigure(encoding="utf-8")
import secrets
import subprocess
import time
import uuid
name = "cj-backend-" + uuid.uuid4().hex[:10]
pw = secrets.token_hex(24)
env = dict(os.environ, POSTGRES_PASSWORD=pw)
def run(args, timeout=180, check=True):
    p = subprocess.run(args, env=env, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout)
    if check and p.returncode:
        print((p.stdout + p.stderr).replace(pw, "<redacted>")[-12000:])
        raise RuntimeError(f"{args[0]} {args[1]} exit {p.returncode}")
    return p
containers = []
network = False
try:
    run(["docker", "network", "create", "--internal", name]); network = True
    pg = name + "-pg"; rd = name + "-redis"
    run(["docker", "run", "-d", "--network", name, "--name", pg, "--memory", "512m", "--pids-limit", "128", "-e", "POSTGRES_PASSWORD", "-e", "POSTGRES_DB=cloudjudge_test", "-e", "POSTGRES_USER=audit", "postgres:17-alpine"])
    containers.append(pg)
    run(["docker", "run", "-d", "--network", name, "--name", rd, "--memory", "256m", "--pids-limit", "64", "redis:8-alpine"])
    containers.append(rd)
    for _ in range(100):
        if run(["docker", "exec", pg, "pg_isready", "-h", "127.0.0.1", "-U", "audit", "-d", "cloudjudge_test"], check=False).returncode == 0: break
        time.sleep(0.2)
    else: raise RuntimeError("Test Postgres did not become ready")
    env["TEST_DATABASE_URL"] = f"postgresql://audit:{pw}@{pg}:5432/cloudjudge_test"
    env["TEST_REDIS_URL"] = f"redis://{rd}:6379/0"
    p = run(["docker", "run", "--rm", "--network", name, "--memory", "2g", "--cpus", "2", "--pids-limit", "256", "-e", "TEST_DATABASE_URL", "-e", "TEST_REDIS_URL", "cloudjudge-node-checks:remediation"], 360)
    print(p.stdout.replace(pw, "<redacted>"))
finally:
    for container in reversed(containers): run(["docker", "rm", "-f", "-v", container], check=False)
    if network: run(["docker", "network", "rm", name], check=False)
