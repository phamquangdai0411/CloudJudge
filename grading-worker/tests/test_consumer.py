"""Unit test consumer với Redis giả trong bộ nhớ (không cần Redis/sandbox)."""

import json
import threading

import pytest

from cloudjudge_worker.config import QueueKeys
from cloudjudge_worker.consumer import MAX_ATTEMPTS, Consumer, Heartbeat
from cloudjudge_worker.contracts import validate_result

KEYS = QueueKeys()
WORKER = "grading-worker-test-1"


class FakeRedis:
    """Chỉ cài các lệnh nằm trong ACL của user worker."""

    def __init__(self):
        self.lists: dict[str, list[bytes]] = {}
        self.hashes: dict[str, dict[str, int]] = {}
        self.strings: dict[str, tuple[str, int | None]] = {}

    def _l(self, name):
        return self.lists.setdefault(name, [])

    def blmove(self, first_list, second_list, timeout, src, dest):
        assert (src, dest) == ("RIGHT", "LEFT")
        source = self._l(first_list)
        if not source:
            return None
        item = source.pop()
        self._l(second_list).insert(0, item)
        return item

    def lpush(self, name, *values):
        for v in values:
            self._l(name).insert(0, v.encode() if isinstance(v, str) else v)
        return len(self._l(name))

    def lrem(self, name, count, value):
        lst = self._l(name)
        if value in lst:
            lst.remove(value)
            return 1
        return 0

    def hincrby(self, name, key, amount=1):
        h = self.hashes.setdefault(name, {})
        h[key] = h.get(key, 0) + amount
        return h[key]

    def hdel(self, name, *keys):
        h = self.hashes.setdefault(name, {})
        return sum(1 for k in keys if h.pop(k, None) is not None)

    def set(self, name, value, ex=None):
        self.strings[name] = (value, ex)
        return True


def outcome_ok(job):
    return {
        "verdict": "accepted",
        "score": 100,
        "passed_count": 1,
        "total_count": 1,
        "max_time_ms": 5,
        "max_memory_kb": 1000,
        "compile_output": None,
        "system_message": None,
        "test_results": [
            {
                "test_case_id": job["test_cases"][0]["id"],
                "order": 1,
                "verdict": "accepted",
                "time_ms": 5,
                "memory_kb": 1000,
                "exit_code": 0,
                "signal": None,
                "message": None,
            }
        ],
    }


@pytest.fixture
def fake():
    return FakeRedis()


def make_consumer(fake, contracts_dir, grade_fn=outcome_ok):
    return Consumer(
        fake, KEYS, WORKER, contracts_dir, grade_fn, clock=lambda: "2026-12-05T10:00:00.000Z"
    )


def results(fake):
    # LPUSH đưa phần tử mới lên đầu -> đảo lại để có thứ tự thời gian
    return [json.loads(x) for x in reversed(fake.lists.get(KEYS.results, []))]


def test_happy_path(fake, contracts_dir, job_example):
    raw = json.dumps(job_example).encode()
    fake.lpush(KEYS.pending, raw)
    c = make_consumer(fake, contracts_dir)

    assert c.poll_once(0) is True
    events = results(fake)
    assert [e["event"] for e in events] == ["started", "completed"]
    for e in events:
        validate_result(contracts_dir, e)
        assert e["worker_id"] == WORKER
    assert events[1]["verdict"] == "accepted"
    assert fake.lists[KEYS.processing(WORKER)] == []  # đã ACK
    assert job_example["job_id"] not in fake.hashes[KEYS.attempts]
    assert fake.lists[KEYS.pending] == []


def test_empty_queue_returns_false(fake, contracts_dir):
    assert make_consumer(fake, contracts_dir).poll_once(0) is False


@pytest.mark.parametrize("raw", [b"not json", b'{"schema_version": "1.0"}', b"[]"])
def test_invalid_message_goes_to_dead(fake, contracts_dir, raw):
    fake.lpush(KEYS.pending, raw)
    make_consumer(fake, contracts_dir).poll_once(0)
    assert fake.lists[KEYS.dead] == [raw]
    assert fake.lists[KEYS.processing(WORKER)] == []
    assert results(fake) == []


def test_attempts_exceeded_goes_to_dead_with_system_error(fake, contracts_dir, job_example):
    raw = json.dumps(job_example).encode()
    fake.hashes[KEYS.attempts] = {job_example["job_id"]: MAX_ATTEMPTS}
    fake.lpush(KEYS.pending, raw)
    called = []
    make_consumer(fake, contracts_dir, lambda j: called.append(j)).poll_once(0)

    assert called == []  # không chấm lại
    (event,) = results(fake)
    assert (event["event"], event["verdict"]) == ("completed", "system_error")
    validate_result(contracts_dir, event)
    assert fake.lists[KEYS.dead] == [raw]
    assert fake.lists[KEYS.processing(WORKER)] == []


def test_unexpected_error_returns_job_to_pending(fake, contracts_dir, job_example):
    raw = json.dumps(job_example).encode()
    fake.lpush(KEYS.pending, raw)

    def boom(job):
        raise RuntimeError("bug")

    c = make_consumer(fake, contracts_dir, boom)
    c.poll_once(0)
    assert fake.lists[KEYS.pending] == [raw]  # NACK
    assert fake.lists[KEYS.processing(WORKER)] == []
    assert fake.hashes[KEYS.attempts][job_example["job_id"]] == 1

    # Lỗi lặp lại: sau MAX_ATTEMPTS lần job vào dead
    for _ in range(MAX_ATTEMPTS):
        c.poll_once(0)
    assert fake.lists[KEYS.dead] == [raw]
    assert fake.lists[KEYS.pending] == []


def test_heartbeat_sets_key_with_ttl(fake):
    stop = threading.Event()
    stop.set()  # chỉ gửi nhịp đầu tiên
    Heartbeat(fake, KEYS.heartbeat(WORKER), stop).start()
    assert fake.strings[KEYS.heartbeat(WORKER)] == ("1", 30)
