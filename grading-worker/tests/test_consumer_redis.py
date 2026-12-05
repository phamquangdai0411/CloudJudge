"""Test consumer với Redis THẬT, bật ACL như trên cụm (user worker / backend).

Chạy (xem grading-worker/README.md):
    REDIS_TEST_WORKER_URL=redis://worker:<pw>@127.0.0.1:6390/0 \
    REDIS_TEST_BACKEND_URL=redis://backend:<pw>@127.0.0.1:6390/0 \
    .venv/bin/pytest tests/test_consumer_redis.py
"""

import json
import os
import time
import uuid

import pytest

from cloudjudge_worker.config import QueueKeys
from cloudjudge_worker.consumer import Consumer, Heartbeat

from .reaper_stub import reap
from .test_consumer import outcome_ok

WORKER_URL = os.environ.get("REDIS_TEST_WORKER_URL")
BACKEND_URL = os.environ.get("REDIS_TEST_BACKEND_URL")
pytestmark = pytest.mark.skipif(
    not (WORKER_URL and BACKEND_URL), reason="cần REDIS_TEST_WORKER_URL và REDIS_TEST_BACKEND_URL"
)

KEYS = QueueKeys()


@pytest.fixture
def clients():
    import redis

    worker = redis.Redis.from_url(WORKER_URL)
    backend = redis.Redis.from_url(BACKEND_URL)
    yield worker, backend
    for key in backend.scan_iter(match="cloudjudge:grading:*"):
        backend.delete(key)


def push_job(backend, job_example):
    job = dict(job_example, job_id=str(uuid.uuid4()))
    raw = json.dumps(job).encode()
    backend.lpush(KEYS.pending, raw)  # vai trò outbox relay của Backend
    return job, raw


def completed_events(backend):
    return [
        e
        for e in (json.loads(x) for x in backend.lrange(KEYS.results, 0, -1))
        if e["event"] == "completed"
    ]


def test_worker_acl_allows_full_cycle(clients, contracts_dir, job_example):
    worker, backend = clients
    job, _ = push_job(backend, job_example)
    c = Consumer(worker, KEYS, "w-acl", contracts_dir, outcome_ok)
    assert c.poll_once(1) is True
    (event,) = completed_events(backend)
    assert (event["job_id"], event["verdict"]) == (job["job_id"], "accepted")
    assert backend.llen(KEYS.processing("w-acl")) == 0


def test_worker_acl_denies_other_commands(clients):
    import redis

    worker, _ = clients
    for cmd in (("GET", KEYS.pending), ("KEYS", "*"), ("FLUSHALL",), ("SET", KEYS.pending, "x")):
        with pytest.raises(redis.exceptions.NoPermissionError):
            worker.execute_command(*cmd)


def test_crashed_worker_job_is_regraded(clients, contracts_dir, job_example):
    """Tiêu chí 3.4: Worker chết khi đang chấm -> job được giao lại và chấm xong."""
    worker, backend = clients
    job, raw = push_job(backend, job_example)

    # Worker A nhận job (BLMOVE) rồi "chết": không ACK, heartbeat hết hạn sau 1 s
    worker.set(KEYS.heartbeat("worker-a"), "1", ex=1)
    assert worker.blmove(KEYS.pending, KEYS.processing("worker-a"), 1, "RIGHT", "LEFT") == raw
    worker.hincrby(KEYS.attempts, job["job_id"], 1)
    assert reap(backend, KEYS) == 0  # A còn heartbeat -> chưa thu hồi
    time.sleep(1.5)
    assert reap(backend, KEYS) == 1  # heartbeat hết hạn -> trả job về pending

    # Worker B chấm xong
    import threading

    stop = threading.Event()
    stop.set()
    Heartbeat(worker, KEYS.heartbeat("worker-b"), stop).start()
    b = Consumer(worker, KEYS, "worker-b", contracts_dir, outcome_ok)
    assert b.poll_once(1) is True
    (event,) = completed_events(backend)
    assert (event["job_id"], event["worker_id"], event["verdict"]) == (
        job["job_id"],
        "worker-b",
        "accepted",
    )
    assert backend.llen(KEYS.processing("worker-a")) == 0
    assert backend.llen(KEYS.processing("worker-b")) == 0
    assert backend.llen(KEYS.pending) == 0
