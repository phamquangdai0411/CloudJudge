"""Finite reference/wrong fixtures through ACTUAL runner IPC in the isolated gVisor lab."""
import copy,json,subprocess,uuid,time,hashlib
from datetime import datetime,timezone
from pathlib import Path
import yaml
ROOT=Path(__file__).resolve().parents[1]
BASE=['kubectl','--kubeconfig',str(ROOT/'audit/kubeconfig-remediation'),'--context','cloudjudge-remediation']
def read(args):return json.loads(subprocess.check_output(BASE+args,encoding='utf-8'))
assert [n['metadata']['name'] for n in read(['get','nodes','-o','json'])['items']]==['cloudjudge-remediation']
pods=read(['-n','cloudjudge-judge','get','pods','-l','app.kubernetes.io/name=grading-worker','-o','json'])['items']
pod=next(p['metadata']['name'] for p in pods if not p['metadata'].get('deletionTimestamp') and any(c['type']=='Ready' and c['status']=='True' for c in p['status'].get('conditions',[])))
example=json.loads((ROOT/'contracts/examples/grading-job.example.json').read_text(encoding='utf-8'))
manifest=json.loads((ROOT/'qa/bank-manifest.json').read_text(encoding='utf-8'));jobs=[]
for entry in manifest:
 slug=entry['slug'];directory=ROOT/'problems'/slug;meta=yaml.safe_load((directory/'problem.yaml').read_text(encoding='utf-8'))
 for variant in ['reference','wrong']:
  job=copy.deepcopy(example);job.update(job_id=str(uuid.uuid4()),submission_id=str(uuid.uuid4()),created_at=datetime.now(timezone.utc).isoformat(),language='python',source_code=(ROOT/'qa'/variant/(slug+'.py')).read_text(encoding='utf-8'))
  job['problem'].update(id=str(uuid.uuid4()),slug=slug,version=1,limits=meta['limits'],checker=meta['checker'])
  job['test_cases']=[dict(id=str(uuid.uuid4()),order=t['order'],input=(directory/t['input']).read_text(encoding='utf-8'),expected_output=(directory/t['output']).read_text(encoding='utf-8'),weight=t['weight']) for t in meta['tests']]
  jobs.append(dict(slug=slug,variant=variant,job=job))
controller="""import json,sys,time
from cloudjudge_worker.runner import request
for item in json.loads(sys.stdin.read()):
 started=time.monotonic()
 try:
  result=request('/ipc/grading.sock',item['job'])
  record={'slug':item['slug'],'variant':item['variant'],'verdict':result['verdict'],'test_count':result['total_count'],'passed_count':result['passed_count'],'seconds':round(time.monotonic()-started,4)}
 except Exception as exc:record={'slug':item['slug'],'variant':item['variant'],'verdict':'infrastructure_error','error_class':type(exc).__name__}
 print(json.dumps(record),flush=True)
"""
p=subprocess.run(BASE+['-n','cloudjudge-judge','exec','-i',pod,'-c','worker','--','python','-c',controller],input=json.dumps(jobs),capture_output=True,text=True,encoding='utf-8',timeout=900)
records=[json.loads(line) for line in p.stdout.splitlines() if line.startswith('{')]
out=ROOT/'qa/results';out.mkdir(exist_ok=True)
failures=[r for r in records if r['verdict']!=('accepted' if r['variant']=='reference' else 'wrong_answer')]
evidence={'scope':'sequential actual worker->runner Unix RPC / Isolate gVisor; not API/queue throughput','time_utc':datetime.now(timezone.utc).isoformat(),'manifest_sha256':hashlib.sha256((ROOT/'qa/bank-manifest.json').read_bytes()).hexdigest(),'solution_sha256':{str(p.relative_to(ROOT)):hashlib.sha256(p.read_bytes()).hexdigest() for d in ['reference','wrong'] for p in (ROOT/'qa'/d).glob('*.py')},'records':records,'failures':failures,'expected_jobs':len(jobs),'completed_jobs':len(records)}
(out/'bank-sequential.json').write_text(json.dumps(evidence,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps({'expected_jobs':len(jobs),'completed_jobs':len(records),'failures':failures}))
assert p.returncode==0 and len(records)==len(jobs) and not failures
