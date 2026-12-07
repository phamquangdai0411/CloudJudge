"""Graceful Pod replacement on the dedicated local lab; not an RPO=0 crash proof."""
import json
from pathlib import Path
import subprocess
import time
import uuid

ROOT = Path(__file__).resolve().parents[1]
BASE = ['kubectl', '--kubeconfig', str(ROOT / 'audit/kubeconfig-remediation'), '--context', 'cloudjudge-remediation']


def run(args):
    p = subprocess.run(BASE + args, capture_output=True, text=True, encoding='utf-8', timeout=150)
    if p.returncode:
        raise RuntimeError('Persistence check failed during ' + args[0])
    return p.stdout.strip()


nodes = json.loads(run(['get', 'nodes', '-o', 'json']))['items']
assert len(nodes) == 1 and nodes[0]['metadata']['name'] == 'cloudjudge-remediation'


def redis(command):
    # Authentication stays inside the Pod environment, never in host argv/stdout.
    return run(['-n', 'cloudjudge', 'exec', 'redis-0', '-c', 'redis', '--', 'sh', '-c',
                'REDISCLI_AUTH="$REDIS_BACKEND_PASSWORD" redis-cli --user backend --raw ' + command])


def count(where=''):
    return int(run(['-n', 'cloudjudge', 'exec', 'postgres-0', '--', 'sh', '-c',
                    'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT count(*) FROM submissions ' + where + '"']))


assert redis('LLEN cloudjudge:grading:pending') == '0', 'Wait for idle queue'
assert redis('LLEN cloudjudge:grading:inflight') == '0', 'Wait for idle workers'
assert count("WHERE status IN ('queued','running')") == 0, 'Wait for terminal submissions'
key = 'cloudjudge:audit:persistence:' + uuid.uuid4().hex
assert redis('SET ' + key + ' 1 EX 600') == 'OK'
time.sleep(2)  # allow everysec AOF cycle; do not assert this covers abrupt power loss
before = count()
results = []
try:
    for name in ['redis-0', 'postgres-0']:
        old = json.loads(run(['-n', 'cloudjudge', 'get', 'pod', name, '-o', 'json']))['metadata']['uid']
        started = time.monotonic()
        run(['-n', 'cloudjudge', 'delete', 'pod', name, '--wait=true', '--timeout=90s'])
        for _ in range(120):
            p = subprocess.run(BASE + ['-n', 'cloudjudge', 'get', 'pod', name, '-o', 'json'], capture_output=True, text=True)
            pod = json.loads(p.stdout) if p.returncode == 0 else {}
            if pod.get('metadata', {}).get('uid') not in [None, old] and any(
                c['type'] == 'Ready' and c['status'] == 'True' for c in pod.get('status', {}).get('conditions', [])
            ):
                break
            time.sleep(1)
        else:
            raise RuntimeError('Replacement Pod not ready: ' + name)
        assert redis('GET ' + key) == '1', 'Redis marker not persisted'
        assert count() == before, 'Submission count changed across idle restart'
        results.append({'pod': name, 'new_uid': True, 'redis_marker_preserved': True,
                        'submission_count_preserved': True, 'ready_after_seconds': round(time.monotonic() - started, 2)})
finally:
    redis('DEL ' + key)
print(json.dumps({'graceful_persistence': results, 'scope': 'idle graceful Pod replacement, same PVC, no power-loss/RPO guarantee'}))
