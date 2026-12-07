"""Black-box HTTP parity pilot with benign submissions only. Never prints credentials/source."""
import concurrent.futures
import json
import os
import secrets
import statistics
import time
import urllib.error
import urllib.request
import uuid
base = os.environ["API_URL"]
def call(method, path, body=None, token=None):
    headers = {"Content-Type": "application/json"}
    if token: headers["Authorization"] = "Bearer " + token
    req = urllib.request.Request(base + path, data=None if body is None else json.dumps(body).encode(), headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=10) as res: return res.status, json.load(res)
    except urllib.error.HTTPError as e:
        return e.code, json.load(e)
for _ in range(100):
    try:
        if call("GET", "/health/ready")[0] == 200: break
    except OSError: pass
    time.sleep(0.2)
else: raise SystemExit("API readiness timed out")
def user():
    email = uuid.uuid4().hex + "@pilot.invalid"
    password = secrets.token_urlsafe(24)
    assert call("POST", "/api/v1/auth/register", {"email":email,"password":password,"fullName":"Pilot test"})[0] == 201
    status, result = call("POST", "/api/v1/auth/login", {"email":email,"password":password})
    assert status == 200
    return result["accessToken"]
token = user(); other = user()
assert call("GET", "/api/v1/problems")[0] == 401
status, problem = call("GET", "/api/v1/problems/sample-sum", token=token)
assert status == 200
assert "testCases" not in problem  # Only samples are public, never hidden test inputs.
cases = [
    ("python", "a,b=map(int,input().split());print(a+b)\n", "accepted"),
    ("c", '#include <stdio.h>\nint main(){long long a,b;scanf("%lld%lld",&a,&b);printf("%lld",a+b);}', "accepted"),
    ("cpp", '#include <iostream>\nint main(){long long a,b;std::cin>>a>>b;std::cout<<a+b;}', "accepted"),
    ("python", "print(0)\n", "wrong_answer"),
    ("c", "int main( {", "compile_error"),
]
records = []
for language, source, expected in cases:
    status, sub = call("POST", "/api/v1/submissions", {"problemId":problem["id"],"language":language,"sourceCode":source}, token)
    assert status == 202
    assert call("GET", "/api/v1/submissions/" + sub["id"], token=other)[0] == 404
    for _ in range(600):
        status, result = call("GET", "/api/v1/submissions/" + sub["id"], token=token)
        assert status == 200
        if result["status"] not in ["queued", "running"]: break
        time.sleep(0.1)
    else: raise SystemExit("Submission result timed out")
    assert result["id"] == sub["id"] and result["attempt"] == 1
    assert result["status"] == expected, "Unexpected verdict for " + language
    assert result["testResults"]
    assert all("input" not in t and "expectedOutput" not in t for t in result["testResults"])
    from datetime import datetime
    start = datetime.fromisoformat(result["createdAt"].replace("Z", "+00:00"))
    end = datetime.fromisoformat(result["finishedAt"].replace("Z", "+00:00"))
    records.append({"id": sub["id"], "language":language,"verdict":expected,"attempt":result["attempt"],"end_to_end_ms":(end-start).total_seconds()*1000})
# Duplicate-delivery protocol pilot: same finalized job; should ACK and retain the result.
import redis
r = redis.Redis.from_url(os.environ["REDIS_URL"])
existing = records[0]
message = {"schema_version":"1.0", "event":"started", "job_id":str(uuid.uuid4()),
    "submission_id":existing["id"], "attempt":1, "worker_id":"pilot-replay", "emitted_at":"2026-12-08T00:00:00Z"}
processing = "cloudjudge:grading:results:processing:pilot-" + os.environ["RESULT_MODE"]
replay_ms = []
begin_replay = time.perf_counter()
for _ in range(100):
    tick = time.perf_counter()
    r.lpush("cloudjudge:grading:results", json.dumps(message))
    deadline = time.monotonic() + 10
    while r.llen("cloudjudge:grading:results") + r.llen(processing) > 0:
        if time.monotonic() > deadline: raise SystemExit("Duplicate ACK timed out")
        time.sleep(.005)
    replay_ms.append((time.perf_counter()-tick)*1000)
assert call("GET", "/api/v1/submissions/" + existing["id"], token=token)[1]["status"] == existing["verdict"]
replay = {"case":"100 started deliveries after final completion; all must be ignored/ACKed", "concurrency":1,
    "poll_interval_ms":5, "serial_delivery_rate":100/(time.perf_counter()-begin_replay), "raw_ack_upper_bound_ms":replay_ms}
# Bounded API-only baseline. Same workload in both result-consumer modes; no performance claim.
for _ in range(20): assert call("GET", "/api/v1/problems", token=token)[0] == 200
begin = time.perf_counter()
def measure(_):
    t = time.perf_counter(); status, _ = call("GET", "/api/v1/problems", token=token)
    return (time.perf_counter()-t)*1000, status
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool: readings = list(pool.map(measure, range(100)))
duration = time.perf_counter()-begin
samples = sorted(ms for ms, _ in readings)
def quantile(p): return samples[min(len(samples)-1, int((len(samples)-1)*p))]
print(json.dumps({"mode":os.environ.get("RESULT_MODE"),"pilot":True,"submissions":records,"result_replay_pilot":replay,"api_read_benchmark":{"warmup":20,"requests":100,"concurrency":4,"throughput_rps":100/duration,"p50_ms":quantile(.50),"p95_ms":quantile(.95),"p99_ms":quantile(.99),"errors":sum(status!=200 for _,status in readings),"raw_ms":[ms for ms,_ in readings]}}))
