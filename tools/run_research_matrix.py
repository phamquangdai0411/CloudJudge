"""Controlled local k6 pilot/matrix. Raw logs stay ignored; compact numeric receipts can be reviewed separately."""
import argparse,base64,csv,hashlib,itertools,json,os,random,statistics,subprocess,sys,time,uuid
from datetime import datetime,timezone,timedelta
from pathlib import Path
from research_receipts import metric_values,metric_rate
from research_protocol import schedule
from research_observation import sampling_delay
from research_cluster_observer import ClusterObserver,protocol as observer_protocol
from research_host_resources import snapshot as host_snapshot,require_headroom,fixed_condition as host_fixed
ROOT=Path(__file__).resolve().parents[1];LAB=ROOT/'audit';BASE=['kubectl','--kubeconfig',str(LAB/'kubeconfig-remediation'),'--context','cloudjudge-remediation']
parser=argparse.ArgumentParser();group=parser.add_mutually_exclusive_group(required=True);group.add_argument('--pilot',action='store_true');group.add_argument('--matrix',action='store_true');parser.add_argument('--mode',choices=['fixed','hpa','keda'],default='fixed');parser.add_argument('--profile',choices=['steady','late'],default='steady');parser.add_argument('--seed',type=int,default=42);parser.add_argument('--repeats',type=int,default=5);a=parser.parse_args()
if not 1<=a.seed<=0xffffffff or (a.matrix and a.repeats<5):parser.error('positive uint32 seed and at least five matrix repeats required')
ENV=dict(os.environ,KUBECONFIG=str(LAB/'kubeconfig-remediation'))
OUT=LAB/'logs/research-matrix';OUT.mkdir(parents=True,exist_ok=True)
def run(args,body=None,timeout=60,check=True):
 p=subprocess.run([str(x) for x in args],input=body,capture_output=True,text=True,encoding='utf-8',errors='replace',timeout=timeout,env=ENV,cwd=ROOT)
 if check and p.returncode:raise RuntimeError('Command failed: '+str(args[0])+' '+str(args[1]))
 return p

def k(args,body=None,timeout=60):return run(BASE+args,body,timeout).stdout

def obj(args,timeout=60):return json.loads(k(args,timeout=timeout))
def now():return datetime.now(timezone.utc).isoformat()
def hashes():return {str(p.relative_to(ROOT)).replace('\\','/'):hashlib.sha256(p.read_bytes()).hexdigest() for p in list((ROOT/'load-tests/lib').glob('*.js'))+[ROOT/'load-tests/research-submit.js']}
def measurement_protocol():return {**observer_protocol(ROOT),'controller_sha256':hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),'host_guard_sha256':hashlib.sha256((ROOT/'tools/research_host_resources.py').read_bytes()).hexdigest(),'analyzer_hashes':{name:hashlib.sha256((ROOT/'tools'/name).read_bytes()).hexdigest() for name in ['enrich_research_run.py','analyze_research.py','research_receipts.py']}}
assert [n['metadata']['name'] for n in obj(['get','nodes','-o','json'])['items']]==['cloudjudge-remediation']
assert 1<=a.seed<=0xffffffff
# Functional gates are required even for a measurement pilot.
bank=json.loads((ROOT/'qa/results/bank-api.json').read_text(encoding='utf-8'));assert len(bank['results'])==2 and all(len(rows)==62 and all(r['actual']==r['expected'] for r in rows) for rows in bank['results'].values())
cpu=json.loads((ROOT/'qa/results/cpu-parity.json').read_text(encoding='utf-8'));assert not cpu['failures'] and len(cpu['parallel'])>=10
security=json.loads((ROOT/'qa/results/full-security.json').read_text(encoding='utf-8'));assert security['unique_sandbox_security_tests_passed']==37
cleanup=json.loads((ROOT/'qa/results/limits-cleanup.json').read_text(encoding='utf-8'));assert cleanup['controller_exit']==0 and all(r['actual']==r['expected'] for r in cleanup['records'] if 'actual' in r) and any(r.get('cleanup',{}).get('stable') for r in cleanup['records'])
memory_recovery=json.loads((ROOT/'qa/results/memory-recovery.json').read_text(encoding='utf-8'));assert memory_recovery['completed_runs']==33 and not memory_recovery['failures'] and not memory_recovery['recalibrated'],'Post-exhaustion targeted correctness must pass before new load'
assert host_fixed(memory_recovery['memory_after'])==host_fixed(host_snapshot()),'Host memory configuration changed since targeted correctness check'
if a.matrix:
 assert run(['git','-c','safe.directory='+ROOT.as_posix(),'status','--porcelain','--untracked-files=no']).stdout.strip()=='','Commit tracked changes before official matrix'
 unknown=run(['git','-c','safe.directory='+ROOT.as_posix(),'ls-files','--others','--exclude-standard']).stdout.splitlines();assert all(p.startswith('audit/') for p in unknown),'Commit new source before official matrix'
 pilots=[json.loads(p.read_text(encoding='utf-8')) for p in OUT.glob('*/independent-analysis.json')]
 assert {'steady','late'}.issubset({p['profile'] for p in pilots if p.get('pilot') and p.get('independent_passed') and p.get('workload_hashes')==hashes() and p.get('measurement_protocol')==measurement_protocol()}),'Two successful full-duration profile pilots with current measurement protocol required'
node=json.loads(run(['docker','inspect','cloudjudge-remediation']).stdout)[0];network,net=next(iter(node['NetworkSettings']['Networks'].items()));target=net['IPAddress']
ca=base64.b64decode(obj(['-n','cert-manager','get','secret','cloudjudge-ca','-o','json'])['data']['ca.crt']);ca_path=OUT/'ca.crt';ca_path.write_bytes(ca)
run(['docker','image','inspect','grafana/k6:2.4.0'])

def db(sql,run_id):
 args=['-n','cloudjudge','exec','-i','postgres-0','--','sh','-c','psql -X -q --csv -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v run="$1"','sh','k6-'+run_id+'-%']
 return k(args,sql)
values=metric_values
protocol_head=run(['git','-c','safe.directory='+ROOT.as_posix(),'rev-parse','HEAD']).stdout.strip()
protocol_hashes=hashes();signatures=[]
def execute_run(mode,profile,seed,repeat,observer):
 sample=observer.latest
 host_memory=host_snapshot();require_headroom(host_memory)
 if a.matrix:
  assert run(['git','-c','safe.directory='+ROOT.as_posix(),'rev-parse','HEAD']).stdout.strip()==protocol_head and not run(['git','-c','safe.directory='+ROOT.as_posix(),'status','--porcelain','--untracked-files=no']).stdout.strip(),'Source changed during matrix'
  assert hashes()==protocol_hashes,'Workload changed during matrix'
 run_id=datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ').lower()+'-'+mode+'-'+profile+'-'+str(repeat)+'-'+uuid.uuid4().hex[:6]
 out=OUT/run_id;out.mkdir();name='cj-k6-'+uuid.uuid4().hex[:12]
 run([sys.executable,'tools/set_scaling_mode.py',mode,'--test-context','cloudjudge-remediation','--local-remediation-images'],timeout=180)
 k(['-n','cloudjudge-judge','rollout','status','deployment/grading-worker','--timeout=180s'],timeout=190)
 # Idle baseline for three observations; never clear shared Redis/DB to make a run pass.
 idle=0;previous_idle_timestamp=None
 for _ in range(180):
  try:s=sample()
  except (subprocess.TimeoutExpired,RuntimeError,ValueError) as exc:
   idle=0
   (OUT/'progress.json').write_text(json.dumps({'run_id':run_id,'phase':'idle_observation_unavailable','error_class':type(exc).__name__},indent=2),encoding='utf-8')
   time.sleep(3);continue
  stable_idle=s['pending']==s['inflight']==0 and s['worker_desired']==s['worker_ready']==1 and s['backend_desired']==s['backend_ready']==1
  if not stable_idle:idle=0
  elif s['time_utc']!=previous_idle_timestamp:idle+=1
  previous_idle_timestamp=s['time_utc']
  (OUT/'progress.json').write_text(json.dumps({'run_id':run_id,'mode':mode,'profile':profile,'pilot':a.pilot,'phase':'waiting_idle_worker_and_backend_baseline','sample':s},indent=2),encoding='utf-8')
  if idle>=3:break
  time.sleep(3)
 else:raise RuntimeError('Cannot establish idle minimum-replica baseline')
 unfinished=db("SELECT count(*) AS n FROM submissions WHERE status IN ('queued','running');",run_id)
 assert int(list(csv.DictReader(unfinished.splitlines()))[0]['n'])==0,'Reconcile unfinished submissions before measuring'
 pods=obj(['get','pods','-A','-o','json'])['items'];deployment=obj(['-n','cloudjudge-judge','get','deployment','grading-worker','-o','json'])['spec']
 conditions={'run_id':run_id,'started_at':now(),'pilot':a.pilot,'mode':mode,'profile':profile,'seed':seed,'repeat':repeat,'head':run(['git','-c','safe.directory='+ROOT.as_posix(),'rev-parse','HEAD']).stdout.strip(),'tracked_dirty':bool(run(['git','-c','safe.directory='+ROOT.as_posix(),'status','--porcelain','--untracked-files=no']).stdout.strip()),'workload_hashes':hashes(),'tool_hash':hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),'source_corpus':'six versioned sample-sum solutions in load-tests/lib/common.js; 30-problem bank is separate correctness corpus','node_capacity':obj(['get','nodes','-o','json'])['items'][0]['status']['capacity'],'outer_node_quota':run(['docker','inspect','--format','{{.HostConfig.NanoCpus}} {{.HostConfig.Memory}}','cloudjudge-remediation']).stdout.strip(),'worker_resources':{c['name']:c['resources'] for c in deployment['template']['spec']['containers']},'worker_runtime':deployment['template']['spec']['runtimeClassName'],'worker_hpa':obj(['-n','cloudjudge-judge','get','hpa','-o','json'])['items'],'worker_scaledobjects':obj(['-n','cloudjudge-judge','get','scaledobject','-o','json'])['items'],'metric_server_args':obj(['-n','kube-system','get','deployment','metrics-server','-o','json'])['spec']['template']['spec']['containers'][0]['args'],'images':[{'namespace':p['metadata']['namespace'],'pod':p['metadata']['name'],'containers':[{key:c.get(key) for key in ['name','image','imageID']} for c in p['status'].get('containerStatuses',[])]} for p in pods if p['metadata']['namespace'] in ['cloudjudge','cloudjudge-judge']],'client_image':json.loads(run(['docker','image','inspect','grafana/k6:2.4.0']).stdout)[0]['Id'],'client_limits':{'cpu':1,'memory':'1GiB','pids':128},'tls':'CA and hostname verified, direct test Ingress via private Docker network','tls_ca_sha256':hashlib.sha256(ca).hexdigest()}
 backend_template=obj(['-n','cloudjudge','get','deployment','backend','-o','json'])['spec']['template']['spec']
 referenced_maps={e['configMapRef']['name'] for c in backend_template['containers'] for e in c.get('envFrom',[]) if 'configMapRef' in e}
 public_maps=[cm for cm in obj(['-n','cloudjudge','get','configmaps','-o','json'])['items'] if cm['metadata']['name'] in referenced_maps]
 conditions['backend_public_config']={key:cm.get('data',{}).get(key) for cm in public_maps for key in ['SUBMISSION_RATE_LIMIT_PER_MIN','ALLOW_REGISTRATION'] if key in cm.get('data',{})}
 conditions['backend_hpa']=obj(['-n','cloudjudge','get','hpa','backend','-o','json'])['spec']
 conditions['backend_resources']={c['name']:c['resources'] for c in obj(['-n','cloudjudge','get','deployment','backend','-o','json'])['spec']['template']['spec']['containers']}
 conditions['runtime_class']=obj(['get','runtimeclass','gvisor','-o','json'])['handler']
 assert conditions['runtime_class']=='runsc','Unexpected runtime handler'
 ready_worker=next(p['metadata']['name'] for p in pods if p['metadata']['namespace']=='cloudjudge-judge' and p['metadata'].get('labels',{}).get('app.kubernetes.io/name')=='grading-worker' and not p['metadata'].get('deletionTimestamp') and any(c.get('type')=='Ready' and c.get('status')=='True' for c in p.get('status',{}).get('conditions',[])))
 conditions['runner_kernel']=k(['-n','cloudjudge-judge','exec',ready_worker,'-c','runner','--','uname','-r']).strip()
 assert 'gvisor' in conditions['runner_kernel'],'Real gVisor kernel not observed'
 conditions['client_repo_digests']=json.loads(run(['docker','image','inspect',conditions['client_image']]).stdout)[0].get('RepoDigests',[])
 conditions['observer']=observer.receipt()
 conditions['host_memory_before']=host_memory
 conditions['measurement_protocol']=measurement_protocol()
 core_images=sorted({(c['name'],c.get('imageID')) for p in conditions['images'] for c in p['containers'] if c['name'] in ['backend','worker','runner']})
 signature=json.dumps({'resources':conditions['worker_resources'],'quota':conditions['outer_node_quota'],'images':core_images,'backend_resources':conditions['backend_resources'],'backend_hpa':conditions['backend_hpa'],'public_config':conditions['backend_public_config'],'runtime_handler':conditions['runtime_class'],'kernel':conditions['runner_kernel'],'tls_ca':conditions['tls_ca_sha256'],'observer_images':conditions['observer']['image_ids'],'measurement_protocol':conditions['measurement_protocol'],'host_memory':host_fixed(host_memory)},sort_keys=True)
 if a.matrix:
  if signatures:assert signature==signatures[0],'Resources, images or rate-limit changed across official runs'
  else:signatures.append(signature)
 uid=str(os.getuid())+':'+str(os.getgid()) if hasattr(os,'getuid') else '10001:10001'
 cmd=['docker','run','--name',name,'--network',network,'--user',uid,'--memory','1g','--cpus','1','--pids-limit','128','--read-only','--tmpfs','/tmp:rw,size=64m','-v',str(ROOT/'load-tests')+':/scripts:ro','-v',str(ca_path)+':/ca.crt:ro','-v',str(out)+':/results','-e','SSL_CERT_FILE=/ca.crt','-e','ISOLATED_TEST=1','-e','PROFILE='+profile,'-e','SEED='+str(seed),'-e','RUN_ID='+run_id,'-e','TARGET_IP='+target,'grafana/k6:2.4.0','run','--quiet','/scripts/research-submit.js']
 conditions['host_memory_before_client']=host_snapshot();require_headroom(conditions['host_memory_before_client'])
 assert host_fixed(conditions['host_memory_before_client'])==host_fixed(host_memory),'Host memory configuration changed during baseline'
 initial=sample() # Timestamp precedes client setup and the first accepted submission.
 observer.window_start=initial['time_utc'];conditions['measurement_window_start']=observer.window_start
 (out/'conditions.json').write_text(json.dumps(conditions,indent=2)+'\n',encoding='utf-8')
 observer.started=True
 started=time.monotonic();empty_since=None;deadline=None;log=(out/'k6.log').open('w',encoding='utf-8');child=subprocess.Popen(cmd,stdout=log,stderr=log,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
 try:
  with (out/'host-observations.csv').open('w',newline='',encoding='utf-8') as stream:
   writer=csv.DictWriter(stream,fieldnames=['time_utc','worker_desired','worker_ready','backend_ready','backend_desired','pending','inflight','observation_span_ms']);writer.writeheader();writer.writerow(initial);stream.flush()
   while True:
    tick=time.monotonic()
    try:
     s=sample();writer.writerow(s);stream.flush()
    except (subprocess.TimeoutExpired,RuntimeError,ValueError) as exc:
     with (out/'observation-errors.jsonl').open('a',encoding='utf-8') as errors:errors.write(json.dumps({'utc':now(),'error_class':type(exc).__name__})+'\n')
     (OUT/'progress.json').write_text(json.dumps({'run_id':run_id,'phase':'observation_unavailable','elapsed_seconds':round(time.monotonic()-started),'k6_cli_running':child.poll() is None,'error_class':type(exc).__name__},indent=2),encoding='utf-8')
     if time.monotonic()-started>4800:raise RuntimeError('Experiment deadline exceeded while observation unavailable')
     time.sleep(sampling_delay(tick,time.monotonic()));continue
    client_finished=False
    if child.poll() is not None:
     # A Docker CLI transport failure does not prove its workload container stopped.
     try:client_finished=not json.loads(run(['docker','inspect',name]).stdout)[0]['State']['Running']
     except (subprocess.TimeoutExpired,RuntimeError,ValueError):pass
    if client_finished:
     if deadline is None:
      deadline=time.monotonic()+1800;observer.terminal_confirmed_at=now()
     post_terminal=datetime.fromisoformat(s['time_utc'])>=datetime.fromisoformat(observer.terminal_confirmed_at)+timedelta(seconds=50)
     if post_terminal and observer.stable_minimum(50):
      observer.window_end=s['time_utc'];break
     if time.monotonic()>=deadline:raise RuntimeError('Drain did not reach stable minimum')
    if time.monotonic()-started>4800:raise RuntimeError('Bounded experiment deadline exceeded')
    (OUT/'progress.json').write_text(json.dumps({'run_id':run_id,'mode':mode,'profile':profile,'pilot':a.pilot,'elapsed_seconds':round(time.monotonic()-started),'k6_running':not client_finished,'k6_cli_running':child.poll() is None,'container_terminal_confirmed':client_finished,'sample':s},indent=2),encoding='utf-8')
    time.sleep(sampling_delay(tick,time.monotonic()))
  state=json.loads(run(['docker','inspect',name]).stdout)[0]['State']
 finally:
  if child.poll() is None:run(['docker','stop','--time','10',name],check=False);child.wait(timeout=30)
  log.close();run(['docker','rm','-f','-v',name],check=False)
  observer.export(out)
 raw=db("SELECT s.id,s.language,s.status,s.created_at,s.started_at,s.finished_at,s.worker_id,s.attempt,s.max_time_ms,s.max_memory_kb FROM submissions s JOIN users u ON u.id=s.user_id WHERE u.email LIKE :'run' ORDER BY s.created_at,s.id;",run_id)
 (out/'submissions.csv').write_text(raw,encoding='utf-8');rows=list(csv.DictReader(raw.splitlines()))
 summary=json.loads((out/'summary.json').read_text(encoding='utf-8'))
 passed=child.returncode==0 and state['ExitCode']==0 and not state['OOMKilled'] and len(rows)==300 and all(r['finished_at'] for r in rows) and values(summary,'cj_submissions_accepted').get('count')==300 and values(summary,'cj_submissions_terminal').get('count')==300 and metric_rate(summary,'cj_verdict_mismatch')==0 and values(summary,'cj_false_tle').get('count')==0 and values(summary,'cj_system_errors').get('count')==0
 receipt={'run_id':run_id,'pilot':a.pilot,'mode':mode,'profile':profile,'seed':seed,'repeat':repeat,'passed':passed,'workload_hashes':hashes(),'k6_exit':child.returncode,'oom':state['OOMKilled'],'db_submissions':len(rows),'db_terminal':sum(bool(r['finished_at']) for r in rows),'end_to_end':values(summary,'cj_end_to_end'),'false_tle':values(summary,'cj_false_tle'),'system_errors':values(summary,'cj_system_errors'),'mismatch':values(summary,'cj_verdict_mismatch'),'elapsed_with_drain_s':time.monotonic()-started,'finished_at':now()}
 (out/'verdict.json').write_text(json.dumps(receipt,indent=2)+'\n',encoding='utf-8')
 analysis=run([sys.executable,'tools/analyze_research.py',out]);(out/'analysis.json').write_text(analysis.stdout,encoding='utf-8')
 run([sys.executable,'tools/enrich_research_run.py',out])
 print(json.dumps(receipt),flush=True)
 assert passed,'Experiment failed; retained raw evidence, matrix halted'
 return receipt
def execute(mode,profile,seed,repeat):
 service_ip=obj(['-n','default','get','service','kubernetes','-o','json'])['spec']['clusterIP']
 with ClusterObserver(ROOT,BASE,ENV,target,service_ip) as observer:
  return execute_run(mode,profile,seed,repeat,observer)

jobs=[(a.mode,a.profile,a.seed,0)] if a.pilot else []
if a.matrix:jobs=schedule(a.seed,a.repeats)
(OUT/('protocol-'+datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')+'.json')).write_text(json.dumps({'pilot':a.pilot,'jobs':jobs,'minimum_repeats_per_combination':5,'halt_on_failure':True},indent=2)+'\n',encoding='utf-8')
for job in jobs:execute(*job)
