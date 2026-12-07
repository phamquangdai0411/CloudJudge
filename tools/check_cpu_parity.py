"""Calibrate finite CPU input, freeze 500ms limit, compare serial with two actual runner Pods."""
import concurrent.futures as cf,copy,json,os,statistics,subprocess,sys,uuid
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1];BASE=['kubectl','--kubeconfig',str(ROOT/'audit/kubeconfig-remediation'),'--context','cloudjudge-remediation']
def k(args):return subprocess.check_output(BASE+args,encoding='utf-8',timeout=190)
assert [n['metadata']['name'] for n in json.loads(k(['get','nodes','-o','json']))['items']]==['cloudjudge-remediation']
env=dict(os.environ,KUBECONFIG=str(ROOT/'audit/kubeconfig-remediation'))
def mode(m):subprocess.run([sys.executable,'tools/set_scaling_mode.py',m,'--test-context','cloudjudge-remediation','--local-remediation-images'],cwd=ROOT,env=env,check=True,stdout=subprocess.DEVNULL,timeout=180)
example=json.loads((ROOT/'contracts/examples/grading-job.example.json').read_text(encoding='utf-8'))
source=(ROOT/'qa/cpu-probe.c').read_text(encoding='utf-8')
controller="from cloudjudge_worker.runner import request;import json,sys;v=request('/ipc/grading.sock',json.loads(sys.stdin.read()));print(json.dumps({k:v.get(k) for k in ['verdict','max_time_ms','max_memory_kb']}))"
def probe(pod,n):
 job=copy.deepcopy(example);job['language']='c';job['source_code']=source;job['job_id']=str(uuid.uuid4());job['submission_id']=str(uuid.uuid4())
 job['problem']['limits']={'time_limit_ms':500,'memory_limit_kb':65536,'output_limit_kb':64};job['test_cases'][0].update(input=str(n),expected_output='OK\n')
 p=subprocess.run(BASE+['-n','cloudjudge-judge','exec','-i',pod,'-c','worker','--','python','-c',controller],input=json.dumps(job),capture_output=True,text=True,encoding='utf-8',timeout=60)
 if p.returncode:return {'verdict':'infrastructure_error','pod':pod,'n':n}
 return dict(json.loads(p.stdout),pod=pod,n=n)
try:
 mode('fixed');k(['-n','cloudjudge-judge','scale','deployment/grading-worker','--replicas=2']);k(['-n','cloudjudge-judge','rollout','status','deployment/grading-worker','--timeout=180s'])
 pods=[p['metadata']['name'] for p in json.loads(k(['-n','cloudjudge-judge','get','pods','-l','app.kubernetes.io/name=grading-worker','-o','json']))['items'] if not p['metadata'].get('deletionTimestamp') and any(c['type']=='Ready' and c['status']=='True' for c in p['status'].get('conditions',[]))]
 assert len(pods)==2
 calibration=[probe(pods[0],100000000) for _ in range(3)]
 assert all(r['verdict']=='accepted' and r['max_time_ms']>0 for r in calibration)
 n=min(1000000000,round(100000000*350/statistics.median(r['max_time_ms'] for r in calibration)))
 sequential=[probe(pods[0],n) for _ in range(3)]
 parallel=[]
 with cf.ThreadPoolExecutor(max_workers=2) as pool:
  for _ in range(5):parallel.extend(list(pool.map(lambda pod:probe(pod,n),pods)))
 failures=[r for r in sequential+parallel if r['verdict']!='accepted']
 result={'limit_ms':500,'selected_iterations':n,'calibration':calibration,'sequential':sequential,'parallel':parallel,'failures':failures,'scope':'target ~70% of 500ms using three unloaded calibration samples, input frozen before baseline and simultaneous pair; not changed after mismatches','quota':subprocess.check_output(['docker','inspect','--format','{{.HostConfig.NanoCpus}} {{.HostConfig.Memory}}','cloudjudge-remediation'],text=True).strip()}
 (ROOT/'qa/results/cpu-parity.json').write_text(json.dumps(result,indent=2)+'\n',encoding='utf-8')
 print(json.dumps({'sequential':len(sequential),'parallel':len(parallel),'failures':failures}))
 assert not failures,'CPU verdict mismatch: do not start official performance experiment'
finally:mode('keda')
