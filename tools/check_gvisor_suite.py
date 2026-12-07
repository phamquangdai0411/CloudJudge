"""Bounded disposable gVisor verdict/finite isolation suite. Never runs fork/memory bombs."""
import json
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[1]
BASE = ['kubectl', '--kubeconfig', str(ROOT / 'audit/kubeconfig-remediation'), '--context', 'cloudjudge-remediation']


def run(args, body=None, check=True):
    result = subprocess.run(BASE + args, input=body, capture_output=True, text=True, encoding='utf-8', timeout=330)
    if check and result.returncode:
        raise RuntimeError('gVisor check failed during ' + args[0] + ': ' + result.stderr[:200])
    return result.stdout


nodes = json.loads(run(['get', 'nodes', '-o', 'json']))['items']
assert len(nodes) == 1 and nodes[0]['metadata']['name'] == 'cloudjudge-remediation'
ns = 'cloudjudge-sandbox-test'
run(['apply', '-f', '-'], json.dumps({'apiVersion': 'v1', 'kind': 'Namespace', 'metadata': {'name': ns}}))
run(['apply', '-f', '-'], json.dumps({'apiVersion': 'networking.k8s.io/v1', 'kind': 'NetworkPolicy', 'metadata': {'name': 'default-deny-all', 'namespace': ns}, 'spec': {'podSelector': {}, 'policyTypes': ['Ingress', 'Egress']}}))
name = 'bounded-gvisor-suite'
command = "uname -a && python -c 'from cloudjudge_worker.main import sandbox_self_test; from cloudjudge_worker.sandbox import IsolateSandbox; sandbox_self_test(IsolateSandbox())' && pytest -o addopts= -q -p no:cacheprovider tests/test_sandbox_integration.py && pytest -o addopts= -q -p no:cacheprovider tests/test_security.py -k 'attack_blocked or private_tmp or finite_process'"
volumes = [('tmp', '/tmp', '128Mi'), ('isolate', '/var/local/lib/isolate', '256Mi'), ('locks', '/run/isolate', '16Mi')]
pod = {'apiVersion': 'v1', 'kind': 'Pod', 'metadata': {'name': name, 'namespace': ns}, 'spec': {
    'runtimeClassName': 'gvisor', 'automountServiceAccountToken': False, 'enableServiceLinks': False,
    'restartPolicy': 'Never', 'activeDeadlineSeconds': 300, 'terminationGracePeriodSeconds': 10,
    'containers': [{'name': 'test', 'image': 'cloudjudge-worker-test:remediation', 'imagePullPolicy': 'Never',
                    'command': ['sh', '-c', command], 'resources': {'requests': {'cpu': '100m', 'memory': '128Mi'}, 'limits': {'cpu': '1', 'memory': '1Gi'}},
                    'securityContext': {'privileged': True, 'runAsUser': 0, 'readOnlyRootFilesystem': True},
                    'volumeMounts': [{'name': n, 'mountPath': p} for n, p, _ in volumes]}],
    'volumes': [{'name': n, 'emptyDir': {'medium': 'Memory', 'sizeLimit': size}} for n, _, size in volumes]}}
try:
    run(['apply', '-f', '-'], json.dumps(pod))
    run(['-n', ns, 'wait', '--for=jsonpath={.status.phase}=Succeeded', 'pod/' + name, '--timeout=310s'], check=False)
    print(run(['-n', ns, 'logs', name], check=False))
    assert run(['-n', ns, 'get', 'pod', name, '-o', 'jsonpath={.status.phase}']) == 'Succeeded'
finally:
    run(['-n', ns, 'delete', 'pod', name, '--ignore-not-found=true'], check=False)
