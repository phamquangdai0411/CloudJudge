"""Pinned, isolated local test cluster. Does not modify the user's kubeconfig or global tools.
Requires Python >=3.12, PyYAML, Docker Linux and network. No cloud resources are created.
"""
import hashlib
import json
import os
from pathlib import Path
import platform
import secrets
import subprocess
import tarfile
import urllib.request
import zipfile

ROOT=Path(__file__).resolve().parents[1]
LAB=ROOT/'audit'
BIN=LAB/'bin'
BIN.mkdir(parents=True,exist_ok=True)
PROFILE='cloudjudge-remediation'
ENV=dict(os.environ,MINIKUBE_HOME=str(LAB/'minikube-home'),KUBECONFIG=str(LAB/'kubeconfig-remediation'))
WINDOWS=platform.system()=='Windows'
if platform.machine().lower() not in ['amd64','x86_64']:
    raise SystemExit('This pinned bootstrap currently supports x86_64 only')

def run(args,stdin=None,timeout=600,check=True):
    p=subprocess.run([str(a) for a in args],cwd=ROOT,env=ENV,input=stdin,capture_output=True,text=True,encoding='utf-8',errors='replace',timeout=timeout)
    if check and p.returncode:
        # Bootstrap never passes credentials; application Secret creation is in a separate helper.
        print((p.stdout+p.stderr)[-3000:])
        raise RuntimeError('Bootstrap command failed: '+str(args[0]))
    return p

def download(url,name,checksum_url,algorithm):
    path=BIN/name
    if not path.exists():urllib.request.urlretrieve(url,path)
    expected=urllib.request.urlopen(checksum_url,timeout=30).read().decode().strip().split()[0].lower()
    actual=hashlib.new(algorithm,path.read_bytes()).hexdigest()
    if actual!=expected:raise RuntimeError('Checksum mismatch: '+name)
    return path

def extract(path,target,kind):
    target.mkdir(exist_ok=True)
    if kind=='zip':
        with zipfile.ZipFile(path) as archive:
            for name in archive.namelist():
                if not (target/name).resolve().is_relative_to(target.resolve()):raise RuntimeError('Invalid archive path')
            archive.extractall(target)
    else:
        with tarfile.open(path) as archive:
            for member in archive.getmembers():
                if not (target/member.name).resolve().is_relative_to(target.resolve()):raise RuntimeError('Invalid archive path')
            archive.extractall(target,filter='data')

os_name='windows' if WINDOWS else 'linux'
exe='.exe' if WINDOWS else ''
minikube_name='minikube-'+os_name+'-amd64'+exe
url='https://storage.googleapis.com/minikube/releases/v1.39.0/'+minikube_name
minikube=download(url,minikube_name,url+'.sha256','sha256');minikube.chmod(0o755)
archive_name='helm-v4.3.1-'+os_name+'-amd64'+('.zip' if WINDOWS else '.tar.gz')
helm_archive=download('https://get.helm.sh/'+archive_name,archive_name,'https://get.helm.sh/'+archive_name+'.sha256sum','sha256')
extract(helm_archive,BIN/'helm-pinned','zip' if WINDOWS else 'tar')
helm=BIN/'helm-pinned'/(os_name+'-amd64')/('helm'+exe);helm.chmod(0o755)
if run(['docker','info','--format','{{.OSType}}']).stdout.strip()!='linux':raise SystemExit('Docker Linux required')
exists=run(['docker','inspect',PROFILE],check=False)
if exists.returncode==0 and not (LAB/'minikube-home/.minikube/profiles'/PROFILE/'config.json').exists():
    raise SystemExit('Refusing existing container without matching isolated profile metadata')
if exists.returncode == 0:
    # Resume our own profile without asking minikube to recreate/change an existing node.
    run([minikube, 'start', '-p', PROFILE], timeout=900)
else:
    run([minikube,'start','-p',PROFILE,'--driver=docker','--container-runtime=containerd','--cpus=2','--memory=6144','--cni=calico','--kubernetes-version=v1.37.0'],timeout=900)
limits = run(['docker', 'inspect', '--format', '{{.HostConfig.NanoCpus}} {{.HostConfig.Memory}}', PROFILE]).stdout.strip()
if limits != '2000000000 6442450944':
    raise SystemExit('Existing test node has different Docker CPU/RAM quota; inspect it explicitly before changing resources')
base=['kubectl','--kubeconfig',ENV['KUBECONFIG'],'--context',PROFILE]
for addon in ['ingress','metrics-server']:run([minikube,'-p',PROFILE,'addons','enable',addon])
# Match CPU metric resolution to the controlled experiment's collection cadence.
d=json.loads(run(base+['-n','kube-system','get','deployment','metrics-server','-o','json']).stdout)
c=d['spec']['template']['spec']['containers'][0]
args=[v for v in c['args'] if not v.startswith('--metric-resolution=')]+['--metric-resolution=15s']
run(base+['-n','kube-system','patch','deployment','metrics-server','--type=strategic','-p',json.dumps({'spec':{'template':{'spec':{'containers':[{'name':c['name'],'args':args}]}}}})])
url='https://storage.googleapis.com/gvisor/releases/release/20261130.0/x86_64/gvisor.tar.bz2'
gvisor=download(url,'gvisor-pinned.tar.bz2',url+'.sha512','sha512')
extract(gvisor,BIN/'gvisor-pinned','tar')
run(['docker','exec',PROFILE,'mkdir','-p','/root/cj-gvisor'])
run(['docker','cp',str(BIN/'gvisor-pinned')+'/.',PROFILE+':/root/cj-gvisor/'])
script="""set -eu
if ! /usr/bin/runsc --version 2>/dev/null | grep -q release-20261130.0; then
  cp /root/cj-gvisor/runsc /usr/bin/runsc
  cp /root/cj-gvisor/containerd-shim-runsc-v1 /usr/bin/containerd-shim-runsc-v1
  mkdir -p /usr/bin/gvisor-bin
  cp -a /root/cj-gvisor/gvisor-bin/. /usr/bin/gvisor-bin/
  chmod 755 /usr/bin/runsc /usr/bin/containerd-shim-runsc-v1
fi
if ! grep -q 'io.containerd.grpc.v1.cri' /etc/containerd/config.toml; then exit 3; fi
if ! grep -q 'containerd.runtimes.runsc' /etc/containerd/config.toml; then
cat >> /etc/containerd/config.toml <<'TOML'

[plugins."io.containerd.grpc.v1.cri".containerd.runtimes.runsc]
  runtime_type = "io.containerd.runsc.v1"
  pod_annotations = [ "dev.gvisor.*" ]
TOML
systemctl restart containerd
fi
/usr/bin/containerd --version
/usr/bin/runsc --version
"""
# File transport avoids PowerShell adding CRLF to sh stdin.
script_path=BIN/'setup-gvisor-pinned.sh';script_path.write_bytes(script.encode())
run(['docker','cp',script_path,PROFILE+':/root/setup-gvisor-pinned.sh'])
print(run(['docker','exec',PROFILE,'sh','/root/setup-gvisor-pinned.sh']).stdout.strip())
run(base+['wait','--for=condition=Ready','node/'+PROFILE,'--timeout=120s'])
run(base+['apply','-f','infrastructure/kubernetes/cluster/runtimeclass-gvisor.yaml'])
run(base+['label','node',PROFILE,'cloudjudge.io/judge=true','--overwrite'])
for name,url in [('kedacore','https://kedacore.github.io/charts'),('jetstack','https://charts.jetstack.io'),('prometheus-community','https://prometheus-community.github.io/helm-charts')]:
    run([helm,'repo','add',name,url,'--force-update'])
for name,chart,ns,version,values in [
    ('keda','kedacore/keda','keda','2.21.1','infrastructure/kubernetes/keda-values.yaml'),
    ('cert-manager','jetstack/cert-manager','cert-manager','v1.21.3','infrastructure/kubernetes/cert-manager-values.yaml'),
    ('kps','prometheus-community/kube-prometheus-stack','monitoring','94.5.0','monitoring/kube-prometheus-stack-values.yaml')]:
    if name == 'kps':
        namespace = run(base + ['create', 'namespace', 'monitoring', '--dry-run=client', '-o', 'json']).stdout
        run(base + ['apply', '-f', '-'], namespace)
        if run(base + ['-n', 'monitoring', 'get', 'secret', 'grafana-admin'], check=False).returncode:
            run(base + ['apply', '-f', '-'], json.dumps({'apiVersion': 'v1', 'kind': 'Secret', 'metadata': {'name': 'grafana-admin', 'namespace': 'monitoring'},
                'stringData': {'admin-user': 'admin', 'admin-password': secrets.token_hex(24)}}))
    run([helm,'upgrade','--install',name,chart,'--namespace',ns,'--create-namespace','--kube-context',PROFILE,'--version',version,'-f',values,'--wait','--timeout','6m'])
    print(name+' ready',flush=True)
run(base+['apply','-f','infrastructure/kubernetes/cluster/tls-issuers.yaml'])
run(base+['-n','cert-manager','wait','--for=condition=Ready','certificate/cloudjudge-ca','--timeout=120s'])
run(base+['apply','-k','monitoring'])
print('Isolated prerequisites ready. Build/load images, then tools/deploy_test_cluster.py. Grafana remains off by default.')
