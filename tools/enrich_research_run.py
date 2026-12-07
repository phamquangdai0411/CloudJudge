"""Independent DB receipt and exact numeric analysis; never exports source, test data or credentials."""
import argparse,ast,csv,hashlib,io,json,math,re,subprocess
from datetime import datetime
from pathlib import Path
from research_receipts import metric_values,metric_rate
from research_cluster_observer import validate_export
ROOT=Path(__file__).resolve().parents[1];p=argparse.ArgumentParser();p.add_argument('run_dir',type=Path);a=p.parse_args();folder=a.run_dir.resolve()
assert folder.is_relative_to((ROOT/'audit/logs/research-matrix').resolve())
conditions=json.loads((folder/'conditions.json').read_text(encoding='utf-8'));receipt=json.loads((folder/'verdict.json').read_text(encoding='utf-8'));run_id=conditions['run_id'];assert re.fullmatch('[a-z0-9-]+',run_id)
common=ROOT/'load-tests/lib/common.js';current_hash=hashlib.sha256(common.read_bytes()).hexdigest()
assert current_hash in conditions['workload_hashes'].values(),'Do not silently map results to changed corpus'
text=common.read_text(encoding='utf-8').split('export const SOLUTIONS = [',1)[1].split('\n];',1)[0]
pattern=r"name: '([^']+)'.*?language: '([^']+)'.*?expected: '([^']+)'.*?source: ('(?:\\.|[^'\\])*')"
corpus=[]
for name,language,expected,literal in re.findall(pattern,text,re.S):
 source=ast.literal_eval(literal).encode();corpus.append(dict(name=name,language=language,expected=expected,source_md5=hashlib.md5(source).hexdigest(),source_sha256=hashlib.sha256(source).hexdigest()))
assert len(corpus)==6 and len({v['source_md5'] for v in corpus})==6
base=['kubectl','--kubeconfig',str(ROOT/'audit/kubeconfig-remediation'),'--context','cloudjudge-remediation']
nodes=json.loads(subprocess.check_output(base+['get','nodes','-o','json'],text=True))['items'];assert [n['metadata']['name'] for n in nodes]==['cloudjudge-remediation']
args=base+['-n','cloudjudge','exec','-i','postgres-0','--','sh','-c','psql -X -q --csv -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v run="$1"','sh','k6-'+run_id+'-%']
sql="SELECT s.id,s.language,s.status,s.created_at,s.started_at,s.finished_at,s.worker_id,s.attempt,s.max_time_ms,s.max_memory_kb,md5(s.source_code) AS source_md5 FROM submissions s JOIN users u ON u.id=s.user_id WHERE u.email LIKE :'run' ORDER BY s.created_at,s.id;"
result=subprocess.run(args,input=sql,capture_output=True,text=True,encoding='utf-8',timeout=60);assert result.returncode==0,'DB receipt query failed'
rows=list(csv.DictReader(result.stdout.splitlines()));original=list(csv.DictReader((folder/'submissions.csv').read_text(encoding='utf-8').splitlines()))
assert len(rows)==len(original) and {r['id'] for r in rows}=={r['id'] for r in original},'Submission identities changed between receipts'
(folder/'submissions-with-corpus.csv').write_text(result.stdout,encoding='utf-8')
lookup={c['source_md5']:c for c in corpus};unknown=[];mismatches=[];false_tle=[];system_errors=[];invalid=[];e2e=[];wait=[];grade=[];distribution={c['name']:0 for c in corpus}
def stamp(s):return datetime.fromisoformat(s.replace('Z','+00:00'))
for row in rows:
 item=lookup.get(row['source_md5'])
 if item is None:unknown.append(row['id'])
 else:
  distribution[item['name']]+=1
  if row['status']!=item['expected'] or row['language']!=item['language']:mismatches.append(row['id'])
  if item['expected']=='accepted' and row['status']=='time_limit_exceeded':false_tle.append(row['id'])
 if row['status']=='system_error':system_errors.append(row['id'])
 try:
  created,started,finished=map(stamp,[row['created_at'],row['started_at'],row['finished_at']]);assert created<=started<=finished
  e2e.append((finished-created).total_seconds()*1000);wait.append((started-created).total_seconds()*1000);grade.append((finished-started).total_seconds()*1000)
 except (ValueError,AssertionError):invalid.append(row['id'])
def quantiles(values):
 data=sorted(values)
 def q(p):
  index=(len(data)-1)*p;lo=math.floor(index);hi=math.ceil(index)
  return round(data[lo]+(data[hi]-data[lo])*(index-lo),3) if data else None
 return {'n':len(data),'p50_ms':q(.5),'p95_ms':q(.95),'max_ms':max(data) if data else None}
summary=json.loads((folder/'summary.json').read_text(encoding='utf-8'))
lag_metric=summary.get('metrics',{}).get('cj_schedule_lag_ms',{});lag=lag_metric.get('values',lag_metric).get('max')
schedule_valid=isinstance(lag,(float,int)) and 0<=lag<=1000
def metric(key):
 item=summary.get('metrics',{}).get(key,{});return item.get('values',item)
raw_metric_gate=(receipt['k6_exit']==0 and not receipt['oom'] and metric('cj_submissions_accepted').get('count')==300 and metric('cj_submissions_terminal').get('count')==300 and metric_rate(summary,'cj_verdict_mismatch')==0 and metric('cj_false_tle').get('count')==0 and metric('cj_system_errors').get('count')==0)
samples=list(csv.DictReader((folder/'samples.csv').read_text(encoding='utf-8').splitlines()))
sample_times=[];invalid_samples=0
for row in samples:
 try:
  instant=stamp(row['time_utc']);float(row['worker_ready']);int(row['pending']);int(row['inflight']);sample_times.append(instant)
 except (ValueError,KeyError):invalid_samples+=1
sample_gaps=[(b-a).total_seconds() for a,b in zip(sample_times,sample_times[1:])]
known_created=[stamp(row['created_at']) for row in rows if row['created_at']]
known_finished=[stamp(row['finished_at']) for row in rows if row['finished_at']]
coverage=bool(sample_times and known_created and known_finished and sample_times[0]<=min(known_created) and sample_times[-1]>=max(known_finished))
sampler_valid=len(sample_times)>=3 and invalid_samples==0 and all(0<gap<=15 for gap in sample_gaps) and coverage
arrival_span=(max(known_created)-min(known_created)).total_seconds() if known_created else None
window_quality=validate_export(folder,conditions,samples) if conditions.get('measurement_protocol',{}).get('name')=='cluster-log-observations-v3' else None
valid=schedule_valid and sampler_valid and (window_quality is None or window_quality['valid']) and raw_metric_gate and len(rows)==300 and len({r['id'] for r in rows})==300 and not any([unknown,mismatches,false_tle,system_errors,invalid])
analysis={'run_id':run_id,'pilot':receipt['pilot'],'workload_hashes':conditions['workload_hashes'],'measurement_protocol':conditions.get('measurement_protocol'),'initial_receipt_passed':receipt['passed'],'raw_metric_gate':raw_metric_gate,'parser_note':'Legacy k6 summary Rate uses value, structured summaries may use rate. Original receipt retained; independent analysis validates raw metrics plus DB.','mode':receipt['mode'],'profile':receipt['profile'],'independent_passed':valid,'sampler_quality':{'valid':sampler_valid,'samples':len(sample_times),'invalid_samples':invalid_samples,'max_gap_seconds':max(sample_gaps) if sample_gaps else None,'covers_all_submission_times':coverage,'declared_max_gap_seconds':15},'actual_first_to_last_accept_seconds':arrival_span,'http_requests':metric('http_reqs').get('count'),'http_error_rate':metric_rate(summary,'http_req_failed'),'schedule_lag_max_ms':lag,'declared_max_schedule_lag_ms':1000,'submissions':len(rows),'terminal':sum(bool(r['finished_at']) for r in rows),'source_corpus':corpus,'distribution':distribution,'unknown_corpus_ids':unknown,'mismatch_ids':mismatches,'false_tle_ids':false_tle,'system_error_ids':system_errors,'invalid_timeline_ids':invalid,'end_to_end':quantiles(e2e),'queue_wait':quantiles(wait),'grading':quantiles(grade),'quantile_definition':'Linear interpolation at (n-1)*p on sorted exact DB intervals; ms. No invalid row silently converted to zero.','timestamp_resolution_note':'DB CSV retains microseconds; API Date serialization truncates to milliseconds. Small sub-ms differences from k6 API intervals are expected.', 'source_md5_usage':'Synthetic fixture identifier only, not encryption or a security guarantee.'}
analysis['observer_window_quality']=window_quality
(folder/'independent-analysis.json').write_text(json.dumps(analysis,indent=2)+'\n',encoding='utf-8')
print(json.dumps({k:analysis[k] for k in ['run_id','pilot','independent_passed','submissions','terminal','distribution','end_to_end']}))
assert valid,'Independent receipt failed: keep this run and do not proceed to official comparisons'
