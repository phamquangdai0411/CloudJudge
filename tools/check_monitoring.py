"""Read-only proxy checks, no exposed port or credential output."""
import json
from pathlib import Path
import subprocess
from urllib.parse import quote
root=Path(__file__).resolve().parents[1]
base=['kubectl','--kubeconfig',str(root/'audit/kubeconfig-remediation'),'--context','cloudjudge-remediation']
def raw(path):
 p=subprocess.run(base+['get','--raw',path],capture_output=True,text=True,encoding='utf-8',timeout=30,check=True)
 return json.loads(p.stdout)
prefix='/api/v1/namespaces/monitoring/services/http:kps-kube-prometheus-stack-prometheus:9090/proxy'
targets=raw(prefix+'/api/v1/targets')['data']['activeTargets']
ours=[{'job':t['labels'].get('job'),'health':t['health'],'error':t.get('lastError')} for t in targets if t['labels'].get('job','') in ['monitoring/grading-worker','monitoring/redis','monitoring/ingress-nginx']]
print(json.dumps({'targets':ours}))
for expr in ['cloudjudge_worker_jobs_total','cloudjudge_worker_queue_wait_seconds_count','cloudjudge_worker_end_to_end_seconds_count','redis_up','kube_deployment_status_replicas_available{deployment="grading-worker"}']:
 result=raw(prefix+'/api/v1/query?query='+quote(expr,safe=''))
 print(json.dumps({'query':expr,'status':result['status'],'results':result['data']['result']}))
 if not result['data']['result']:raise RuntimeError('No real samples for '+expr)
if {t['job'] for t in ours} != {'monitoring/grading-worker','monitoring/redis','monitoring/ingress-nginx'} or any(t['health']!='up' for t in ours):raise RuntimeError('CloudJudge targets not all UP')
