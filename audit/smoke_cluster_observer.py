import sys,os,json,time,subprocess,csv
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'tools'))
from research_cluster_observer import ClusterObserver,validate_export,protocol
root=Path(__file__).resolve().parents[1]
base=['kubectl','--kubeconfig',str(root/'audit/kubeconfig-remediation'),'--context','cloudjudge-remediation']
assert [n['metadata']['name'] for n in json.loads(subprocess.check_output(base+['get','nodes','-o','json'],text=True))['items']]==['cloudjudge-remediation']
service=json.loads(subprocess.check_output(base+['-n','default','get','service','kubernetes','-o','json'],text=True))['spec']['clusterIP']
out=root/'audit/logs/research-observer-v3-smoke';out.mkdir(exist_ok=False)
with ClusterObserver(root,base,dict(os.environ),'192.168.49.2',service) as observer:
 print(json.dumps({'observer_pod':observer.name,'idle_smoke_only':True}),flush=True)
 observer.started=True
 try:
  for _ in range(15):
   try:first=observer.latest();break
   except Exception:
    print(json.dumps({'startup_frames':observer.frames}),flush=True);time.sleep(2)
  else:raise RuntimeError('No valid agent samples')
  observer.window_start=first['time_utc'];observer.terminal_confirmed_at=first['time_utc']
  for _ in range(13):
   row=observer.latest();print(json.dumps(row),flush=True);time.sleep(5)
  observer.window_end=observer.latest()['time_utc']
  receipt=observer.receipt();receipt['idle_smoke_only']=True;receipt['measurement_protocol']=protocol(root)
  checks={}
  for namespace,verb,resource in [('cloudjudge','get','deployments/backend'),('cloudjudge-judge','get','deployments/grading-worker'),('cloudjudge','get','secrets'),('cloudjudge','patch','deployments/backend'),('cloudjudge','get','deployments/frontend')]:
   p=subprocess.run(base+['-n',namespace,'auth','can-i',verb,resource,'--as=system:serviceaccount:cloudjudge-judge:'+observer.name],capture_output=True,text=True,timeout=15)
   checks[namespace+'/'+verb+'/'+resource]=p.stdout.strip()
  receipt['rbac_checks']=checks
  (out/'receipt.json').write_text(json.dumps(receipt,indent=2),encoding='utf-8')
 finally:observer.export(out)
 rows=list(csv.DictReader((out/'samples.csv').read_text(encoding='utf-8').splitlines()))
 quality=validate_export(out,{'measurement_window_start':observer.window_start},rows)
 print(json.dumps({'window_quality':quality,'rbac_checks':checks}),flush=True)
 assert quality['valid'] and list(checks.values())==['yes','yes','no','no','no']
