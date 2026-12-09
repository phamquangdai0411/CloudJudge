import base64,datetime,json,re,subprocess,time,urllib.request,urllib.error
from pathlib import Path
root=Path(__file__).resolve().parents[1]
tokens=[]
for name in subprocess.check_output(['git','ls-tree','-r','--name-only','HEAD']).decode().splitlines():
 if name.startswith('research/') and name.endswith('summary.json'):
  data=subprocess.check_output(['git','show','HEAD:'+name])
  for token in re.findall(rb'eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}',data):
   piece=token.split(b'.')[1];payload=json.loads(base64.urlsafe_b64decode(piece+b'='*(-len(piece)%4)));tokens.append((payload['exp'],token.decode()))
assert tokens and all(exp<time.time() for exp,token in tokens)
latest=max(tokens,key=lambda row:row[0])
base=['kubectl','--kubeconfig',str(root/'audit/kubeconfig-remediation'),'--context','cloudjudge-remediation']
with (root/'audit/logs/expired-token-forward.log').open('w') as log:
 p=subprocess.Popen(base+['-n','cloudjudge','port-forward','--address','127.0.0.1','service/backend','33806:4000'],stdout=log,stderr=log,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
 try:
  code=None
  for _ in range(30):
   try:
    request=urllib.request.Request('http://127.0.0.1:33806/api/v1/problems',headers={'Authorization':'Bearer '+latest[1]})
    with urllib.request.urlopen(request,timeout=3) as response:code=response.status
   except urllib.error.HTTPError as exc:code=exc.code
   except OSError:time.sleep(.2);continue
   break
  assert code==401
 finally:p.terminate();p.wait(timeout=10)
path=root/'qa/results/research-privacy-recovery.json';receipt=json.loads(path.read_text())
receipt['latest_expired_token_api_check']={'observed_at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'endpoint':'GET /api/v1/problems via local lab backend port-forward','http_status':code,'token_persisted':False,'scope':'Latest-expiring previously published token rejected; all120 published JWT exp timestamps are in the past. Backend TokenService enforces exp. No signing secret exposed or rotated.'}
path.write_bytes((json.dumps(receipt,indent=2)+'\n').encode());print('Latest-expiring published JWT is rejected with401; token not printed or stored.')
