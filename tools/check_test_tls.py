"""Verify Ingress TLS with test CA and host name; never disable certificate verification."""
import base64
import http.client
import json
from pathlib import Path
import socket
import ssl
import subprocess
import time
root=Path(__file__).resolve().parents[1]
base=['kubectl','--kubeconfig',str(root/'audit/kubeconfig-remediation'),'--context','cloudjudge-remediation']
secret=json.loads(subprocess.check_output(base+['-n','cert-manager','get','secret','cloudjudge-ca','-o','json']))
ca=base64.b64decode(secret['data']['ca.crt']).decode()
context=ssl.create_default_context(cadata=ca)
log=(root/'audit/logs/tls-portforward.log').open('w')
forward=subprocess.Popen(base+['-n','ingress-nginx','port-forward','--address','127.0.0.1','service/ingress-nginx-controller','33443:443','33080:80'],stdout=log,stderr=log,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
try:
 for _ in range(100):
  try:
   connection=socket.create_connection(('127.0.0.1',33443),timeout=2);connection.close();break
  except OSError:time.sleep(.1)
 else:raise RuntimeError('Test port-forward unavailable')
 for path in ['/api/v1/health','/']:
  with socket.create_connection(('127.0.0.1',33443),timeout=10) as raw:
   with context.wrap_socket(raw,server_hostname='cloudjudge.local') as tls:
    tls.sendall(('GET '+path+' HTTP/1.1\r\nHost: cloudjudge.local\r\nConnection: close\r\n\r\n').encode())
    response=http.client.HTTPResponse(tls);response.begin();response.read()
    assert response.status==200,(path,response.status)
    print(json.dumps({'path':path,'https_status':response.status,'ca_verified':True,'hostname_verified':'cloudjudge.local'}))
 conn=http.client.HTTPConnection('127.0.0.1',33080,timeout=10)
 conn.request('GET','/',headers={'Host':'cloudjudge.local'})
 response=conn.getresponse();response.read()
 assert response.status==308 and response.getheader('Location','').startswith('https://cloudjudge.local')
 print(json.dumps({'http_redirect':response.status,'https_destination':True}));conn.close()
finally:
 forward.terminate()
 try:forward.wait(timeout=10)
 except subprocess.TimeoutExpired:forward.kill();forward.wait()
 log.close()
