"""Finite probes through the ACTUAL runner IPC; only untrusted snippet runs in Isolate."""
import copy
import json
from pathlib import Path
import subprocess
root=Path(__file__).resolve().parents[1]
base=['kubectl','--kubeconfig',str(root/'audit/kubeconfig-remediation'),'--context','cloudjudge-remediation','-n','cloudjudge-judge']
pods=json.loads(subprocess.check_output(base+['get','pods','-o','json']))['items']
pod=next(p['metadata']['name'] for p in pods if p['status']['phase']=='Running' and not p['metadata'].get('deletionTimestamp') and all(c.get('ready') for c in p['status'].get('containerStatuses',[])) and any(c['name']=='runner' for c in p['spec']['containers']))
job=json.loads((root/'contracts/examples/grading-job.example.json').read_text(encoding='utf-8'))
job['language']='python';job['problem']['checker']={'type':'exact'};job['problem']['limits']={'time_limit_ms':2000,'memory_limit_kb':131072,'output_limit_kb':64}
job['test_cases']=[{'id':'0a1b2c3d-4e5f-4a7b-8c9d-0e1f2a3b4c5d','order':1,'input':'','expected_output':'BLOCKED\n','weight':1}]
wrap="""def attempt(fn):
 try: fn()
 except Exception: print('BLOCKED')
 else: print('LEAK')
"""
probes={
 'localhost_metrics':wrap+"import socket\nattempt(lambda: socket.create_connection(('127.0.0.1',9102),timeout=1))",
 'actual_runner_socket':wrap+"import socket\ns=socket.socket(socket.AF_UNIX,socket.SOCK_STREAM)\nattempt(lambda:s.connect('/ipc/grading.sock'))",
 'worker_private_tmp':wrap+"attempt(lambda:open('/tmp/worker-canary').read())",
 'secret_env':"import os\nprint('LEAK' if any(k.startswith(('REDIS_','DATABASE_','VAULT_','JWT_','AWS_')) for k in os.environ) else 'BLOCKED')",
 'finite_process_limit':"import os\nfor i in range(8):\n try: p=os.fork()\n except OSError: print('BLOCKED');break\n if p==0: os._exit(0)\n os.waitpid(p,0)\nelse: print('LEAK')\n",
}
# Controller script executes only transport, not the source text outside Isolate.
controller="""import json,os
from pathlib import Path
from cloudjudge_worker.runner import request
Path('/tmp/worker-canary').write_text('synthetic-private-canary')
try:
 for name,job in json.loads(__import__('sys').stdin.read()).items():
  outcome=request('/ipc/grading.sock',job)
  print(json.dumps({'probe':name,'verdict':outcome.get('verdict')}),flush=True)
  assert outcome.get('verdict')=='accepted', name+' isolation failed'
finally: Path('/tmp/worker-canary').unlink(missing_ok=True)
"""
messages={}
for name,source in probes.items():
 value=copy.deepcopy(job);value['source_code']=source;messages[name]=value
p=subprocess.run(base+['exec','-i',pod,'-c','worker','--','python','-c',controller],input=json.dumps(messages),capture_output=True,text=True,encoding='utf-8',timeout=90)
print(p.stdout)
if p.returncode:raise SystemExit('Isolation check failed: '+p.stderr[:500])
