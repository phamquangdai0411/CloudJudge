"""Bounded fault injection using repository FakeRedis. No submitted program executes."""
import io,json,logging,sys
from pathlib import Path
sys.path.insert(0,'/app/grading-worker')
from tests.test_consumer import FakeRedis, outcome_ok
from cloudjudge_worker.consumer import Consumer
from cloudjudge_worker.config import QueueKeys
from cloudjudge_worker.contracts import validate_job, ContractViolation

root=Path('/app/contracts'); keys=QueueKeys()
job=json.loads((root/'examples/grading-job.example.json').read_text())
r=FakeRedis(); raw=json.dumps(job).encode(); r.lpush(keys.pending,raw)
real=r.lpush
def fail_once(name,*args):
    if name==keys.inflight: raise ConnectionError('injected failure before inflight marker')
    return real(name,*args)
r.lpush=fail_once
c=Consumer(r,keys,'audit-window',root,outcome_ok)
try: c.poll_once(0)
except ConnectionError: pass
r.lpush=real
second=c.poll_once(0)
assert second is False and r.llen(keys.processing('audit-window'))==1 and r.llen(keys.inflight)==0
print(json.dumps({'probe':'failure after BLMOVE before inflight','next_poll_got_job':second,'pending':r.llen(keys.pending),'processing':r.llen(keys.processing('audit-window')),'inflight':r.llen(keys.inflight),'dirty':c._dirty,'grade_fn':'mock; not sandbox proof'}))
bad=dict(job,source_code='AUDIT_SYNTHETIC_CANARY_'+('x'*65536))
try: validate_job(root,bad)
except ContractViolation as e:
    leaked='AUDIT_SYNTHETIC_CANARY' in str(e)[:300]
    assert leaked
    print(json.dumps({'probe':'invalid source_code can enter logged validation message','synthetic_canary_in_first_300_chars':leaked}))
