"""Read-only phase reconstruction; never starts, resumes, mutates, or cancels a workload."""
import csv,json,sys
from datetime import datetime,timedelta,timezone
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'tools'))
from export_research_evidence import numeric_receipt,read,invariant
HEAD='f951ff7ed075f7dd35ed61973bb5ee01f575b35d'
OUT=ROOT/'audit/logs/research-matrix'
def stamp(value):return datetime.fromisoformat(value.replace('Z','+00:00'))
def seconds(a,b):return round((b-a).total_seconds(),3)
records=[];signature=None
for folder in sorted(OUT.iterdir()):
 if not folder.is_dir() or not (folder/'independent-analysis.json').exists():continue
 c=read(folder/'conditions.json')
 if c['head']!=HEAD or c['pilot']:continue
 a=read(folder/'independent-analysis.json');v=read(folder/'verdict.json')
 assert a['independent_passed'] and v['passed'];numeric_receipt(folder,c)
 current=invariant(c)
 if signature is None:signature=current
 assert current==signature
 window=read(folder/'observer-window.json');start=stamp(window['start']);end=stamp(window['end']);terminal=stamp(window['terminal_confirmed_at'])
 run_start=datetime.strptime(folder.name[:16],'%Y%m%dt%H%M%Sz').replace(tzinfo=timezone.utc)
 rows=list(csv.DictReader((folder/'submissions-with-corpus.csv').read_text(encoding='utf-8').splitlines()))
 first=min(stamp(r['created_at']) for r in rows);last=max(stamp(r['created_at']) for r in rows);finished=max(stamp(r['finished_at']) for r in rows)
 frames=[json.loads(line) for line in (folder/'observer-raw.jsonl').read_text(encoding='utf-8').splitlines() if line.strip()]
 eligible=[];suffix=[];idle=[];baseline_ready=None;last_stable_start=None
 for row in frames:
  t=stamp(row.get('time_utc',row.get('utc')))
  if t>end:break
  worker_idle=row['type']=='sample' and row['pending']==row['inflight']==0 and row['worker_desired']==row['worker_ready']==1
  if worker_idle:suffix.append(t)
  else:suffix=[]
  if t>=run_start and baseline_ready is None:
   if worker_idle and row['backend_desired']==row['backend_ready']==1:idle.append(t)
   else:idle=[]
   if len(idle)>=3:baseline_ready=t
  if suffix and len(suffix)>=3 and seconds(suffix[0],t)>=50 and t>=terminal+timedelta(seconds=50):eligible.append(t)
 assert eligible
 last_stable_start=suffix[0]
 deadline=max(last_stable_start+timedelta(seconds=50),terminal+timedelta(seconds=50))
 record={'run_id':folder.name,'mode':c['mode'],'profile':c['profile'],'nominal_load_s':600,
  'preload_mode_baseline_metadata_s':seconds(run_start,start),
  'baseline_three_sample_observed_at':baseline_ready.isoformat() if baseline_ready else None,
  'mode_plus_baseline_until_third_sample_upper_s':seconds(run_start,baseline_ready) if baseline_ready else None,
  'after_baseline_sample_metadata_and_polling_upper_s':seconds(baseline_ready,start) if baseline_ready else None,
  'window_to_first_accept_s':seconds(start,first),'actual_first_to_last_accept_s':seconds(first,last),
  'window_start_to_last_accept_s':seconds(start,last),'post_last_accept_to_all_db_terminal_s':seconds(last,finished),
  'all_db_terminal_to_final_worker_minimum_observed_s':round(max(0,(last_stable_start-finished).total_seconds()),3),
  'remaining_required_confirmation_after_db_and_scale_s':round(max(0,(deadline-max(finished,last_stable_start)).total_seconds()),3),
  'sampling_quantization_after_exact_deadline_s':seconds(deadline,eligible[0]),
  'avoidable_delay_after_first_eligible_agent_sample_s':seconds(eligible[0],end),
  'measurement_window_s':seconds(start,end),'export_db_receipt_after_window_s':seconds(end,stamp(v['finished_at'])),
  'ready_pod_minutes':read(folder/'analysis.json')['ready_pod_minutes_trapezoid'],
  'observer_errors':window['included_errors'],'gap_max_s':a['sampler_quality']['max_gap_seconds'],
  'terminal_confirmed_at':terminal.isoformat(),'all_db_terminal_at':finished.isoformat(),'final_stable_worker_minimum_start':last_stable_start.isoformat(),
  'end_first_eligible_sample':eligible[0].isoformat(),'end_recorded':end.isoformat()}
 records.append(record)
report={'observed_at':datetime.now(timezone.utc).isoformat(),'head':HEAD,'completed_official_runs':len(records),'records':records,
 'definitions':{'load':'600s prescribed schedule. Actual acceptance span excludes edge offsets; starts include uninstrumented client setup. Do not shorten schedule to acceptance span.',
 'drain':'Last persisted submission acceptance -> last DB finished_at, not pure worker service time; can overlap nominal schedule tail.',
 'scale_down':'Last DB terminal -> start of final uninterrupted queue0/worker desiredReady1 suffix, clipped at0; includes observation granularity, not a scaler decision-latency claim.',
 'baseline':'Run-id timestamp -> measurement window includes mode switch, idle baseline and metadata. Exact time inside each command is not instrumented. Third idle sample is reconstructed from actual agent stream, not proof of host decision time.',
 'excess':'Window end minus earliest retained agent sample satisfying unchanged50s post-client plus50s stable-minimum rule. Agent5s cadence remains fixed; quantization after mathematical deadline is not removable without altering measurement rules.'},
 'savings':{'proven_removable_fixed_sleep_s':sum(r['avoidable_delay_after_first_eligible_agent_sample_s'] for r in records),
 'repeated_build_install_seed_s':0,'completed_run_reexecution_count':0,
 'baseline_polling_theoretical_upper_per_transition_s':3,'baseline_polling_upper_remaining_s':3*(30-len(records)),
 'baseline_polling_note':'Upper bound only:3s host polling jitter, not guaranteed saving. No change applied; initial idle state must be revalidated after each workload and mode switch.'},
 'decision':'No live controller edits: no observed fixed post-condition sleep, repeated build/dependency installation/import, or rerun of valid current-cohort receipts. Preserve running pipeline and exact protocol. Existing functional baselines/pilots are already reused by receipts/hashes; current environment idle state cannot be cached across new loads.'}
(ROOT/'audit/logs/research-timing-review.json').write_bytes((json.dumps(report,indent=2)+'\n').encode())
print(json.dumps(report,indent=2))
