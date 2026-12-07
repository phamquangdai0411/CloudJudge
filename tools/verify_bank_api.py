"""Synthetic bank E2E + sequential/concurrent verdict parity on the dedicated local lab only."""
import concurrent.futures as cf
from datetime import datetime,timezone
import hashlib,json,os,secrets,subprocess,time,urllib.request,urllib.error,uuid
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1];BASE=['kubectl','--kubeconfig',str(ROOT/'audit/kubeconfig-remediation'),'--context','cloudjudge-remediation']
def k(args):return subprocess.check_output(BASE+args,encoding='utf-8',timeout=30)
assert [n['metadata']['name'] for n in json.loads(k(['get','nodes','-o','json']))['items']]==['cloudjudge-remediation']
manifest=json.loads((ROOT/'qa/bank-manifest.json').read_text(encoding='utf-8'))
log=(ROOT/'audit/logs/bank-api-forward.log').open('w')
forward=subprocess.Popen(BASE+['-n','cloudjudge','port-forward','--address','127.0.0.1','service/backend','33804:4000'],stdout=log,stderr=log,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
def call(method,path,body=None,token=None):
 req=urllib.request.Request('http://127.0.0.1:33804'+path,data=None if body is None else json.dumps(body).encode(),method=method,headers={'Content-Type':'application/json',**({'Authorization':'Bearer '+token} if token else {})})
 try:
  with urllib.request.urlopen(req,timeout=15) as response:return response.status,json.load(response)
 except urllib.error.HTTPError as exc:return exc.code,json.load(exc)
def mode(name):
 env=dict(os.environ,KUBECONFIG=str(ROOT/'audit/kubeconfig-remediation'))
 subprocess.run([__import__('sys').executable,'tools/set_scaling_mode.py',name,'--test-context','cloudjudge-remediation','--local-remediation-images'],cwd=ROOT,env=env,stdout=subprocess.DEVNULL,check=True,timeout=180)
 subprocess.run(BASE+['-n','cloudjudge-judge','rollout','status','deployment/grading-worker','--timeout=180s'],stdout=subprocess.DEVNULL,check=True,timeout=190)
try:
 for _ in range(100):
  try:
   if call('GET','/health/ready')[0]==200:break
  except OSError:pass
  time.sleep(.2)
 else:raise RuntimeError('Local API not ready')
 users=[]
 for _ in range(20):
  email=uuid.uuid4().hex+'@bank-test.invalid';password=secrets.token_urlsafe(24)
  assert call('POST','/api/v1/auth/register',{'email':email,'password':password,'fullName':'QA bank'})[0]==201
  status,result=call('POST','/api/v1/auth/login',{'email':email,'password':password});assert status==200;users.append(result['accessToken'])
 assert call('GET','/api/v1/problems')[0]==401
 public=[]
 for page in range(1,4):
  status,result=call('GET','/api/v1/problems?page='+str(page),token=users[0]);assert status==200;public+=result['data']
 assert len(public)==31 and len({p['id'] for p in public})==31
 items=[]
 for entry in manifest:
  status,p=call('GET','/api/v1/problems/'+entry['slug'],token=users[0]);assert status==200
  assert 'testCases' not in p and 'sourceCode' not in p and len(p['samples'])==1
  for variant in ['reference','wrong']:
   items.append({'slug':entry['slug'],'problem_id':p['id'],'language':'python','source':(ROOT/'qa'/variant/(entry['slug']+'.py')).read_text(encoding='utf-8'),'expected':'accepted' if variant=='reference' else 'wrong_answer','variant':variant})
 # Representative additional native language paths on the new numeric bank (64-bit boundary).
 for lang,source in [('c','#include <stdio.h>\nint main(){long long a,b;scanf("%lld%lld",&a,&b);printf("%lld",a*b);}'),('cpp','#include <iostream>\nint main(){long long a,b;std::cin>>a>>b;std::cout<<a*b;}')]:
  pid=next(p['id'] for p in public if p['slug']=='product');items.append({'slug':'product','problem_id':pid,'language':lang,'source':source,'expected':'accepted','variant':'reference'})
 def one(pair):
  index,item=pair;owner=users[index%len(users)]
  status,created=call('POST','/api/v1/submissions',{'problemId':item['problem_id'],'language':item['language'],'sourceCode':item['source']},owner);assert status==202,'Submit did not return 202'
  assert call('GET','/api/v1/submissions/'+created['id'],token=users[(index+1)%len(users)])[0]==404
  for _ in range(1800):
   status,value=call('GET','/api/v1/submissions/'+created['id'],token=owner);assert status==200
   if value['status'] not in ['queued','running']:break
   time.sleep(.2)
  else:raise RuntimeError('Terminal verdict timeout')
  assert all('input' not in t and 'expectedOutput' not in t for t in value['testResults'])
  start=datetime.fromisoformat(value['createdAt'].replace('Z','+00:00'));end=datetime.fromisoformat(value['finishedAt'].replace('Z','+00:00'))
  return {'id':value['id'],'slug':item['slug'],'variant':item['variant'],'language':item['language'],'expected':item['expected'],'actual':value['status'],'attempt':value['attempt'],'test_count':value['totalCount'],'score':value['score'],'end_to_end_ms':(end-start).total_seconds()*1000}
 results={};observations={}
 for phase,workers,scaler in [('sequential',1,'fixed'),('concurrent',8,'keda')]:
  mode(scaler);records=[];samples=[]
  with cf.ThreadPoolExecutor(max_workers=workers) as pool:
   pending={pool.submit(one,pair) for pair in enumerate(items)}
   while pending:
    done,pending=cf.wait(pending,timeout=4,return_when=cf.FIRST_COMPLETED)
    records.extend(f.result() for f in done)
    state=json.loads(k(['-n','cloudjudge-judge','get','deployment','grading-worker','-o','json']))
    samples.append({'utc':datetime.now(timezone.utc).isoformat(),'desired':state['spec']['replicas'],'ready':state['status'].get('readyReplicas',0)})
  results[phase]=records;observations[phase]=samples
  print(json.dumps({'phase':phase,'completed':len(records),'mismatches':sum(r['actual']!=r['expected'] for r in records),'max_ready':max(s['ready'] for s in samples)}),flush=True)
  out=ROOT/'qa/results/bank-api.json';out.write_text(json.dumps({'time_utc':datetime.now(timezone.utc).isoformat(),'head':subprocess.check_output(['git','-c','safe.directory='+ROOT.as_posix(),'rev-parse','HEAD'],text=True).strip(),'manifest_sha256':hashlib.sha256((ROOT/'qa/bank-manifest.json').read_bytes()).hexdigest(),'results':results,'replica_samples':observations,'scope':'functional verdict parity, sequential fixed1 vs8 concurrent submissions/KEDAmax2; not controlled performance benchmark'},ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
  assert len(records)==62 and all(r['actual']==r['expected'] for r in records),'Verdict mismatch; do not proceed to performance experiments'
 assert max(s['ready'] for s in observations['concurrent'])>=2,'Did not observe concurrent workers'
finally:
 forward.terminate()
 try:forward.wait(timeout=10)
 except subprocess.TimeoutExpired:forward.kill();forward.wait()
 log.close()
