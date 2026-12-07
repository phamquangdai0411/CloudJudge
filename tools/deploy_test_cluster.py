"""Install app resources only into explicitly isolated cloudjudge-remediation profile.
Requires KEDA, ingress, metrics-server, verified gVisor and locally loaded remediation images.
Secrets generated through stdin; no secret files or credential values logged.
"""
import json
import os
from pathlib import Path
import secrets
import subprocess
import yaml
root=Path(__file__).resolve().parents[1]
kube=root/'audit/kubeconfig-remediation'
context='cloudjudge-remediation'
base=['kubectl','--kubeconfig',str(kube),'--context',context]
def run(args,stdin=None):
 p=subprocess.run(base+args,cwd=root,input=stdin,capture_output=True,text=True,encoding='utf-8',errors='replace',timeout=300)
 if p.returncode:
  # Avoid reflecting submitted Secret values or entire command arguments.
  raise RuntimeError('kubectl failed during '+args[0]+': '+p.stderr[:200])
 return p.stdout
nodes=json.loads(run(['get','nodes','-o','json']))['items']
if len(nodes)!=1 or nodes[0]['metadata']['name']!=context:raise SystemExit('Wrong test node')
run(['apply','-f','infrastructure/kubernetes/base/namespaces.yaml'])
# This helper deploys KEDA mode: never leave a separate CPU HPA controlling the same worker.
for kind, known in [('hpa', {'grading-worker-cpu', 'keda-hpa-grading-worker'}), ('scaledobject', {'grading-worker'})]:
 for obj in json.loads(run(['-n', 'cloudjudge-judge', 'get', kind, '-o', 'json']))['items']:
  if obj['spec'].get('scaleTargetRef', {}).get('name') == 'grading-worker':
   name = obj['metadata']['name']
   if name not in known: raise SystemExit('Unknown worker controller; inspect before deployment')
   if kind == 'hpa' and name == 'grading-worker-cpu':
    run(['-n', 'cloudjudge-judge', 'delete', 'hpa', name, '--wait=true'])
run(['create','namespace','monitoring','--dry-run=client','-o','yaml'])
# Idempotent: reuse Secret when present, never rotate existing DB passwords silently.
def secret(ns,name,data):
 check=subprocess.run(base+['-n',ns,'get','secret',name],capture_output=True)
 if check.returncode==0:return
 run(['apply','-f','-'],json.dumps({'apiVersion':'v1','kind':'Secret','metadata':{'name':name,'namespace':ns},'type':'Opaque','stringData':data}))
pg=secrets.token_hex(24);users={k:secrets.token_hex(24) for k in ['backend','worker','keda','metrics']}
# The initial deployment must create all dependent Secrets together; refuse partial state.
existing=json.loads(run(['-n','cloudjudge','get','secrets','-o','json']))['items']
if existing:
 required={'cloudjudge-postgres','cloudjudge-redis-users','cloudjudge-backend'}
 if not required.issubset({v['metadata']['name'] for v in existing}):raise SystemExit('Partial secret state; inspect without rotating')
 for name in ['cloudjudge-worker', 'keda-redis']:
  if subprocess.run(base + ['-n', 'cloudjudge-judge', 'get', 'secret', name], capture_output=True).returncode:
   raise SystemExit('Partial judge secret state; inspect without rotating')
else:
 secret('cloudjudge','cloudjudge-postgres',{'POSTGRES_USER':'cloudjudge','POSTGRES_PASSWORD':pg,'POSTGRES_DB':'cloudjudge'})
 secret('cloudjudge','cloudjudge-redis-users',users)
 secret('cloudjudge','cloudjudge-backend',{'DATABASE_URL':f'postgresql://cloudjudge:{pg}@postgres.cloudjudge.svc.cluster.local:5432/cloudjudge','REDIS_URL':f'redis://backend:{users["backend"]}@redis.cloudjudge.svc.cluster.local:6379/0','JWT_SECRET':secrets.token_hex(48)})
 secret('cloudjudge-judge','cloudjudge-worker',{'REDIS_URL':f'redis://worker:{users["worker"]}@redis.cloudjudge.svc.cluster.local:6379/0'})
 secret('cloudjudge-judge','keda-redis',{'username':'keda','password':users['keda']})
tls_ready=subprocess.run(base+['get','clusterissuer','cloudjudge-ca'],capture_output=True).returncode==0
render=run(['kustomize','infrastructure/kubernetes/overlays/keda'])
docs=list(yaml.safe_load_all(render))
images={'cloudjudge-backend:dev':'cloudjudge-api:remediation','cloudjudge-worker:dev':'cloudjudge-worker:remediation','cloudjudge-frontend:dev':'cloudjudge-frontend:remediation'}
for doc in docs:
 if doc.get('kind') in ['Deployment','StatefulSet']:
  spec=doc['spec']['template']['spec']
  for c in spec.get('containers',[])+spec.get('initContainers',[]):
   if c.get('image') in images:c['image']=images[c['image']];c['imagePullPolicy']='Never'
 # Current smoke uses the ingress controller's built-in test TLS cert until cert-manager is installed.
 # Keep HTTPS redirect; this is NOT validation of repository cert-manager CA issuance.
 if doc.get('kind')=='Ingress' and not tls_ready:doc['metadata'].pop('annotations',None);doc['metadata']['annotations']={'nginx.ingress.kubernetes.io/ssl-redirect':'true'}
run(['apply','-f','-'],yaml.safe_dump_all(docs))
for ns,kind,name in [('cloudjudge','statefulset','postgres'),('cloudjudge','statefulset','redis'),('cloudjudge','deployment','backend'),('cloudjudge','deployment','frontend'),('cloudjudge-judge','deployment','grading-worker')]:
 print(ns,kind,name,run(['-n',ns,'rollout','status',kind+'/'+name,'--timeout=180s']).strip(),flush=True)
print('App test deployment complete; TLS CA and monitoring remain independent checks')
