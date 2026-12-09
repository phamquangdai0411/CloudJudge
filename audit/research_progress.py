import json,subprocess,datetime,re
from pathlib import Path
root=Path(__file__).resolve().parents[1]
progress=json.loads((root/'audit/logs/research-matrix/progress.json').read_text(encoding='utf-8'))
run_id=progress['run_id'];assert re.fullmatch('[a-z0-9-]+',run_id)
folder=root/'audit/logs/research-matrix'/run_id
base=['kubectl','--kubeconfig',str(root/'audit/kubeconfig-remediation'),'--context','cloudjudge-remediation']
result={'progress':progress}
if (folder/'conditions.json').exists():
 conditions=json.loads((folder/'conditions.json').read_text(encoding='utf-8'));observer=conditions.get('observer',{}).get('pod')
 if observer:
  assert re.fullmatch('cj-observer-[a-f0-9]{12}',observer)
  raw=folder/'observer-raw.jsonl'
  if raw.exists():data=raw.read_text(encoding='utf-8');result['observer_stream']='exported local artifact'
  else:
   p=subprocess.run(base+['-n','cloudjudge-judge','logs',observer],capture_output=True,text=True,encoding='utf-8',timeout=10)
   data=p.stdout if p.returncode==0 else '';result['observer_stream']='live Pod log' if p.returncode==0 else 'temporarily unavailable'
  frames=[json.loads(line) for line in data.splitlines() if line.strip()]
  start=conditions.get('measurement_window_start');frames=[row for row in frames if not start or row.get('time_utc',row.get('utc'))>=start]
  samples=[row for row in frames if row.get('type')=='sample']
  if samples:
   times=[datetime.datetime.fromisoformat(row['time_utc']) for row in samples]
   result['agent']={'samples':len(samples),'errors':sum(row.get('type')=='error' for row in frames),'max_gap_s':max(((b-a).total_seconds() for a,b in zip(times,times[1:])),default=None),'max_observation_ms':max(row['observation_span_ms'] for row in samples),'max_pending':max(row['pending'] for row in samples),'last':samples[-1]}
if progress.get('mode')=='hpa':
 try:
  p=subprocess.run(base+['-n','cloudjudge-judge','get','hpa','grading-worker-cpu','-o','json'],capture_output=True,text=True,encoding='utf-8',timeout=8)
  if p.returncode==0:
   h=json.loads(p.stdout);s=h.get('status',{})
   diagnostic={'queried_at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'run_id':run_id,'source':'ad-hoc read-only HPA status, not primary sampler','current_replicas':s.get('currentReplicas'),'desired_replicas':s.get('desiredReplicas'),'metrics':s.get('currentMetrics',[]),'conditions':[{k:x.get(k) for k in ['type','status','reason','lastTransitionTime']} for x in s.get('conditions',[])]}
   with (folder/'hpa-diagnostics.jsonl').open('a',encoding='utf-8') as stream:stream.write(json.dumps(diagnostic)+'\n')
   result['hpa_diagnostic']=diagnostic
 except subprocess.TimeoutExpired:result['hpa_diagnostic']='observation timeout; primary collector remains independent'
print(json.dumps(result,ensure_ascii=False,indent=2))
p=subprocess.run(['docker','ps','--filter','name=cj-k6-','--format','{{.Names}} {{.Status}}'],capture_output=True,text=True,timeout=10)
print(p.stdout.strip() or 'No live k6 container')
