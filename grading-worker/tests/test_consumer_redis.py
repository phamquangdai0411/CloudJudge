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
from cloudjudge_worker.reaper import Reaper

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
    for cmd in (
        ("GET", KEYS.pending),
        ("KEYS", "*"),
        ("FLUSHALL",),
        ("SET", KEYS.pending, "x"),
        ("EXISTS", "cloudjudge:other"),  # EXISTS chỉ được trên heartbeat:*
        ("LRANGE", "cloudjudge:grading:results:processing:backend-1", 0, -1),  # list của Backend
    ):
        with pytest.raises(redis.exceptions.NoPermissionError):
            worker.execute_command(*cmd)


def test_crashed_worker_job_is_regraded(clients, contracts_dir, job_example):
    """Tiêu chí 3.4: Worker chết khi đang chấm -> reaper của Worker khác (user Redis `worker`)
    trả job về pending, job được chấm xong."""
    import threading

    worker, backend = clients
    job, raw = push_job(backend, job_example)

    # Worker A nhận job (BLMOVE + dấu inflight) rồi "chết": không ACK, heartbeat hết hạn sau 1 s
    worker.set(KEYS.heartbeat("worker-a"), "1", ex=1)
    assert worker.blmove(KEYS.pending, KEYS.processing("worker-a"), 1, "RIGHT", "LEFT") == raw
    worker.lpush(KEYS.inflight, "worker-a")
    worker.hincrby(KEYS.attempts, job["job_id"], 1)

    stop = threading.Event()
    stop.set()
    Heartbeat(worker, KEYS.heartbeat("worker-b"), stop).start()
    reaper = Reaper(worker, KEYS, "worker-b")
    assert reaper.reap_once() == 0  # A còn heartbeat -> chưa thu hồi
    assert backend.llen(KEYS.inflight) == 1  # KEDA vẫn giữ >= 1 Worker
    time.sleep(1.5)
    assert reaper.reap_once() == 1  # heartbeat hết hạn -> trả job về pending
    assert backend.llen(KEYS.inflight) == 0

    # Worker B chấm xong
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
    assert backend.llen(KEYS.inflight) == 0


def test_restarted_worker_requeues_its_own_job(clients, contracts_dir, job_example):
    """Container khởi động lại trong cùng Pod (cùng WORKER_ID, heartbeat cũ chưa hết hạn)."""
    worker, backend = clients
    _, raw = push_job(backend, job_example)
    worker.set(KEYS.heartbeat("worker-c"), "1", ex=30)
    assert worker.blmove(KEYS.pending, KEYS.processing("worker-c"), 1, "RIGHT", "LEFT") == raw
    worker.lpush(KEYS.inflight, "worker-c")

    c = Consumer(worker, KEYS, "worker-c", contracts_dir, outcome_ok)
    assert c.requeue_own() == 1
    assert backend.lrange(KEYS.pending, 0, -1) == [raw]
    assert backend.llen(KEYS.inflight) == 0
    assert c.poll_once(1) is True
    assert len(completed_events(backend)) == 1


def test_failure_before_inflight_is_recovered_with_real_redis(
    clients, contracts_dir, job_example, monkeypatch
):
    worker, backend = clients
    job, _ = push_job(backend, job_example)
    c = Consumer(worker, KEYS, "w-tracking-fault", contracts_dir, outcome_ok)
    real_lpush = worker.lpush

    def fail_marker(name, *values):
        if name == KEYS.inflight:
            raise ConnectionError("injected tracking failure")
        return real_lpush(name, *values)

    monkeypatch.setattr(worker, "lpush", fail_marker)
    with pytest.raises(ConnectionError):
        c.poll_once(1)
    assert backend.llen(c.processing_key) == 1
    assert backend.llen(KEYS.inflight) == 0
    monkeypatch.setattr(worker, "lpush", real_lpush)
    assert c.poll_once(1)
    assert backend.llen(c.processing_key) == 0
    assert completed_events(backend)[0]["job_id"] == job["job_id"]
