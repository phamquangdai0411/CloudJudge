"""20 benign C++ submissions and observe real scale/drain; not a research benchmark."""
import argparse
import csv
from datetime import datetime,timezone
import json
from pathlib import Path
import subprocess
import sys
import time
p=argparse.ArgumentParser();p.add_argument('mode',choices=['fixed','hpa','keda']);a=p.parse_args()
root=Path(__file__).resolve().parents[1];out=root/'audit/logs'/('scaling-'+a.mode+'-'+datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ'));out.mkdir(parents=True)
base=['kubectl','--kubeconfig',str(root/'audit/kubeconfig-remediation'),'--context','cloudjudge-remediation']
def cmd(args):
 return subprocess.run(base+args,capture_output=True,text=True,encoding='utf-8',errors='replace',timeout=20)
log=(out/'client.log').open('w',encoding='utf-8')
child=subprocess.Popen([sys.executable,'-X','utf8','tools/cluster_checks.py','--burst'],cwd=root,stdout=log,stderr=log,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
conditions={'mode':a.mode,'pilot':True,'git_commit':subprocess.check_output(['git','-c','safe.directory='+root.as_posix(),'rev-parse','HEAD'],cwd=root,text=True).strip(),
 'dirty':bool(subprocess.check_output(['git','-c','safe.directory='+root.as_posix(),'diff','--name-only'],cwd=root,text=True).strip()),
 'deployment':json.loads(cmd(['-n','cloudjudge-judge','get','deployment','grading-worker','-o','json']).stdout)['spec'],
 'hpa':json.loads(cmd(['-n','cloudjudge-judge','get','hpa','-o','json']).stdout)['items'],
 'node':json.loads(cmd(['get','nodes','-o','json']).stdout)['items'][0]['status']['capacity'],
 'metric_server_args':json.loads(cmd(['-n','kube-system','get','deployment','metrics-server','-o','json']).stdout)['spec']['template']['spec']['containers'][0]['args'],
 'outer_docker_limits':subprocess.check_output(['docker','inspect','--format','{{.HostConfig.NanoCpus}} {{.HostConfig.Memory}}','cloudjudge-remediation'],text=True).strip()}
(out/'conditions.json').write_text(json.dumps(conditions,ensure_ascii=False,indent=2),encoding='utf-8')
start=time.monotonic();consecutive=0;max_ready=0;count=0
try:
 with (out/'samples.csv').open('w',newline='',encoding='utf-8') as f:
  writer=csv.writer(f);writer.writerow(['time_utc','worker_desired','worker_ready','pending','hpa_cpu_or_queue'])
  while time.monotonic()-start < 480:
   result=cmd(['-n','cloudjudge-judge','get','deployment','grading-worker','-o','json'])
   d=json.loads(result.stdout);desired=d['spec'].get('replicas',0);ready=d.get('status',{}).get('readyReplicas',0)
   queue=cmd(['-n','cloudjudge','exec','redis-0','-c','redis','--','sh','-c','export REDISCLI_AUTH="$REDIS_KEDA_PASSWORD"; redis-cli --no-auth-warning --user keda LLEN cloudjudge:grading:pending']).stdout.strip()
   hpa=cmd(['-n','cloudjudge-judge','get','hpa','-o','json'])
   current=[{'name':o['metadata']['name'],'metrics':o.get('status',{}).get('currentMetrics'),'desired':o.get('status',{}).get('desiredReplicas')} for o in json.loads(hpa.stdout).get('items',[]) if o['spec']['scaleTargetRef']['name']=='grading-worker']
   writer.writerow([datetime.now(timezone.utc).isoformat(),desired,ready,queue,json.dumps(current)]);f.flush();count+=1;max_ready=max(max_ready,ready)
   if child.poll() is not None and queue=='0' and desired==1 and ready==1:consecutive+=1
   else:consecutive=0
   if consecutive>=3:break
   time.sleep(5)
  else:raise RuntimeError('Scale/drain did not finish within bounded pilot timeout')
 child.wait(timeout=5)
 if child.returncode:raise RuntimeError('Pilot client failed; inspect verdicts')
 result={'mode':a.mode,'pilot':True,'planned_submissions':20,'max_ready':max_ready,'samples':count,'seconds':time.monotonic()-start,'returned_to_one':True,'folder':str(out.relative_to(root))}
 (out/'summary.json').write_text(json.dumps(result,indent=2),encoding='utf-8')
 print(json.dumps(result))
 if a.mode!='fixed' and max_ready<2:raise RuntimeError('No live increase to 2 workers observed')
finally:
 if child.poll() is None:child.terminate();child.wait(timeout=15)
 log.close()
