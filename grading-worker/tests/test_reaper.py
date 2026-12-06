"""Unit test reaper với Redis giả (docs/worker-contract.md mục 1.3)."""

import pytest

from cloudjudge_worker.config import QueueKeys
from cloudjudge_worker.metrics import WorkerMetrics
from cloudjudge_worker.reaper import Reaper

from .test_consumer import FakeRedis

KEYS = QueueKeys()
ME = "worker-me"


@pytest.fixture
def fake():
    f = FakeRedis()
    f.set(KEYS.heartbeat(ME), "1", ex=30)
    return f


def test_dead_worker_jobs_go_back_to_head_of_pending(fake):
    fake.lists[KEYS.processing("dead")] = [b"job2", b"job1"]
    fake.lists[KEYS.pending] = [b"newer"]
    fake.lists[KEYS.inflight] = [b"dead"]
    metrics = WorkerMetrics()
    assert Reaper(fake, KEYS, ME, metrics).reap_once() == 2
    assert fake.lists[KEYS.pending] == [b"newer", b"job2", b"job1"]  # job1 (cũ) bên phải: lấy trước
    assert fake.lists[KEYS.processing("dead")] == []
    assert fake.lists[KEYS.inflight] == []
    assert metrics.reaped_jobs._value.get() == 2


def test_alive_worker_and_own_list_are_not_touched(fake):
    fake.set(KEYS.heartbeat("alive"), "1", ex=30)
    fake.lists[KEYS.processing("alive")] = [b"a"]
    fake.lists[KEYS.processing(ME)] = [b"mine"]
    fake.strings.pop(KEYS.heartbeat(ME))  # kể cả khi heartbeat của mình vừa hết hạn
    fake.lists[KEYS.inflight] = [b"alive", ME.encode()]
    assert Reaper(fake, KEYS, ME).reap_once() == 0
    assert fake.lists[KEYS.processing("alive")] == [b"a"]
    assert fake.lists[KEYS.processing(ME)] == [b"mine"]
    assert fake.lists[KEYS.inflight] == [b"alive", ME.encode()]


def test_results_processing_of_backend_is_not_reaped(fake):
    """results:processing:<backend> thuộc Backend; prefix khác processing:* nên không bị quét."""
    key = "cloudjudge:grading:results:processing:backend-1"
    fake.lists[key] = [b"event"]
    assert Reaper(fake, KEYS, ME).reap_once() == 0
    assert fake.lists[key] == [b"event"]


def test_orphan_inflight_mark_is_removed(fake):
    # Worker chết sau khi ACK (processing rỗng) nhưng trước khi xoá dấu inflight
    fake.lists[KEYS.inflight] = [b"gone", b"gone"]
    fake.set(KEYS.heartbeat("busy"), "1", ex=30)
    fake.lists[KEYS.inflight].append(b"busy")
    assert Reaper(fake, KEYS, ME).reap_once() == 0
    assert fake.lists[KEYS.inflight] == [b"busy"]  # Worker còn sống giữ nguyên dấu


def test_two_reapers_do_not_duplicate_jobs(fake):
    fake.set(KEYS.heartbeat("other"), "1", ex=30)
    fake.lists[KEYS.processing("dead")] = [b"j"]
    assert Reaper(fake, KEYS, ME).reap_once() + Reaper(fake, KEYS, "other").reap_once() == 1
    assert fake.lists[KEYS.pending] == [b"j"]
