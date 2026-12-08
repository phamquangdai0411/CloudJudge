"""Target the observed false TLE after pagefile expansion; never change limits or recalibrate input."""
import concurrent.futures as cf
import copy
import json
import os
from pathlib import Path
import subprocess
import sys
import uuid
from datetime import datetime, timezone
import yaml
from research_host_resources import snapshot, require_headroom

ROOT=Path(__file__).resolve().parents[1]
BASE=['kubectl','--kubeconfig',str(ROOT/'audit/kubeconfig-remediation'),'--context','cloudjudge-remediation']
ENV=dict(os.environ,KUBECONFIG=str(ROOT/'audit/kubeconfig-remediation'))
def k(args,body=None):
    return subprocess.check_output(BASE+args,input=body,text=True,encoding='utf-8',timeout=190)
def mode():
    subprocess.run([sys.executable,'tools/set_scaling_mode.py','fixed','--test-context','cloudjudge-remediation','--local-remediation-images'],cwd=ROOT,env=ENV,stdout=subprocess.DEVNULL,check=True,timeout=180)
assert [n['metadata']['name'] for n in json.loads(k(['get','nodes','-o','json']))['items']]==['cloudjudge-remediation']
assert k(['-n','cloudjudge','exec','postgres-0','--','sh','-c','psql -X -At -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT count(*) FROM submissions WHERE finished_at IS NULL"']).strip()=='0'
before=snapshot();require_headroom(before)
original=json.loads((ROOT/'qa/results/cpu-parity.json').read_text(encoding='utf-8'))
assert original['selected_iterations']==194444444 and original['limit_ms']==500
example=json.loads((ROOT/'contracts/examples/grading-job.example.json').read_text(encoding='utf-8'))
meta=yaml.safe_load((ROOT/'problems/sample-sum/problem.yaml').read_text(encoding='utf-8'))
python_job=copy.deepcopy(example)
python_job['problem']['limits']=meta['limits']
python_job['test_cases']=[dict(id=str(uuid.uuid4()),order=t['order'],input=(ROOT/'problems/sample-sum'/t['input']).read_text(encoding='utf-8'),expected_output=(ROOT/'problems/sample-sum'/t['output']).read_text(encoding='utf-8'),weight=t['weight']) for t in meta['tests']]
cpu_job=copy.deepcopy(example)
cpu_job['language']='c';cpu_job['source_code']=(ROOT/'qa/cpu-probe.c').read_text(encoding='utf-8')
cpu_job['problem']['limits']={'time_limit_ms':500,'memory_limit_kb':65536,'output_limit_kb':64}
cpu_job['test_cases'][0].update(input=str(original['selected_iterations']),expected_output='OK\n')
controller="from cloudjudge_worker.runner import request;import json,sys;v=request('/ipc/grading.sock',json.loads(sys.stdin.read()));print(json.dumps({k:v.get(k) for k in ['verdict','max_time_ms','max_memory_kb','total_count','passed_count']}))"
def probe(pair):
    pod,kind=pair;job=copy.deepcopy(python_job if kind=='python-ac' else cpu_job)
    job['job_id']=str(uuid.uuid4());job['submission_id']=str(uuid.uuid4())
    result=json.loads(k(['-n','cloudjudge-judge','exec','-i',pod,'-c','worker','--','python','-c',controller],json.dumps(job)))
    return dict(result,pod=pod,fixture=kind)
records=[]
try:
    mode();k(['-n','cloudjudge-judge','scale','deployment/grading-worker','--replicas=2'])
    k(['-n','cloudjudge-judge','rollout','status','deployment/grading-worker','--timeout=180s'])
    pods=[p['metadata']['name'] for p in json.loads(k(['-n','cloudjudge-judge','get','pods','-l','app.kubernetes.io/name=grading-worker','-o','json']))['items'] if not p['metadata'].get('deletionTimestamp') and any(c['type']=='Ready' and c['status']=='True' for c in p['status'].get('conditions',[]))]
    assert len(pods)==2
    for kind,count in [('python-ac',10),('cpu-near-limit',3)]:
        for _ in range(count):records.append(dict(probe((pods[0],kind)),phase='sequential'))
    with cf.ThreadPoolExecutor(max_workers=2) as pool:
        for kind in ['python-ac','cpu-near-limit']:
            for _ in range(5):records.extend(dict(row,phase='parallel-pair') for row in pool.map(probe,[(p,kind) for p in pods]))
    failures=[r for r in records if r['verdict']!='accepted']
    result={'observed_at':datetime.now(timezone.utc).isoformat(),'scope':'Targeted real runner RPC, not API/queue load and not proof that memory is the sole cause of historical false TLE. Two full-profile pilots must still pass before official matrix.','memory_before':before,'memory_after':snapshot(),'cpu_input':original['selected_iterations'],'cpu_limit_ms':500,'python_limits':meta['limits'],'records':records,'failures':failures,'expected_runs':33,'completed_runs':len(records),'recalibrated':False}
    (ROOT/'qa/results/memory-recovery.json').write_bytes((json.dumps(result,indent=2)+'\n').encode())
    print(json.dumps({'completed':len(records),'failures':failures}))
    assert len(records)==33 and not failures
finally:
    mode()
