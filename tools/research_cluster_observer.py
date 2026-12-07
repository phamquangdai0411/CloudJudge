"""Disposable sampler with exact read-only RBAC; host transport is not the sampling clock."""
import csv
import hashlib
import json
import subprocess
import uuid
from datetime import datetime, timezone
from pathlib import Path

FIELDS = ['time_utc', 'worker_desired', 'worker_ready', 'backend_ready',
          'backend_desired', 'pending', 'inflight', 'observation_span_ms']
RESOURCES = {'requests': {'cpu': '10m', 'memory': '32Mi'},
             'limits': {'cpu': '100m', 'memory': '64Mi'}}


def protocol(root):
    files = ['research_observation.py', 'research_observer_agent.py', 'research_cluster_observer.py']
    return {'name': 'cluster-log-observations-v3', 'interval_seconds': 5,
            'request_timeout_seconds': 2, 'max_sample_gap_seconds': 15,
            'observer_resources': RESOURCES,
            'source_hashes': {name: hashlib.sha256((root / 'tools' / name).read_bytes()).hexdigest()
                              for name in files}}


def validate_export(out, conditions, rows):
    """Replay the predetermined window against the full retained agent stream."""
    try:
        window = json.loads((out / 'observer-window.json').read_text(encoding='utf-8'))
        raw = (out / 'observer-raw.jsonl').read_bytes()
        frames = [json.loads(line) for line in raw.decode('utf-8').splitlines() if line.strip()]
        start, end, terminal = [datetime.fromisoformat(window[k]) for k in ['start', 'end', 'terminal_confirmed_at']]
        selected = [r for r in frames if start <= datetime.fromisoformat(r.get('time_utc', r.get('utc'))) <= end]
        samples = [r for r in selected if r['type'] == 'sample']
        expected = [{key: str(row[key]) for key in FIELDS} for row in samples]
        actual = [{key: row[key] for key in FIELDS} for row in rows]
        suffix = []
        for row in reversed(selected):
            if row.get('type') != 'sample' or not (row['pending'] == row['inflight'] == 0 and row['worker_desired'] == row['worker_ready'] == 1):
                break
            suffix.append(datetime.fromisoformat(row['time_utc']))
        stable_seconds = (suffix[0] - suffix[-1]).total_seconds() if len(suffix) >= 3 else 0
        checks = {
            'raw_sha256_verified': hashlib.sha256(raw).hexdigest() == window['raw_sha256'],
            'csv_matches_raw_window': expected == actual and bool(expected),
            'window_matches_conditions': conditions['measurement_window_start'] == window['start'],
            'boundary_samples_present': bool(samples) and samples[0]['time_utc'] == window['start'] and samples[-1]['time_utc'] == window['end'],
            'post_terminal_50s': (end - terminal).total_seconds() >= 50,
            'stable_minimum_50s': stable_seconds >= 50,
        }
        return {'valid': all(checks.values()), 'checks': checks, 'stable_minimum_seconds': stable_seconds,
                'start': window['start'], 'end': window['end'], 'raw_sha256': window['raw_sha256']}
    except (OSError, ValueError, KeyError, TypeError, IndexError) as exc:
        return {'valid': False, 'error_class': type(exc).__name__}


def manifests(root, name, node_ip, service_ip):
    labels = {'cloudjudge.dev/research-observer': name}
    ns = 'cloudjudge-judge'
    objects = []

    def add(api, kind, namespace, spec=None, **extra):
        item = {'apiVersion': api, 'kind': kind,
                'metadata': {'name': name, 'namespace': namespace, 'labels': labels}, **extra}
        if spec is not None:
            item['spec'] = spec
        objects.append(item)

    add('v1', 'ServiceAccount', ns)
    for namespace, deployment in [('cloudjudge-judge', 'grading-worker'), ('cloudjudge', 'backend')]:
        add('rbac.authorization.k8s.io/v1', 'Role', namespace, rules=[{
            'apiGroups': ['apps'], 'resources': ['deployments'],
            'resourceNames': [deployment], 'verbs': ['get']}])
        add('rbac.authorization.k8s.io/v1', 'RoleBinding', namespace,
            roleRef={'apiGroup': 'rbac.authorization.k8s.io', 'kind': 'Role', 'name': name},
            subjects=[{'kind': 'ServiceAccount', 'name': name, 'namespace': ns}])
    selector = {'matchLabels': labels}
    redis_peer = {'namespaceSelector': {'matchLabels': {'kubernetes.io/metadata.name': 'cloudjudge'}},
                  'podSelector': {'matchLabels': {'app.kubernetes.io/name': 'redis'}}}
    add('networking.k8s.io/v1', 'NetworkPolicy', ns, {
        'podSelector': selector, 'policyTypes': ['Ingress', 'Egress'], 'ingress': [],
        'egress': [
            {'to': [{'namespaceSelector': {'matchLabels': {'kubernetes.io/metadata.name': 'kube-system'}},
                     'podSelector': {'matchLabels': {'k8s-app': 'kube-dns'}}}],
             'ports': [{'protocol': 'UDP', 'port': 53}, {'protocol': 'TCP', 'port': 53}]},
            {'to': [redis_peer], 'ports': [{'protocol': 'TCP', 'port': 6379}]},
            {'to': [{'ipBlock': {'cidr': ip + '/32'}} for ip in sorted({node_ip, service_ip})],
             'ports': [{'protocol': 'TCP', 'port': 443}, {'protocol': 'TCP', 'port': 8443}]},
        ]})
    add('networking.k8s.io/v1', 'NetworkPolicy', 'cloudjudge', {
        'podSelector': {'matchLabels': {'app.kubernetes.io/name': 'redis'}},
        'policyTypes': ['Ingress'], 'ingress': [{'from': [{
            'namespaceSelector': {'matchLabels': {'kubernetes.io/metadata.name': ns}},
            'podSelector': selector}], 'ports': [{'protocol': 'TCP', 'port': 6379}]}]})
    files = ['research_observer_agent.py', 'research_observation.py']
    add('v1', 'ConfigMap', ns, data={f: (root / 'tools' / f).read_text(encoding='utf-8') for f in files})
    add('v1', 'Pod', ns, {
        'serviceAccountName': name, 'automountServiceAccountToken': True,
        'restartPolicy': 'Never', 'activeDeadlineSeconds': 4900,
        'terminationGracePeriodSeconds': 5,
        'nodeSelector': {'kubernetes.io/hostname': 'cloudjudge-remediation'},
        'securityContext': {'runAsNonRoot': True, 'runAsUser': 10001, 'runAsGroup': 10001,
                            'seccompProfile': {'type': 'RuntimeDefault'}},
        'containers': [{'name': 'observer', 'image': 'cloudjudge-worker:remediation',
                        'imagePullPolicy': 'Never',
                        'command': ['python', '-u', '/observer/research_observer_agent.py'],
                        'env': [{'name': key, 'valueFrom': {'secretKeyRef': {
                            'name': 'keda-redis', 'key': secret_key}}}
                            for key, secret_key in [('REDIS_USERNAME', 'username'), ('REDIS_PASSWORD', 'password')]],
                        'securityContext': {'allowPrivilegeEscalation': False, 'readOnlyRootFilesystem': True,
                                            'capabilities': {'drop': ['ALL']}},
                        'resources': RESOURCES,
                        'volumeMounts': [{'name': 'code', 'mountPath': '/observer', 'readOnly': True}]}],
        'volumes': [{'name': 'code', 'configMap': {'name': name}}],
    })
    return {'apiVersion': 'v1', 'kind': 'List', 'items': objects}


class ClusterObserver:
    def __init__(self, root, base, env, node_ip, service_ip):
        self.base, self.env, self.root = base, env, root
        self.name = 'cj-observer-' + uuid.uuid4().hex[:12]
        self.payload = manifests(root, self.name, node_ip, service_ip)
        self.frames = []
        self.started, self.exported = False, False
        self.window_start, self.window_end, self.terminal_confirmed_at = None, None, None

    def run(self, args, body=None, timeout=30, check=True):
        result = subprocess.run(self.base + args, input=body, capture_output=True, text=True,
                                encoding='utf-8', timeout=timeout, env=self.env, cwd=self.root)
        if check and result.returncode:
            raise RuntimeError('Observer command failed: ' + args[0])
        return result.stdout

    def __enter__(self):
        try:
            self.run(['apply', '-f', '-'], json.dumps(self.payload), timeout=60)
            self.run(['-n', 'cloudjudge-judge', 'wait', '--for=condition=Ready', 'pod/' + self.name,
                      '--timeout=60s'], timeout=65)
            return self
        except BaseException:
            self.close()
            raise

    def close(self):
        self.run(['delete', '-f', '-', '--ignore-not-found=true', '--wait=false'],
                 json.dumps(self.payload), check=False)

    def __exit__(self, *_):
        # Keep a bounded observer available for explicit log recovery if export failed.
        if not self.started or self.exported:
            self.close()

    def latest(self):
        raw = self.run(['-n', 'cloudjudge-judge', 'logs', self.name, '--tail=30'], timeout=5)
        self.frames = [json.loads(line) for line in raw.splitlines() if line.strip()]
        row = next((r for r in reversed(self.frames) if r.get('type') == 'sample'), None)
        if row is None:
            raise RuntimeError('Observer has not produced a sample')
        age = (datetime.now(timezone.utc) - datetime.fromisoformat(row['time_utc'])).total_seconds()
        if not -1 <= age <= 15:
            raise RuntimeError('Observer sample is stale')
        return {key: row[key] for key in FIELDS}

    def stable_minimum(self, seconds=50):
        stable = []
        for row in reversed(self.frames):
            if row.get('type') != 'sample' or not (
                row['pending'] == row['inflight'] == 0 and row['worker_desired'] == row['worker_ready'] == 1
            ):
                break
            stable.append(datetime.fromisoformat(row['time_utc']))
        return len(stable) >= 3 and (stable[0] - stable[-1]).total_seconds() >= seconds

    def receipt(self):
        pod = json.loads(self.run(['-n', 'cloudjudge-judge', 'get', 'pod', self.name, '-o', 'json']))
        return {'pod': self.name, 'resources': RESOURCES,
                'image_ids': [c.get('imageID') for c in pod['status'].get('containerStatuses', [])],
                'permissions': 'get named backend/grading-worker Deployments; Redis keda ACL only; no writes',
                'raw_source': 'agent stdout timestamps; host fetch timing is not the sampling clock'}

    def export(self, out):
        raw = self.run(['-n', 'cloudjudge-judge', 'logs', self.name], timeout=60)
        (out / 'observer-raw.jsonl').write_bytes(raw.encode('utf-8'))
        frames = [json.loads(line) for line in raw.splitlines() if line.strip()]
        assert frames and all(r.get('type') in ['sample', 'error'] for r in frames)
        start, end = getattr(self, 'window_start', None), getattr(self, 'window_end', None)
        def included(row):
            stamp = datetime.fromisoformat(row.get('time_utc', row.get('utc')))
            return (start is None or stamp >= datetime.fromisoformat(start)) and (end is None or stamp <= datetime.fromisoformat(end))
        samples = [row for row in frames if row['type'] == 'sample']
        selected = [row for row in samples if included(row)]
        with (out / 'samples.csv').open('w', encoding='utf-8', newline='') as stream:
            writer = csv.DictWriter(stream, fieldnames=FIELDS)
            writer.writeheader()
            writer.writerows({key: row[key] for key in FIELDS} for row in selected)
        errors = [r for r in frames if r['type'] == 'error']
        if errors:
            (out / 'observer-errors.jsonl').write_bytes(('\n'.join(json.dumps(r) for r in errors) + '\n').encode())
        window = {'start': start, 'end': end, 'terminal_confirmed_at': getattr(self, 'terminal_confirmed_at', None),
                  'all_samples': len(samples), 'included_samples': len(selected),
                  'all_errors': len(errors), 'included_errors': sum(included(row) for row in errors),
                  'raw_sha256': hashlib.sha256(raw.encode('utf-8')).hexdigest(),
                  'definition': 'Last agent sample before client launch through first sample satisfying drain and >=50s after confirmed client terminal. Startup/idle cooldown is excluded prospectively; all raw agent records retained locally.'}
        (out / 'observer-window.json').write_bytes((json.dumps(window, indent=2) + '\n').encode())
        self.exported = True
