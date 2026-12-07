"""Local full-system pilot. No cluster/host ports or existing data. Requires built images."""
import argparse
import json
import os
from pathlib import Path
import secrets
import subprocess
import sys
import time
import uuid
sys.stdout.reconfigure(encoding="utf-8")
p = argparse.ArgumentParser(); p.add_argument("--result-mode", choices=("node","rust"), default="node"); a=p.parse_args()
root = Path(__file__).resolve().parents[1]
name="cj-system-"+uuid.uuid4().hex[:10]; pw=secrets.token_hex(24)
env=dict(os.environ, POSTGRES_PASSWORD=pw, REDIS_BACKEND_PASSWORD=pw, REDIS_WORKER_PASSWORD=pw, REDIS_KEDA_PASSWORD=pw, JWT_SECRET=secrets.token_hex(48))
def run(args, timeout=180, check=True):
    result=subprocess.run(args,cwd=root,env=env,capture_output=True,text=True,encoding="utf-8",errors="replace",timeout=timeout)
    if check and result.returncode:
        print((result.stdout+result.stderr).replace(pw,"<redacted>").replace(env["JWT_SECRET"],"<redacted>")[-5000:])
        raise RuntimeError(f"{args[0]} {args[1]} exit {result.returncode}")
    return result
containers=[]; network=False
cold = {}
def heartbeat_ready(redis_name, instance):
    for _ in range(100):
        result = run(["docker","exec",redis_name,"sh","-c",'REDISCLI_AUTH="$REDIS_BACKEND_PASSWORD" redis-cli --no-auth-warning --user backend EXISTS "$1"',"sh","cloudjudge:grading:heartbeat:"+instance],check=False)
        if result.stdout.strip() == "1": return
        time.sleep(.1)
    raise RuntimeError("Result consumer heartbeat was not observed")
try:
    run(["docker","network","create","--internal",name]);network=True
    common=["docker","run","-d","--network",name,"--pids-limit","128","--cpus","1"]
    pg=name+"-pg";rd=name+"-redis";api=name+"-api";worker=name+"-worker"
    run(common+["--name",pg,"--memory","512m","-e","POSTGRES_PASSWORD","-e","POSTGRES_USER=pilot","-e","POSTGRES_DB=pilot","postgres:17-alpine"]);containers.append(pg)
    run(common+["--name",rd,"--memory","384m","-e","REDIS_BACKEND_PASSWORD","-e","REDIS_WORKER_PASSWORD","-e","REDIS_KEDA_PASSWORD","-v",str(root/"infrastructure/kubernetes/base/redis")+":/etc/redis:ro","redis:8-alpine","sh","/etc/redis/start-redis.sh"]);containers.append(rd)
    for _ in range(100):
        if run(["docker","exec",pg,"pg_isready","-h","127.0.0.1","-U","pilot","-d","pilot"],check=False).returncode==0:break
        time.sleep(.2)
    else:raise RuntimeError("Test DB not ready")
    env["DATABASE_URL"]=f"postgresql://pilot:{pw}@{pg}:5432/pilot"
    env["REDIS_URL"]=f"redis://backend:{pw}@{rd}:6379/0"
    run(["docker","run","--rm","--network",name,"--memory","256m","-e","DATABASE_URL","-e","PROBLEMS_DIR=/app/problems","cloudjudge-api:remediation","node","dist/cli/db-setup.js"])
    node_start = time.perf_counter()
    run(common+["--name",api,"--cpus",("1" if a.result_mode=="node" else "0.5"),"--memory",("512m" if a.result_mode=="node" else "256m"),"-e","DATABASE_URL","-e","REDIS_URL","-e","JWT_SECRET","-e","SUBMISSION_RATE_LIMIT_PER_MIN=0","-e","BACKEND_INSTANCE_ID=pilot-node","-e","RESULT_CONSUMER_ENABLED="+str(a.result_mode=="node").lower(),"cloudjudge-api:remediation"]);containers.append(api)
    heartbeat_ready(rd, "pilot-node")
    cold["node_heartbeat_ready_upper_bound_ms"] = (time.perf_counter()-node_start)*1000
    if a.result_mode=="rust":
        rust=name+"-rust"
        rust_start = time.perf_counter()
        run(common+["--name",rust,"--cpus","0.5","--memory","256m","-e","DATABASE_URL","-e","REDIS_URL","-e","BACKEND_INSTANCE_ID=pilot-rust","cloudjudge-rust-results:pilot"]);containers.append(rust)
        heartbeat_ready(rd, "pilot-rust")
        cold["rust_heartbeat_ready_upper_bound_ms"] = (time.perf_counter()-rust_start)*1000
    env["REDIS_URL"]=f"redis://worker:{pw}@{rd}:6379/0"
    run(common+["--name",worker,"--memory","1g","--privileged","--user","root","--read-only","--tmpfs","/tmp:rw,size=256m","--tmpfs","/var/local/lib/isolate:rw,size=256m","--tmpfs","/run/isolate:rw,size=16m","-e","REDIS_URL","-e","WORKER_ID=pilot-worker","-e","WORKER_EXECUTION_ENABLED=true","-e","WORKER_METRICS_PORT=0","cloudjudge-worker:remediation"]);containers.append(worker)
    env["REDIS_URL"]=f"redis://backend:{pw}@{rd}:6379/0"
    env["API_URL"]="http://"+api+":4000";env["RESULT_MODE"]=a.result_mode
    result=run(["docker","run","--rm","--network",name,"--memory","256m","--cpus","1","--pids-limit","64","-e","API_URL","-e","RESULT_MODE","-e","REDIS_URL","-v",str(root/"tools")+":/checks:ro","--entrypoint","python","cloudjudge-worker:remediation","/checks/system_smoke_client.py"],180)
    sizes = {}
    for image in ["cloudjudge-api:remediation", "cloudjudge-worker:remediation"] + (["cloudjudge-rust-results:pilot"] if a.result_mode == "rust" else []):
        details = json.loads(run(["docker", "image", "inspect", image]).stdout)[0]
        sizes[image] = {"id": details["Id"], "size_bytes": details["Size"]}
    from datetime import datetime, timezone
    measurement = json.loads(result.stdout)
    measurement.update({"utc": datetime.now(timezone.utc).isoformat(), "cold_start": cold,
        "cold_start_definition": "docker run invocation to first Redis heartbeat observation via docker exec; probe-inclusive upper bound, not full API readiness",
        "images": sizes, "git_commit": run(["git", "-c", "safe.directory="+root.as_posix(), "rev-parse", "HEAD"]).stdout.strip(),
        "tracked_dirty": bool(run(["git", "-c", "safe.directory="+root.as_posix(), "diff", "--name-only"]).stdout.strip()),
        "resource_limits": {"api": ("1 CPU / 512MiB" if a.result_mode=="node" else "0.5 CPU / 256MiB"), "rust_if_enabled": "0.5 CPU / 256MiB", "aggregate_api_budget": "1 CPU / 512MiB in both modes", "worker": "1 CPU / 1GiB", "client": "1 CPU / 256MiB"}})
    print(json.dumps(measurement))
    sql="SELECT count(*), count(DISTINCT o.payload->>'job_id') FROM submissions s JOIN outbox_events o ON o.aggregate_id=s.id WHERE (o.payload->>'submission_id')::uuid=s.id AND (o.payload->>'attempt')::int=s.attempt AND s.status NOT IN ('queued','running');"
    correlation=run(["docker","exec",pg,"psql","-U","pilot","-d","pilot","-Atc",sql]).stdout.strip()
    assert correlation=="5|5", "Outbox/submission/attempt correlation failed: " + correlation
    print("submission_id/attempt + unique job_id correlation: "+correlation)
    print(run(["docker","stats","--no-stream","--format","{{.Name}} {{.CPUPerc}} {{.MemUsage}}"]+containers).stdout)
    for container in reversed(containers):
        if container not in (pg,rd):run(["docker","stop","--time","15",container],30)
finally:
    for container in reversed(containers):run(["docker","rm","-f","-v",container],check=False)
    if network:run(["docker","network","rm",name],check=False)
