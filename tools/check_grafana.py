"""Verify real dashboard/datasource query through localhost-only port-forward; redact all credentials."""
import base64
import json
from pathlib import Path
import subprocess
import time
import urllib.request
root=Path(__file__).resolve().parents[1]
base=['kubectl','--kubeconfig',str(root/'audit/kubeconfig-remediation'),'--context','cloudjudge-remediation','-n','monitoring']
secret=json.loads(subprocess.check_output(base+['get','secret','grafana-admin','-o','json']))['data']
user=base64.b64decode(secret['admin-user']).decode();pw=base64.b64decode(secret['admin-password']).decode()
auth=base64.b64encode((user+':'+pw).encode()).decode()
log=(root/'audit/logs/grafana-portforward.log').open('w')
forward=subprocess.Popen(base+['port-forward','--address','127.0.0.1','service/kps-grafana','33001:80'],stdout=log,stderr=log,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
def call(path,body=None):
 req=urllib.request.Request('http://127.0.0.1:33001'+path,data=None if body is None else json.dumps(body).encode(),headers={'Authorization':'Basic '+auth,'Content-Type':'application/json'})
 with urllib.request.urlopen(req,timeout=15) as res:return json.load(res)
try:
 for _ in range(100):
  try:
   health=call('/api/health')
   if health.get('database')=='ok':break
  except OSError:pass
  time.sleep(.2)
 else:raise RuntimeError('Grafana not ready')
 dashboard=call('/api/dashboards/uid/cloudjudge-overview')['dashboard']
 response=call('/api/ds/query',{'from':'now-5m','to':'now','queries':[{'refId':'A','datasource':{'type':'prometheus','uid':'prometheus'},'expr':'sum(cloudjudge_worker_jobs_total)','instant':True,'range':False,'format':'table'}]})
 frames=response['results']['A'].get('frames',[])
 if not frames or not any(frame.get('data',{}).get('values') for frame in frames):raise RuntimeError('Grafana datasource returned no actual samples')
 print(json.dumps({'database':health['database'],'version':health.get('version'),'dashboard_uid':dashboard['uid'],'panel_count':len(dashboard['panels']),'datasource_query':'sum(cloudjudge_worker_jobs_total)','frames':frames}))
finally:
 forward.terminate()
 try:forward.wait(timeout=10)
 except subprocess.TimeoutExpired:forward.kill();forward.wait()
 log.close()
