"""Export numeric/contract-only evidence from existing lab logs; never copy raw logs or payloads."""
import argparse
import csv
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess

ROOT = Path(__file__).resolve().parents[1]
LOGS = ROOT / 'audit/logs'
parser = argparse.ArgumentParser()
parser.add_argument('--out', type=Path, default=ROOT / 'audit/evidence/remediation-20261208')
args = parser.parse_args()
OUT = args.out.resolve()
if not OUT.is_relative_to((ROOT / 'audit/evidence').resolve()):
    raise SystemExit('Evidence output must stay within audit/evidence')
OUT.mkdir(parents=True, exist_ok=True)
hashes = {}


def content(path):
    raw = path.read_bytes()
    hashes[str(path.relative_to(ROOT)).replace('\\', '/')] = hashlib.sha256(raw).hexdigest()
    return raw.decode('utf-16' if raw.startswith(b'\xff\xfe') else 'utf-8-sig')


def records(name):
    return [json.loads(line) for line in content(LOGS / name).splitlines() if line.startswith('{')]


def save(name, value):
    # Defence against accidentally changing this exporter to copy a job/Secret later.
    def check(item):
        if isinstance(item, dict):
            for key, value in item.items():
                assert key not in ['source_code', 'sourceCode', 'input', 'expected_output', 'password', 'token', 'stringData'], key
                check(value)
        elif isinstance(item, list):
            for value in item:
                check(value)
    check(value)
    (OUT / name).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


save('e2e.json', [v for v in records('remediation-final-cluster-e2e.log') if 'cluster_e2e' in v])
save('worker-crash.json', [v for v in records('remediation-real-worker-crash.log') if 'cluster_e2e' in v])
save('network.json', records('remediation-final-worker-network.log'))
save('runner-isolation.json', records('remediation-final-runner-isolation.log'))
save('persistence.json', records('remediation-persistence.log'))
save('tls.json', records('remediation-final-tls.log'))
save('grafana.json', records('remediation-final-grafana.log'))
save('prometheus.json', records('remediation-final-monitoring.log'))
save('post-bootstrap.json', {
    'bootstrap_idempotent_completed': 'Isolated prerequisites ready.' in content(LOGS / 'remediation-bootstrap-idempotent.log'),
    'deploy_idempotent_completed': 'App test deployment complete' in content(LOGS / 'remediation-deploy-idempotent.log'),
    'fresh_second_profile_tested': False,
    'e2e': [v for v in records('remediation-post-bootstrap-e2e.log') if 'cluster_e2e' in v],
    'monitoring': records('remediation-post-bootstrap-monitoring.log'),
    'grafana': records('remediation-post-bootstrap-grafana.log'),
    'tls': records('remediation-post-bootstrap-tls.log')})
runtime = content(LOGS / 'remediation-final-runtime-check.log')
gvisor = content(LOGS / 'remediation-final-gvisor-suite.log')
backend = re.sub(r'\x1b\[[0-9;]*m', '', content(LOGS / 'remediation-replay-safeid-check.log'))
assert 'Real enabled entrypoint + Redis ACL + Isolate sum + graceful stop: PASS' in runtime
assert '4.19.0-gvisor' in gvisor
save('test-counts.json', {'runtime_pytest': re.findall(r'(\d+) passed, (\d+) skipped in ([\d.]+)s', runtime),
    'gvisor_pytest': re.findall(r'(\d+) passed(?:, (\d+) deselected)? in ([\d.]+)s', gvisor),
    'backend_frontend_vitest': re.findall(r'Tests\s+(\d+) passed', backend),
    'runtime_entrypoint_sum_stop': True, 'scope': 'counts parsed from actual local logs, skips are not passes'})

for mode in ['fixed', 'hpa', 'keda']:
    folders = sorted(LOGS.glob('scaling-' + mode + '-*/summary.json'))
    if not folders:
        raise RuntimeError('No completed per-run pilot evidence for ' + mode)
    folder = folders[-1].parent
    summary = json.loads(content(folder / 'summary.json'))
    conditions = json.loads(content(folder / 'conditions.json'))
    bursts = [v for v in records(str((folder / 'client.log').relative_to(LOGS))) if 'pilot_burst' in v]
    assert len(bursts) == 1 and len(bursts[0]['pilot_burst']) == 20 and bursts[0]['mismatch'] == 0
    target = OUT / ('pilot-' + mode)
    target.mkdir(exist_ok=True)
    # CSV contains numeric counts, timestamps and HPA metric values only.
    rows = list(csv.DictReader((folder / 'samples.csv').open(encoding='utf-8')))
    assert rows and set(rows[0]) == {'time_utc', 'worker_desired', 'worker_ready', 'pending', 'hpa_cpu_or_queue'}
    content(folder / 'samples.csv')  # record provenance hash before copying
    shutil.copyfile(folder / 'samples.csv', target / 'samples.csv')
    reduced = {k: conditions[k] for k in ['mode', 'pilot', 'git_commit', 'dirty', 'node', 'metric_server_args', 'outer_docker_limits']}
    reduced['containers'] = [{k: c[k] for k in ['name', 'image', 'resources', 'securityContext']} for c in conditions['deployment']['template']['spec']['containers']]
    reduced['pod_annotations'] = conditions['deployment']['template']['metadata'].get('annotations', {})
    save('pilot-' + mode + '/conditions.json', reduced)
    save('pilot-' + mode + '/summary.json', summary)
    save('pilot-' + mode + '/submissions.json', bursts[0])

failed_hpa = content(LOGS / 'remediation-hpa-live-pilot.log')
failed_guard = content(LOGS / 'remediation-runner-isolation-live.log')
save('earlier-failures.json', {'hpa_60s_metric_no_increase': 'No live increase to 2 workers observed' in failed_hpa,
    'finite_fork_before_guard': [v for v in records('remediation-runner-isolation-live.log') if v.get('probe') == 'finite_process_limit'],
    'limitations': 'earlier pilot client used worker selector; no causal performance comparison; older root CSV names were reused, not exported as intact runs'})
kube = ['kubectl', '--kubeconfig', str(ROOT / 'audit/kubeconfig-remediation'), '--context', 'cloudjudge-remediation']


def live(args):
    return json.loads(subprocess.check_output(kube + args, encoding='utf-8', timeout=30))


nodes = live(['get', 'nodes', '-o', 'json'])['items']
assert len(nodes) == 1 and nodes[0]['metadata']['name'] == 'cloudjudge-remediation'
pods = live(['get', 'pods', '-A', '-o', 'json'])['items']
save('cluster-state.json', {'server_version': live(['version', '-o', 'json'])['serverVersion'],
    'node_info': nodes[0]['status']['nodeInfo'], 'node_capacity': nodes[0]['status']['capacity'],
    'outer_docker_limits': subprocess.check_output(['docker', 'inspect', '--format', '{{.HostConfig.NanoCpus}} {{.HostConfig.Memory}}', 'cloudjudge-remediation'], text=True).strip(),
    'gvisor': subprocess.check_output(['docker', 'exec', 'cloudjudge-remediation', '/usr/bin/runsc', '--version'], text=True).strip(),
    'pods': [{'namespace': p['metadata']['namespace'], 'name': p['metadata']['name'], 'phase': p['status']['phase'],
              'containers': [{'name': c['name'], 'ready': c.get('ready'), 'image': c['image'], 'imageID': c.get('imageID'), 'restartCount': c.get('restartCount')} for c in p['status'].get('containerStatuses', [])]}
             for p in pods if p['metadata']['namespace'] in ['cloudjudge', 'cloudjudge-judge', 'monitoring', 'keda', 'cert-manager', 'ingress-nginx']]})
base = ['git', '-c', 'safe.directory=' + ROOT.as_posix()]
tracked = subprocess.check_output(base + ['ls-files'], cwd=ROOT, text=True).splitlines()
sources = {name: hashlib.sha256((ROOT / name).read_bytes()).hexdigest() for name in tracked
           if name.startswith(('grading-worker/src/', 'grading-worker/native/', 'backend/src/', 'infrastructure/kubernetes/overlays/', 'infrastructure/kubernetes/base/worker/'))}
save('provenance.json', {'exported_at_utc': datetime.now(timezone.utc).isoformat(),
    'head_at_export': subprocess.check_output(base + ['rev-parse', 'HEAD'], cwd=ROOT, text=True).strip(),
    'working_tree_source_hashes': sources, 'local_raw_log_sha256': hashes,
    'original_report_sha256': hashlib.sha256((ROOT / 'audit/REPORT_VI.md').read_bytes()).hexdigest(),
    'limitations': 'pilots ran with recorded dirty tree; source hashes at export are current, not claimed identical to every earlier image; raw logs remain local'})
print('Exported sanitized evidence to ' + str(OUT.relative_to(ROOT)))
