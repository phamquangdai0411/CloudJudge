"""Unit test consumer với Redis giả trong bộ nhớ (không cần Redis/sandbox)."""

import json
import threading

import pytest

from cloudjudge_worker.config import QueueKeys
from cloudjudge_worker.consumer import MAX_ATTEMPTS, Consumer, Heartbeat, retry_delay_s
from cloudjudge_worker.contracts import validate_result

KEYS = QueueKeys()
WORKER = "grading-worker-test-1"


class FakeRedis:
    """Chỉ cài các lệnh nằm trong ACL của user worker (TTL không tự hết: xoá khỏi `strings`)."""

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
        assert count >= 0
        lst = self._l(name)
        value = value.encode() if isinstance(value, str) else value
        removed = 0
        while value in lst and (count == 0 or removed < count):
            lst.remove(value)
            removed += 1
        return removed

    def lmove(self, first_list, second_list, src, dest):
        assert (src, dest) == ("LEFT", "RIGHT")
        source = self._l(first_list)
        if not source:
            return None
        item = source.pop(0)
        self._l(second_list).append(item)
        return item

    def llen(self, name):
        return len(self._l(name))

    def lrange(self, name, start, end):
        assert (start, end) == (0, -1)
        return list(self._l(name))

    def scan_iter(self, match=None, count=None):
        assert match is not None and match.endswith("*")
        return [k.encode() for k, v in self.lists.items() if v and k.startswith(match[:-1])]

    def exists(self, *names):
        return sum(1 for n in names if n in self.strings)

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


def test_inflight_marked_while_grading_and_cleared_after(fake, contracts_dir, job_example):
    fake.lpush(KEYS.pending, json.dumps(job_example).encode())
    seen = []

    def grade(job):
        seen.append(list(fake.lists[KEYS.inflight]))
        return outcome_ok(job)

    make_consumer(fake, contracts_dir, grade).poll_once(0)
    assert seen == [[WORKER.encode()]]  # KEDA thấy LLEN inflight = 1 khi đang chấm
    assert fake.lists[KEYS.inflight] == []


@pytest.mark.parametrize("raw", [b"not json"])
def test_inflight_cleared_after_dead_letter(fake, contracts_dir, raw):
    fake.lpush(KEYS.pending, raw)
    make_consumer(fake, contracts_dir).poll_once(0)
    assert fake.lists[KEYS.inflight] == []


def test_redis_error_before_ack_requeues_own_job(fake, contracts_dir, job_example):
    """Mất kết nối Redis lúc ACK: lần poll sau trả job kẹt về pending rồi chấm lại."""
    raw = json.dumps(job_example).encode()
    fake.lpush(KEYS.pending, raw)
    c = make_consumer(fake, contracts_dir)
    real_lrem = fake.lrem
    calls = {"n": 0}

    def flaky_lrem(name, count, value):
        if name == KEYS.processing(WORKER) and calls["n"] == 0:
            calls["n"] += 1
            raise ConnectionError("mất kết nối")
        return real_lrem(name, count, value)

    fake.lrem = flaky_lrem
    with pytest.raises(ConnectionError):
        c.poll_once(0)
    assert fake.lists[KEYS.processing(WORKER)] == [raw]  # kẹt
    assert fake.lists[KEYS.inflight] == [WORKER.encode()]  # KEDA vẫn giữ Worker

    assert c.poll_once(0) is True  # requeue_own -> BLMOVE lại -> chấm -> ACK
    assert fake.lists[KEYS.processing(WORKER)] == []
    assert fake.lists[KEYS.pending] == []
    assert fake.lists[KEYS.inflight] == []
    # Gửi completed 2 lần cho cùng job: Backend ghi idempotent theo submission_id + attempt
    assert [e["event"] for e in results(fake)].count("completed") == 2


def test_requeue_own_puts_old_jobs_at_head_of_pending(fake, contracts_dir):
    fake.lists[KEYS.processing(WORKER)] = [b"new", b"old"]  # LPUSH: phần tử cũ ở bên phải
    fake.lists[KEYS.pending] = [b"x"]
    fake.lists[KEYS.inflight] = [WORKER.encode(), b"other"]
    assert make_consumer(fake, contracts_dir).requeue_own() == 2
    assert fake.lists[KEYS.pending] == [b"x", b"new", b"old"]  # BLMOVE lấy từ phải: old trước
    assert fake.lists[KEYS.inflight] == [b"other"]


# ---------- backoff khi thử lại ----------
def test_retry_delay_doubles_is_capped_and_jittered():
    mid = 0.5  # rand=0.5 -> không lệch
    assert [retry_delay_s(n, 5, 60, mid) for n in (1, 2, 3, 4, 5)] == [5, 10, 20, 40, 60]
    assert retry_delay_s(1, 10, 60, 0.0) == pytest.approx(8.0)  # -20%
    assert retry_delay_s(1, 10, 60, 1.0) == pytest.approx(12.0)  # +20%
    assert retry_delay_s(6, 40, 60, 1.0) == 60  # jitter không vượt trần
    assert retry_delay_s(1, 0, 60, mid) == 0.0  # 0 = tắt


def test_failed_job_waits_backoff_before_returning_to_pending(fake, contracts_dir, job_example):
    raw = json.dumps(job_example).encode()
    fake.lpush(KEYS.pending, raw)
    waits: list[tuple[float, list[bytes], list[bytes]]] = []

    def sleep(seconds):  # ghi lại trạng thái hàng đợi đúng lúc đang chờ
        waits.append(
            (seconds, list(fake.lists[KEYS.pending]), list(fake.lists[KEYS.processing(WORKER)]))
        )

    def boom(job):
        raise RuntimeError("runner down")

    c = Consumer(
        fake, KEYS, WORKER, contracts_dir, boom,
        clock=lambda: "2026-12-05T10:00:00.000Z",
        retry_backoff_s=5, retry_backoff_max_s=60, sleep=sleep, rand=lambda: 0.5,
    )  # fmt: skip
    c.poll_once(0)
    # Đang chờ: job còn trong processing của Worker, chưa về pending nên Worker khác chưa lấy được
    assert waits == [(5.0, [], [raw])]
    assert fake.lists[KEYS.pending] == [raw]
    assert fake.lists[KEYS.processing(WORKER)] == []

    c.poll_once(0)
    assert [w[0] for w in waits] == [5.0, 10.0]  # lượt 2 chờ gấp đôi


def test_last_attempt_does_not_wait_and_job_goes_dead(fake, contracts_dir, job_example):
    raw = json.dumps(job_example).encode()
    fake.lpush(KEYS.pending, raw)
    slept: list[float] = []

    def boom(job):
        raise RuntimeError("runner down")

    c = Consumer(
        fake, KEYS, WORKER, contracts_dir, boom,
        clock=lambda: "2026-12-05T10:00:00.000Z",
        retry_backoff_s=5, sleep=slept.append, rand=lambda: 0.5,
    )  # fmt: skip
    for _ in range(MAX_ATTEMPTS + 1):
        c.poll_once(0)
    assert slept == [5.0, 10.0]  # chỉ chờ sau lượt 1 và 2; lượt 3 (cuối) và lần vào dead thì không
    assert fake.lists[KEYS.dead] == [raw]
    assert fake.lists[KEYS.pending] == []
    assert results(fake)[-1]["verdict"] == "system_error"


def test_backoff_disabled_by_default_never_sleeps(fake, contracts_dir, job_example, monkeypatch):
    fake.lpush(KEYS.pending, json.dumps(job_example).encode())

    def no_sleep(_):
        raise AssertionError("không được ngủ khi backoff = 0")

    monkeypatch.setattr("cloudjudge_worker.consumer.time.sleep", no_sleep)

    def boom(job):
        raise RuntimeError("bug")

    make_consumer(fake, contracts_dir, boom).poll_once(0)  # retry_backoff_s mặc định = 0


def test_backoff_wait_is_cut_short_by_stop_signal(fake, contracts_dir, job_example):
    """SIGTERM trong lúc chờ backoff: Worker không bị treo, job được trả về pending ngay."""
    raw = json.dumps(job_example).encode()
    fake.lpush(KEYS.pending, raw)
    stop = threading.Event()

    def boom(job):
        stop.set()  # tín hiệu dừng đến trong lúc chấm
        raise RuntimeError("runner down")

    c = Consumer(
        fake, KEYS, WORKER, contracts_dir, boom,
        clock=lambda: "2026-12-05T10:00:00.000Z",
        retry_backoff_s=3600, retry_backoff_max_s=3600,
    )  # fmt: skip
    t0 = __import__("time").monotonic()
    c.run(stop)  # sleep = stop.wait -> trả về ngay vì stop đã set
    assert __import__("time").monotonic() - t0 < 5
    assert fake.lists[KEYS.pending] == [raw]
    assert fake.lists[KEYS.processing(WORKER)] == []
