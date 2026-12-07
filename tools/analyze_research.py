"""Analyze an actual load-tests result folder; never synthesizes missing samples."""
import argparse
import csv
import json
from datetime import datetime
from pathlib import Path
p=argparse.ArgumentParser();p.add_argument('result_dir',type=Path);a=p.parse_args()
summary=json.loads((a.result_dir/'summary.json').read_text(encoding='utf-8-sig'))
rows=list(csv.DictReader((a.result_dir/'samples.csv').open(encoding='utf-8-sig')))
valid=[]
for r in rows:
 try:
  time=datetime.fromisoformat(r['time_utc'].replace('Z','+00:00')).timestamp()
  valid.append((time,float(r['worker_ready'] or 0),int(r['pending']),int(r.get('inflight') or 0)))
 except (ValueError,TypeError):continue
valid.sort()
pod_minutes=sum((b[0]-a[0])*(a[1]+b[1])/2/60 for a,b in zip(valid,valid[1:]) if 0 < b[0]-a[0] <= 15)
metrics=summary.get('metrics',{})
def values(name):
 metric=metrics.get(name)
 return None if metric is None else metric.get('values',metric)
result={'sample_count':len(valid),'skipped_samples':len(rows)-len(valid),
 'excluded_gap_seconds':sum(b[0]-a[0] for a,b in zip(valid,valid[1:]) if b[0]-a[0]>15),
 'max_pending':max((r[2] for r in valid),default=None),
 'ready_pod_minutes_trapezoid':pod_minutes if len(valid)>1 else None,
 'end_to_end':values('cj_end_to_end'),'accepted_submissions':values('cj_submissions_accepted'),
 'terminal_submissions':values('cj_submissions_terminal'),'mismatch':values('cj_verdict_mismatch'),
 'false_tle':values('cj_false_tle'),'system_errors':values('cj_system_errors'),
 'scale_to_2_ready_seconds':next((r[0]-valid[0][0] for r in valid if r[1]>=2),None) if valid else None,
 'definitions':{'pod_minutes':'trapezoid integration of Ready replicas between retained samples; not billed pod lifetime',
 'scale_to_2_ready_seconds':'first sample Ready>=2 minus first retained sample; null if never reached; not time from arbitrary trigger',
 'limitations':'coarse polling; missing samples not interpolated across unknown readiness; historical time-only CSV is rejected; pilot unless repetitions/control conditions documented'}}
print(json.dumps(result,ensure_ascii=False,indent=2))
