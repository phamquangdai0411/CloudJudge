"""Replay and export compact numeric experiment evidence after controllers stop.

Only numeric synthetic receipts are archived. No log, certificate or credential is copied.
Incomplete exports require an explicit flag and never claim a completed matrix.
"""
import argparse
import csv
import gzip
import hashlib
import io
import itertools
import json
import statistics
import sys
import math
from datetime import datetime
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tools'))
from research_cluster_observer import validate_export
from research_host_resources import fixed_condition as host_fixed
from research_receipts import metric_values, metric_rate
from research_privacy import sanitized_summary


def numeric_receipt(folder, condition):
    samples = list(csv.DictReader((folder / 'samples.csv').read_text(encoding='utf-8').splitlines()))
    window = validate_export(folder, condition, samples)
    assert window['valid'], 'Raw/window replay failed: ' + folder.name
    submissions = list(csv.DictReader((folder / 'submissions-with-corpus.csv').read_text(encoding='utf-8').splitlines()))
    assert len(submissions) == 300 and len({r['id'] for r in submissions}) == 300
    data = sorted((datetime.fromisoformat(r['finished_at']) - datetime.fromisoformat(r['created_at'])).total_seconds() * 1000 for r in submissions)
    def quantile(p):
        index = (len(data) - 1) * p
        low, high = math.floor(index), math.ceil(index)
        return round(data[low] + (data[high] - data[low]) * (index - low), 3)
    independent = read(folder / 'independent-analysis.json')
    lookup = {item['source_md5']: item for item in independent['source_corpus']}
    for row in submissions:
        item = lookup[row['source_md5']]
        assert row['status'] == item['expected'] and row['language'] == item['language']
        assert datetime.fromisoformat(row['created_at']) <= datetime.fromisoformat(row['started_at']) <= datetime.fromisoformat(row['finished_at'])
    summary = read(folder / 'summary.json')
    assert metric_values(summary, 'cj_submissions_accepted')['count'] == 300
    assert metric_values(summary, 'cj_submissions_terminal')['count'] == 300
    assert metric_rate(summary, 'cj_verdict_mismatch') == 0
    assert metric_values(summary, 'cj_false_tle')['count'] == 0
    assert metric_values(summary, 'cj_system_errors')['count'] == 0
    assert 0 <= metric_values(summary, 'cj_schedule_lag_ms')['max'] <= 1000
    instants = [datetime.fromisoformat(row['time_utc']) for row in samples]
    assert len(instants) >= 3 and all(0 < (b-a).total_seconds() <= 15 for a,b in zip(instants,instants[1:]))
    assert instants[0] <= min(datetime.fromisoformat(r['created_at']) for r in submissions)
    assert instants[-1] >= max(datetime.fromisoformat(r['finished_at']) for r in submissions)
    assert independent['end_to_end']['p50_ms'] == quantile(.5)
    assert independent['end_to_end']['p95_ms'] == quantile(.95)
    assert independent['submissions'] == independent['terminal'] == 300
    assert not any(independent[key] for key in ['mismatch_ids', 'false_tle_ids', 'system_error_ids', 'unknown_corpus_ids', 'invalid_timeline_ids'])
    assert independent['sampler_quality']['valid']
    return window


def invariant(condition):
    # Compare the original protocol's fixed conditions; expected per-mode scaler policies remain raw.
    names = ['worker_resources', 'outer_node_quota', 'backend_resources', 'backend_hpa',
             'backend_public_config', 'runtime_class', 'runner_kernel', 'tls_ca_sha256', 'measurement_protocol']
    value = {name: condition[name] for name in names}
    value['images'] = sorted({(p['namespace'], c['name'], c.get('imageID'))
                              for p in condition['images'] for c in p['containers']})
    value['client_image'] = condition['client_image']
    value['client_limits'] = condition['client_limits']
    value['metric_server_args'] = condition['metric_server_args']
    value['observer_images'] = condition['observer']['image_ids']
    value['host_memory'] = host_fixed(condition['host_memory_before']) if 'host_memory_before' in condition else 'not captured in historical protocol'
    return value


def scale_observations(folder):
    rows = list(csv.DictReader((folder / 'samples.csv').read_text(encoding='utf-8').splitlines()))
    desired = next((r for r in rows if int(r['worker_desired']) >= 2), None)
    ready = next((r for r in rows if int(r['worker_ready']) >= 2), None)
    delay = None
    if desired is not None and ready is not None:
        delay = (datetime.fromisoformat(ready['time_utc']) - datetime.fromisoformat(desired['time_utc'])).total_seconds()
        assert delay >= 0
    return {'desired_to_2_ready_s': delay,
            'max_worker_ready': max(int(r['worker_ready']) for r in rows),
            'max_worker_desired': max(int(r['worker_desired']) for r in rows)}


def read(path):
    return json.loads(path.read_text(encoding='utf-8'))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('protocol', type=Path)
    parser.add_argument('--head', required=True)
    parser.add_argument('--output', type=Path)
    parser.add_argument('--allow-incomplete-report', action='store_true',
                        help='Publish a clearly incomplete evidence report, never a completed matrix')
    args = parser.parse_args()
    protocol = read(args.protocol)
    assert not protocol['pilot']
    expected = Counter(tuple(job) for job in protocol['jobs'])
    assert len(expected) >= 30 and all(n == 1 for n in expected.values())
    groups = Counter((job[0], job[1]) for job in expected)
    assert len(groups) == 6 and min(groups.values()) >= 5
    records, observed, anomalies, incomplete = [], Counter(), [], []
    fixed_condition = None
    other_attempts = []
    folders = []
    interrupted_folders = []
    for folder in sorted(args.protocol.parent.iterdir()):
        if not folder.is_dir() or not (folder / 'conditions.json').exists():
            continue
        condition = read(folder / 'conditions.json')
        if condition['pilot'] or condition['head'] != args.head:
            prior = read(folder / 'independent-analysis.json') if (folder / 'independent-analysis.json').exists() else None
            recovery = read(folder / 'recovery-analysis.json') if (folder / 'recovery-analysis.json').exists() else None
            other_attempts.append({'run_id': folder.name, 'pilot': condition['pilot'], 'head': condition['head'],
                                   'independent_passed': prior.get('independent_passed') if prior else None,
                                   'sampler_quality': prior.get('sampler_quality') if prior else None,
                                   'recovery': recovery, 'counted_in_matrix': False})
            continue
        job = (condition['mode'], condition['profile'], condition['seed'], condition['repeat'])
        if job not in expected:
            anomalies.append({'run_id': folder.name, 'reason': 'unplanned job', 'job': job})
        observed[job] += 1
        if not (folder / 'independent-analysis.json').exists():
            incomplete.append(folder.name)
            interrupted_folders.append(folder)
            continue
        independent = read(folder / 'independent-analysis.json')
        receipt = read(folder / 'verdict.json')
        analysis = read(folder / 'analysis.json')
        if not independent['independent_passed'] or not receipt['passed']:
            anomalies.append({'run_id': folder.name, 'reason': 'failed gate'})
        try:
            numeric_receipt(folder, condition)
            signature = invariant(condition)
            if fixed_condition is None:
                fixed_condition = signature
            assert signature == fixed_condition, 'Fixed conditions drifted'
        except (AssertionError, OSError, ValueError, KeyError, TypeError) as exc:
            anomalies.append({'run_id': folder.name, 'reason': 'replay or fixed-condition verification failed', 'error_class': type(exc).__name__})
        record = {
            'run_id': folder.name, 'mode': condition['mode'], 'profile': condition['profile'],
            'seed': condition['seed'], 'repeat': condition['repeat'],
            'accepted': independent['submissions'], 'terminal': independent['terminal'],
            'e2e_p50_ms': independent['end_to_end']['p50_ms'],
            'e2e_p95_ms': independent['end_to_end']['p95_ms'],
            'wait_p95_ms': independent['queue_wait']['p95_ms'],
            'max_pending': analysis['max_pending'],
            'scale_to_2_ready_s': analysis['scale_to_2_ready_seconds'],
            'ready_pod_minutes': analysis['ready_pod_minutes_trapezoid'],
            'mismatch': len(independent['mismatch_ids']),
            'false_tle': len(independent['false_tle_ids']),
            'system_errors': len(independent['system_error_ids']),
            'max_schedule_lag_ms': independent['schedule_lag_max_ms'],
            'max_sampler_gap_s': independent['sampler_quality']['max_gap_seconds'],
            'http_requests': independent['http_requests'],
            'http_error_rate': independent['http_error_rate'],
            'actual_first_to_last_accept_s': independent['actual_first_to_last_accept_seconds'],
            **scale_observations(folder),
        }
        records.append(record)
        folders.append(folder)
    complete = observed == expected and not incomplete and not anomalies and len(records) == len(expected)
    diagnostic = {'complete': complete, 'expected': sum(expected.values()), 'finished': len(records),
                  'incomplete': incomplete, 'missing': list((expected - observed).elements()),
                  'anomalies': anomalies, 'extra': list((observed - expected).elements())}
    print(json.dumps(diagnostic, indent=2))
    if not args.output:
        return
    assert complete or args.allow_incomplete_report, 'Use --allow-incomplete-report to disclose an unfinished matrix'
    assert not anomalies and records, 'Investigate failed receipts or drift before packaging verified runs'
    assert not args.output.exists(), 'Choose a new archive; never replace evidence'
    args.output.mkdir(parents=True)
    by_group = defaultdict(list)
    for row in records:
        by_group[(row['mode'], row['profile'])].append(row)
    summary = []
    for (mode, profile), rows in sorted(by_group.items()):
        values = {}
        for key in ['e2e_p50_ms', 'e2e_p95_ms', 'wait_p95_ms', 'max_pending', 'ready_pod_minutes', 'scale_to_2_ready_s', 'desired_to_2_ready_s', 'http_requests', 'http_error_rate']:
            data = [row[key] for row in rows if row[key] is not None]
            values[key] = {'n': len(data), 'median': statistics.median(data) if data else None,
                           'min': min(data) if data else None, 'max': max(data) if data else None}
        summary.append({'mode': mode, 'profile': profile, 'repeats': len(rows), 'metrics': values})
    result = {'head': args.head, 'validation': diagnostic, 'groups': summary,
              'status': 'complete' if complete else 'INCOMPLETE: not five repetitions per combination; no comparative research conclusion',
              'interrupted_attempts': [read(f / 'recovery-analysis.json') if (f / 'recovery-analysis.json').exists() else {'run_id': f.name, 'qualifies_for_matrix': False} for f in interrupted_folders],
              'fixed_conditions': fixed_condition, 'other_attempts_not_counted': other_attempts,
              'paired_design': 'Within each profile/repeat/seed, compare HPA and KEDA to fixed. Differences are descriptive paired observations, not significance tests.',
              'definitions': 'Per-run exact DB quantiles, then median/range across repetitions. No pooling of submission latencies across trials. Null scaling time means Ready>=2 never observed, not zero.',
              'scaling_definitions': 'scale_to_2_ready_s is measured from the first retained experiment sample. desired_to_2_ready_s is first Ready>=2 minus first desired>=2, an observed availability delay, not CPU/queue-trigger decision latency. Zero can mean the same coarse sample; precision is limited by sample gaps and observation spans.',
              'accepted_definition': 'accepted is the number of submissions received/persisted, not the number with the AC verdict. HTTP requests additionally include registration/login/polling.',
              'scope': 'Shared Windows/Docker local lab; outer node quota 2 CPU/6 GiB; six sample-sum solutions. No claim of production or 30-problem workload performance.'}
    (args.output / 'matrix-summary.json').write_bytes((json.dumps(result, indent=2) + '\n').encode('utf-8'))
    (args.output / 'protocol.json').write_bytes((json.dumps(protocol, indent=2) + '\n').encode('utf-8'))
    with (args.output / 'runs.csv').open('w', encoding='utf-8', newline='') as stream:
        writer = csv.DictWriter(stream, fieldnames=list(records[0]), lineterminator='\n')
        writer.writeheader()
        writer.writerows(records)
    paired = []
    for profile in ['steady', 'late']:
        keys = sorted({(r['repeat'], r['seed']) for r in records if r['profile'] == profile})
        for repeat, seed in keys:
            block = {r['mode']: r for r in records if r['profile'] == profile and r['repeat'] == repeat and r['seed'] == seed}
            if set(block) != {'fixed', 'hpa', 'keda'}:
                assert not complete
                continue
            for mode in ['hpa', 'keda']:
                row, baseline = block[mode], block['fixed']
                paired.append({'profile': profile, 'repeat': repeat, 'seed': seed,
                               'mode': mode, 'baseline_run_id': baseline['run_id'], 'run_id': row['run_id'],
                               'e2e_p95_delta_ms': row['e2e_p95_ms'] - baseline['e2e_p95_ms'],
                               'max_pending_delta': row['max_pending'] - baseline['max_pending'],
                               'ready_pod_minutes_delta': row['ready_pod_minutes'] - baseline['ready_pod_minutes']})
    with (args.output / 'paired-differences.csv').open('w', encoding='utf-8', newline='') as stream:
        writer = csv.DictWriter(stream, fieldnames=list(paired[0]) if paired else ['profile','repeat','seed','mode','baseline_run_id','run_id','e2e_p95_delta_ms','max_pending_delta','ready_pod_minutes_delta'], lineterminator='\n')
        writer.writeheader()
        writer.writerows(paired)
    for folder in folders:
        target = args.output / folder.name
        target.mkdir()
        for name in ['conditions.json', 'summary.json', 'verdict.json', 'analysis.json', 'independent-analysis.json', 'observer-window.json']:
            data = ((json.dumps(sanitized_summary(read(folder / name)),indent=2)+'\n').encode() if name=='summary.json'
                    else (folder / name).read_text(encoding='utf-8').replace('\r\n', '\n').encode('utf-8'))
            (target / name).write_bytes(data)
        for name in ['samples.csv', 'submissions-with-corpus.csv', 'observer-raw.jsonl']:
            data = (folder / name).read_text(encoding='utf-8').replace('\r\n', '\n').encode('utf-8')
            with (target / (name + '.gz')).open('wb') as raw:
                with gzip.GzipFile(filename='', mode='wb', fileobj=raw, mtime=0) as zipped:
                    zipped.write(data)
        # Preserve observation failures if present, even when sampler quality still passes.
        for name in ['observation-errors.jsonl', 'observer-errors.jsonl', 'hpa-diagnostics.jsonl']:
            if (folder / name).exists():
                (target / name).write_bytes((folder/name).read_text(encoding='utf-8').replace('\r\n','\n').encode())
    for folder in interrupted_folders:
        target = args.output / folder.name
        target.mkdir()
        for name in ['conditions.json','summary.json','recovery-analysis.json','observer-window.json','host-failure.json','observer-errors.jsonl','observation-errors.jsonl']:
            if (folder / name).exists():
                data=((json.dumps(sanitized_summary(read(folder/name)),indent=2)+'\n').encode() if name=='summary.json'
                      else (folder/name).read_text(encoding='utf-8').replace('\r\n','\n').encode())
                (target / name).write_bytes(data)
        for name in ['samples.csv','recovered-submissions.csv','observer-raw.jsonl']:
            if (folder / name).exists():
                with (target / (name + '.gz')).open('wb') as raw:
                    with gzip.GzipFile(filename='', mode='wb', fileobj=raw, mtime=0) as zipped:
                        zipped.write((folder / name).read_text(encoding='utf-8').replace('\r\n','\n').encode())
    checksums = {p.relative_to(args.output).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
                 for p in sorted(args.output.rglob('*')) if p.is_file()}
    (args.output / 'sha256.json').write_bytes((json.dumps(checksums, indent=2) + '\n').encode('utf-8'))


if __name__ == '__main__':
    main()
