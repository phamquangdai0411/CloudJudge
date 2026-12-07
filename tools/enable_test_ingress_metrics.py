import json
import subprocess
base=['kubectl','--kubeconfig','audit/kubeconfig-remediation','--context','cloudjudge-remediation','-n','ingress-nginx']
p=subprocess.run(base+['get','deployment','ingress-nginx-controller','-o','json'],capture_output=True,text=True,check=True)
d=json.loads(p.stdout);c=d['spec']['template']['spec']['containers'][0]
args=[s for s in c['args'] if not s.startswith('--enable-metrics=')]+['--enable-metrics=true']
ports=c['ports']
if not any(v.get('containerPort')==10254 for v in ports):ports.append({'name':'metrics','containerPort':10254})
patch={'spec':{'template':{'spec':{'containers':[{'name':c['name'],'args':args,'ports':ports}]}}}}
subprocess.run(base+['patch','deployment','ingress-nginx-controller','--type=strategic','-p',json.dumps(patch)],check=True)
subprocess.run(base+['rollout','status','deployment/ingress-nginx-controller','--timeout=120s'],check=True)
