"""A benign job through real Redis, Consumer, Isolate and results (no API/Postgres)."""
import json, os, uuid
from pathlib import Path
import redis
from cloudjudge_worker.consumer import Consumer
from cloudjudge_worker.config import QueueKeys
from cloudjudge_worker.grader import grade, GraderConfig
from cloudjudge_worker.sandbox import IsolateSandbox
from cloudjudge_worker.contracts import validate_job, validate_result

root=Path('/app/contracts')
worker=redis.Redis.from_url(os.environ['REDIS_TEST_WORKER_URL'])
backend=redis.Redis.from_url(os.environ['REDIS_TEST_BACKEND_URL'])
keys=QueueKeys()
job=json.loads((root/'examples/grading-job.example.json').read_text())
job['job_id']=str(uuid.uuid4())
job['submission_id']=str(uuid.uuid4())
validate_job(root,job)
backend.lpush(keys.pending,json.dumps(job))
c=Consumer(worker,keys,'audit-smoke',root,lambda j:grade(j,IsolateSandbox('isolate'),GraderConfig(),0))
assert c.poll_once(1)
events=[json.loads(e) for e in reversed(backend.lrange(keys.results,0,-1))]
for e in events: validate_result(root,e)
assert [e['event'] for e in events]==['started','completed']
result=events[-1]
print(json.dumps({'runtime':'Docker runc; NOT gVisor/Kubernetes','language':job['language'],'events':[e['event'] for e in events],'verdict':result['verdict'],'score':result['score'],'test_results':result['test_results'],'pending':backend.llen(keys.pending),'processing':backend.llen(keys.processing('audit-smoke')),'inflight':backend.llen(keys.inflight)},ensure_ascii=False))
assert result['verdict']=='accepted',result.get('system_message')
assert backend.llen(keys.processing('audit-smoke'))==0
