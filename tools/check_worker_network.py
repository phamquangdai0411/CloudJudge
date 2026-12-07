"""Read-only finite TCP probes from the real queue worker, without extra NetworkPolicies."""
import json
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[1]
BASE = ['kubectl', '--kubeconfig', str(ROOT / 'audit/kubeconfig-remediation'), '--context', 'cloudjudge-remediation']
nodes = json.loads(subprocess.check_output(BASE + ['get', 'nodes', '-o', 'json']))['items']
assert len(nodes) == 1 and nodes[0]['metadata']['name'] == 'cloudjudge-remediation'
pods = json.loads(subprocess.check_output(BASE + ['-n', 'cloudjudge-judge', 'get', 'pods', '-l', 'app.kubernetes.io/name=grading-worker', '-o', 'json']))['items']
pod = next(p['metadata']['name'] for p in pods if not p['metadata'].get('deletionTimestamp') and
           any(c['type'] == 'Ready' and c['status'] == 'True' for c in p['status'].get('conditions', [])))
script = """import json,socket
checks=[]
for name,host,port,expected in [('redis','redis.cloudjudge.svc.cluster.local',6379,True),('api','backend.cloudjudge.svc.cluster.local',4000,True),('postgres','postgres.cloudjudge.svc.cluster.local',5432,False),('internet','1.1.1.1',80,False),('kubernetes_api','kubernetes.default.svc.cluster.local',443,False)]:
 try:
  s=socket.create_connection((host,port),timeout=2);s.close();connected=True
 except OSError: connected=False
 checks.append({'name':name,'connected':connected,'expected':expected})
 assert connected==expected,name+' NetworkPolicy mismatch'
print(json.dumps({'real_worker_network':checks,'dns_service_names':True}))
"""
subprocess.run(BASE + ['-n', 'cloudjudge-judge', 'exec', pod, '-c', 'worker', '--', 'python', '-c', script], check=True, timeout=30)
