import json
import os
import time
import uuid
from pathlib import Path
import redis
from cloudjudge_worker.contracts import validate_job, validate_result
root = Path("/app/contracts")
r = redis.Redis.from_url(os.environ["REDIS_URL"])
job = json.loads((root / "examples/grading-job.example.json").read_text())
job["job_id"] = str(uuid.uuid4())
job["submission_id"] = str(uuid.uuid4())
validate_job(root, job)
r.lpush("cloudjudge:grading:pending", json.dumps(job))
events = []
for _ in range(60):
    item = r.brpop("cloudjudge:grading:results", timeout=1)
    if item is None:
        continue
    event = json.loads(item[1])
    validate_result(root, event)
    assert all(event[k] == job[k] for k in ("job_id", "submission_id", "attempt"))
    events.append(event["event"])
    if event["event"] == "completed":
        assert event["verdict"] == "accepted", "Runtime sum failed"
        assert event["score"] == 100
        print(json.dumps({"events": events, "verdict": event["verdict"], "score": event["score"]}))
        break
else:
    raise SystemExit("Timeout waiting for runtime worker")
