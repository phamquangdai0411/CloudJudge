"""Finite synthetic near-limit probes inside the actual gVisor runner; no source executes on host."""
import copy,json,subprocess,uuid
from datetime import datetime,timezone
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1];BASE=['kubectl','--kubeconfig',str(ROOT/'audit/kubeconfig-remediation'),'--context','cloudjudge-remediation']
def read(args):return json.loads(subprocess.check_output(BASE+args,encoding='utf-8'))
assert [n['metadata']['name'] for n in read(['get','nodes','-o','json'])['items']]==['cloudjudge-remediation']
pods=read(['-n','cloudjudge-judge','get','pods','-l','app.kubernetes.io/name=grading-worker','-o','json'])['items']
pod=next(p['metadata']['name'] for p in pods if not p['metadata'].get('deletionTimestamp') and any(c['type']=='Ready' and c['status']=='True' for c in p['status'].get('conditions',[])))
job=json.loads((ROOT/'contracts/examples/grading-job.example.json').read_text(encoding='utf-8'))
controller=r"""import copy,json,os,time
from pathlib import Path
from cloudjudge_worker.runner import request
job=json.loads(__import__('sys').stdin.read());records=[]
def probe(name,source,language='c',input='',expected='OK',cpu=500,mem=65536,out=64,want='accepted'):
 value=copy.deepcopy(job);value['language']=language;value['source_code']=source
 value['problem']['limits']={'time_limit_ms':cpu,'memory_limit_kb':mem,'output_limit_kb':out}
 value['test_cases'][0].update(input=input,expected_output=expected+'\n')
 result=request('/ipc/grading.sock',value)
 row={'name':name,'actual':result['verdict'],'expected':want,'max_time_ms':result.get('max_time_ms'),'max_memory_kb':result.get('max_memory_kb')};records.append(row);print(json.dumps(row),flush=True)
 return row
# Trusted controller observes only process IDs and file names; untrusted fixtures execute solely in Isolate.
def state():return {'process_count':sum(p.isdigit() for p in os.listdir('/proc')),'files':sorted(str(p.relative_to('/var/local/lib/isolate')) for p in Path('/var/local/lib/isolate').rglob('*') if p.is_file())}
before=state();cleanup=[]
for i in range(10):
 probe('cleanup-'+str(i),'print("OK")','python',cpu=1000)
 cleanup.append(state())
print(json.dumps({'cleanup':{'before':before,'after_each':cleanup,'stable':all(s==before for s in cleanup)}}),flush=True)
spin='#include <stdio.h>\nint main(){unsigned long long n;scanf("%llu",&n);volatile unsigned long long x=1;for(unsigned long long i=0;i<n;i++)x=x*1664525+1013904223;puts("OK");}'
calibration=[]
for n in [10000000,30000000,60000000,100000000]:
 row=probe('calibrate-'+str(n),spin,input=str(n),cpu=10000);calibration.append((n,row['max_time_ms']))
# Choose an input near 70% of the unchanged 500ms test limit, not a larger limit to hide failures.
chosen=min((pair for pair in calibration if pair[1] is not None and pair[1]>0),key=lambda pair:abs(pair[1]-350))
print(json.dumps({'cpu_calibration':calibration,'chosen_iterations':chosen[0],'target_limit_ms':500}),flush=True)
for i in range(3):probe('cpu-near-'+str(i),spin,input=str(chosen[0]))
memsrc='#include <stdlib.h>\n#include <stdio.h>\nint main(){int n;scanf("%d",&n);volatile char *p=malloc(n);if(!p)return 1;for(int i=0;i<n;i+=4096)p[i]=1;puts("OK");free((void*)p);}'
probe('ram-below',memsrc,input=str(12*1024*1024),mem=16384)
probe('ram-above',memsrc,input=str(20*1024*1024),mem=16384,want='memory_limit_exceeded')
wall='#include <unistd.h>\n#include <stdio.h>\nint main(){int n;scanf("%d",&n);usleep(n);puts("OK");}'
probe('wall-below',wall,input='1800000')
probe('wall-above',wall,input='2200000',want='time_limit_exceeded')
output='#include <stdio.h>\nint main(){int n;scanf("%d",&n);for(int i=0;i<n;i++)putchar(120);}'
probe('output-at',output,input='65536',expected='x'*65536)
probe('output-above',output,input='65537',expected='x',want='output_limit_exceeded')
print(json.dumps({'cpu_probe_source':spin,'chosen_iterations':chosen[0],'note':'Source is finite author-controlled fixture for follow-up concurrency; do not publish in logs'}),flush=True)
"""
# Parse controller syntax before transport; never execute submitted fixture text on host.
__import__('ast').parse(controller)
p=subprocess.run(BASE+['-n','cloudjudge-judge','exec','-i',pod,'-c','runner','--','python','-c',controller],input=json.dumps(job),capture_output=True,text=True,encoding='utf-8',timeout=360)
records=[json.loads(line) for line in p.stdout.splitlines() if line.startswith('{')]
# Keep fixture source outside result/log artifacts.
source=next((r for r in records if 'cpu_probe_source' in r),None)
if source:
 (ROOT/'qa/cpu-probe.c').write_text(source.pop('cpu_probe_source'),encoding='utf-8')
records=[r for r in records if 'note' not in r]
result={'records':records,'controller_exit':p.returncode,'scope':'near limits sequential real runner plus ten cleanup cycles; CPU input calibrated, not a universal boundary guarantee'}
(ROOT/'qa/results/limits-cleanup.json').write_text(json.dumps(result,indent=2)+'\n',encoding='utf-8')
failures=[r for r in records if 'actual' in r and r['actual']!=r['expected']]
print(json.dumps({'controller_exit':p.returncode,'failures':failures,'cleanup':[r['cleanup']['stable'] for r in records if 'cleanup' in r]}))
assert p.returncode==0 and not failures and any(r.get('cleanup',{}).get('stable') for r in records)
