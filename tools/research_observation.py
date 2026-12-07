"""Bounded independent observations; command readers must enforce their own timeout."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import time

INTERVAL_SECONDS = 5
REQUEST_TIMEOUT_SECONDS = 3
PROTOCOL = 'parallel-bounded-observations-v2'


def observe(read_worker, read_backend, read_queue):
    started = time.monotonic()
    with ThreadPoolExecutor(max_workers=3) as pool:
        worker = pool.submit(read_worker)
        backend = pool.submit(read_backend)
        queue = pool.submit(read_queue)
        d, api, (pending, inflight) = worker.result(), backend.result(), queue.result()
    return dict(
        time_utc=datetime.now(timezone.utc).isoformat(),
        worker_desired=d['spec']['replicas'],
        worker_ready=d.get('status', {}).get('readyReplicas', 0),
        backend_desired=api['spec']['replicas'],
        backend_ready=api.get('status', {}).get('readyReplicas', 0),
        pending=pending, inflight=inflight,
        observation_span_ms=round((time.monotonic() - started) * 1000, 3),
    )


def sampling_delay(started, current):
    return max(0, INTERVAL_SECONDS - (current - started))
