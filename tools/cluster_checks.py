"""Bounded black-box E2E plus allow/deny network probes on isolated test context only."""
import json
import argparse
import time
parser=argparse.ArgumentParser()
parser.add_argument("--crash-worker", action="store_true")
parser.add_argument("--burst", action="store_true")
args=parser.parse_args()
from pathlib import Path
import subprocess
root=Path(__file__).resolve().parents[1]
base=['kubectl','--kubeconfig',str(root/'audit/kubeconfig-remediation'),'--context','cloudjudge-remediation']
def run(args,body=None,check=True):
 p=subprocess.run(base+args,input=body,capture_output=True,text=True,encoding='utf-8',errors='replace',timeout=200)
 if p.returncode and check:raise RuntimeError('kubectl '+args[0]+' failed: '+p.stderr[:300])
 return p.stdout
node=json.loads(run(['get','nodes','-o','json']))['items']
assert len(node)==1 and node[0]['metadata']['name']=='cloudjudge-remediation'
# Client has backend credentials strictly to verify integration, never mounted in submitted programs.
secret=json.loads(run(['-n','cloudjudge','get','secret','cloudjudge-backend','-o','json']))
run(['apply','-f','-'],json.dumps({'apiVersion':'v1','kind':'Secret','metadata':{'name':'e2e-client','namespace':'cloudjudge-judge'},'data':{'REDIS_URL':secret['data']['REDIS_URL']}}))
script=(root/'tools/system_smoke_client.py').read_text(encoding='utf-8')
# No need to run performance pilot against cluster; verify the five benign jobs and ownership only.
if args.crash_worker:
 script=script.replace('a,b=map(int,input().split());print(a+b)', 'import time;time.sleep(0.5);a,b=map(int,input().split());print(a+b)')
script=script.split('# Duplicate-delivery protocol pilot:')[0]+'\nprint(json.dumps({"cluster_e2e":records,"mode":"Node API + real gVisor worker"}))\n'
if args.burst:
 script=script.split('records = []')[0]+"""
users = [token] + [user() for _ in range(3)]
jobs = []
for i in range(20):
 owner = users[i % len(users)]
 status, sub = call('POST','/api/v1/submissions',{'problemId':problem['id'],'language':'cpp','sourceCode':cases[2][1]},owner)
 assert status == 202, 'Submission rejected in isolated burst'
 jobs.append((sub['id'],owner))
results = []
from datetime import datetime
for sid, owner in jobs:
 for _ in range(1000):
  status, result = call('GET','/api/v1/submissions/'+sid,token=owner)
  assert status == 200
  if result['status'] not in ['queued','running']:break
  time.sleep(.1)
 else:raise SystemExit('Burst result timeout')
 start=datetime.fromisoformat(result['createdAt'].replace('Z','+00:00'))
 end=datetime.fromisoformat(result['finishedAt'].replace('Z','+00:00'))
 results.append({'id':sid,'verdict':result['status'],'end_to_end_ms':(end-start).total_seconds()*1000})
print(json.dumps({'pilot_burst':results,'expected':'accepted','mismatch':sum(r['verdict']!='accepted' for r in results)}))
assert all(r['verdict']=='accepted' for r in results), 'Pilot verdict mismatch; configuration not approved for grading'
"""
probe="""import json,socket
checks={}
for name,host,port,allowed in [('redis','redis.cloudjudge.svc.cluster.local',6379,True),('api','backend.cloudjudge.svc.cluster.local',4000,True),('postgres','postgres.cloudjudge.svc.cluster.local',5432,False),('internet','1.1.1.1',80,False)]:
 try:
  s=socket.create_connection((host,port),timeout=2);s.close();connected=True
 except OSError:connected=False
 checks[name]={'connected':connected,'expected':allowed}
 assert connected==allowed,name+' network policy mismatch'
print(json.dumps(checks))
"""
run(['apply','-f','-'],json.dumps({'apiVersion':'v1','kind':'ConfigMap','metadata':{'name':'e2e-client','namespace':'cloudjudge-judge'},'data':{'client.py':script,'probe.py':probe}}))
# Keep the test client OUT of the worker Deployment selector / CPU HPA metrics.
peer={'namespaceSelector':{'matchLabels':{'kubernetes.io/metadata.name':'cloudjudge'}},'podSelector':{'matchExpressions':[{'key':'app.kubernetes.io/name','operator':'In','values':['backend','redis']}]}}
allow_egress={'apiVersion':'networking.k8s.io/v1','kind':'NetworkPolicy','metadata':{'name':'e2e-client','namespace':'cloudjudge-judge'},'spec':{'podSelector':{'matchLabels':{'cloudjudge.io/test-client':'true'}},'policyTypes':['Egress'],'egress':[{'to':[peer],'ports':[{'port':4000},{'port':6379}]},{'to':[{'namespaceSelector':{'matchLabels':{'kubernetes.io/metadata.name':'kube-system'}},'podSelector':{'matchLabels':{'k8s-app':'kube-dns'}}}],'ports':[{'port':53,'protocol':'UDP'},{'port':53,'protocol':'TCP'}]}]}}
allow_ingress={'apiVersion':'networking.k8s.io/v1','kind':'NetworkPolicy','metadata':{'name':'e2e-client','namespace':'cloudjudge'},'spec':{'podSelector':peer['podSelector'],'policyTypes':['Ingress'],'ingress':[{'from':[{'namespaceSelector':{'matchLabels':{'kubernetes.io/metadata.name':'cloudjudge-judge'}},'podSelector':{'matchLabels':{'cloudjudge.io/test-client':'true'}}}],'ports':[{'port':4000},{'port':6379}]}]}}
run(['apply','-f','-'],json.dumps(allow_egress))
run(['apply','-f','-'],json.dumps(allow_ingress))
pod={'apiVersion':'v1','kind':'Pod','metadata':{'name':'e2e-client','namespace':'cloudjudge-judge','labels':{'app.kubernetes.io/name':'e2e-client','cloudjudge.io/test-client':'true'}},'spec':{'restartPolicy':'Never','activeDeadlineSeconds':180,'automountServiceAccountToken':False,'containers':[{'name':'client','image':'cloudjudge-worker:remediation','imagePullPolicy':'Never','command':['sh','-c'],'args':['python /checks/probe.py && python /checks/client.py'],'env':[{'name':'API_URL','value':'http://backend.cloudjudge.svc.cluster.local:4000'},{'name':'REDIS_URL','valueFrom':{'secretKeyRef':{'name':'e2e-client','key':'REDIS_URL'}}}],'resources':{'requests':{'cpu':'50m','memory':'64Mi'},'limits':{'cpu':'1','memory':'256Mi'}},'securityContext':{'runAsNonRoot':True,'runAsUser':10001,'allowPrivilegeEscalation':False,'readOnlyRootFilesystem':True,'capabilities':{'drop':['ALL']}},'volumeMounts':[{'name':'checks','mountPath':'/checks','readOnly':True}]}],'volumes':[{'name':'checks','configMap':{'name':'e2e-client'}}]}}
try:
 run(['apply','-f','-'],json.dumps(pod))
 if args.crash_worker:
  for _ in range(120):
   result=run(['-n','cloudjudge','exec','redis-0','-c','redis','--','sh','-c',
    'export REDISCLI_AUTH="$REDIS_BACKEND_PASSWORD"; total=0; for key in $(redis-cli --no-auth-warning --user backend --scan --pattern "cloudjudge:grading:processing:*"); do n=$(redis-cli --no-auth-warning --user backend LLEN "$key"); total=$((total+n)); done; echo "$total"'],check=False)
   if result.strip().isdigit() and int(result.strip())>0:break
   time.sleep(.1)
  else:raise RuntimeError('No live claim observed for fault injection')
  candidates=json.loads(run(['-n','cloudjudge-judge','get','pods','-l','app.kubernetes.io/name=grading-worker','-o','json']))['items']
  candidates=[p for p in candidates if p['metadata']['name']!='e2e-client']
  assert len(candidates)==1, 'Fault injection expects exactly one real worker'
  run(['-n','cloudjudge-judge','delete','pod',candidates[0]['metadata']['name'],'--grace-period=0','--force','--wait=false'])
  print('Injected abrupt Pod death after observing a real processing claim; waiting for automatic recovery')
 result=run(['-n','cloudjudge-judge','wait','--for=jsonpath={.status.phase}=Succeeded','pod/e2e-client','--timeout=170s'],check=False)
 logs=run(['-n','cloudjudge-judge','logs','e2e-client'],check=False)
 print(result);print(logs)
 phase=run(['-n','cloudjudge-judge','get','pod','e2e-client','-o','jsonpath={.status.phase}'])
 if phase!='Succeeded':raise RuntimeError('E2E client did not succeed')
finally:
 run(['-n','cloudjudge-judge','delete','pod','e2e-client','--ignore-not-found=true'],check=False)
 run(['-n','cloudjudge-judge','delete','secret','e2e-client','--ignore-not-found=true'],check=False)
 run(['-n','cloudjudge-judge','delete','configmap','e2e-client','--ignore-not-found=true'],check=False)
 for ns in ['cloudjudge','cloudjudge-judge']:run(['-n',ns,'delete','networkpolicy','e2e-client','--ignore-not-found=true'],check=False)
