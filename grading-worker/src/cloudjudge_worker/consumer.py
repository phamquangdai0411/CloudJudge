"""Consumer hàng đợi Redis — hiện thực docs/worker-contract.md mục 1 (phía Worker).

Một vòng xử lý job:
  2. BLMOVE pending -> processing:<worker_id>   (nguyên tử: Worker chết thì job vẫn còn trong Redis)
     rồi LPUSH inflight <worker_id> (KEDA giữ >= 1 Worker khi còn job đang chấm — reaper.py)
  3. HINCRBY attempts <job_id>; > MAX_ATTEMPTS -> completed(system_error) + dead
     ngược lại: LPUSH results started -> chấm -> LPUSH results completed
  4. LREM processing (tương đương ACK) + HDEL attempts + LREM inflight
Message không parse được / sai schema -> dead, không thử lại.
Lỗi bất ngờ khi chấm (bug, runner/sandbox hỏng) -> chờ backoff rồi trả job về cuối pending
(tương đương NACK); attempts đã tăng nên sau MAX_ATTEMPTS lần job vào dead. Backoff cho hạ tầng thời
gian hồi phục thay vì đốt hết các lượt thử trong vài giây; trong lúc chờ job vẫn nằm trong
processing:<worker_id> (Worker chết thì reaper/requeue_own thu hồi như thường).
Heartbeat: SET heartbeat:<worker_id> EX 30 mỗi 10 s (luồng riêng) để reaper (reaper.py, chạy trong
mọi Worker) biết Worker còn sống.
"""

from __future__ import annotations

import json
import logging
import random
import threading
import time
from collections.abc import Callable, Mapping
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Protocol

from .config import QueueKeys
from .contracts import ContractViolation, validate_job, validate_result
from .metrics import WorkerMetrics

logger = logging.getLogger("cloudjudge_worker.consumer")

MAX_ATTEMPTS = 3
HEARTBEAT_TTL_S = 30
HEARTBEAT_INTERVAL_S = 10
BLMOVE_TIMEOUT_S = 5

GradeFn = Callable[[Mapping[str, Any]], dict[str, Any]]
BACKOFF_JITTER = 0.2  # ±20%: nhiều Worker cùng gặp một sự cố hạ tầng không thử lại cùng lúc


def retry_delay_s(attempts: int, base_s: float, max_s: float, rand: float) -> float:
    """Thời gian chờ sau lần thử thứ `attempts` (>= 1): base * 2^(attempts-1), jitter, tối đa max_s.

    `rand` thuộc [0, 1) (tham số hoá để test xác định). base_s <= 0: không chờ.
    """
    if base_s <= 0 or attempts < 1:
        return 0.0
    raw = min(max_s, base_s * 2 ** (attempts - 1))
    return min(max_s, raw * (1 + BACKOFF_JITTER * (2 * rand - 1)))


class RedisLike(Protocol):
    """Tập lệnh Redis mà Worker dùng — khớp ACL của user `worker`."""

    def blmove(
        self, first_list: str, second_list: str, timeout: float, src: str, dest: str
    ) -> Any: ...
    def lpush(self, name: str, *values: Any) -> Any: ...
    def lrem(self, name: str, count: int, value: Any) -> Any: ...
    def hincrby(self, name: str, key: str, amount: int = 1) -> Any: ...
    def hdel(self, name: str, *keys: str) -> Any: ...
    def set(self, name: str, value: Any, ex: int | None = None) -> Any: ...
    def lmove(self, first_list: str, second_list: str, src: str, dest: str) -> Any: ...


def utc_now() -> str:
    return datetime.now(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


class Consumer:
    def __init__(
        self,
        redis: RedisLike,
        keys: QueueKeys,
        worker_id: str,
        contracts_dir: Path,
        grade_fn: GradeFn,
        clock: Callable[[], str] = utc_now,
        metrics: WorkerMetrics | None = None,
        retry_backoff_s: float = 0.0,
        retry_backoff_max_s: float = 60.0,
        sleep: Callable[[float], object] | None = None,
        rand: Callable[[], float] = random.random,
    ) -> None:
        self._r = redis
        self._keys = keys
        self._worker_id = worker_id
        self._contracts_dir = contracts_dir
        self._grade = grade_fn
        self._clock = clock
        self._metrics = metrics
        self._backoff_s = retry_backoff_s
        self._backoff_max_s = retry_backoff_max_s
        self._sleep = sleep if sleep is not None else time.sleep
        self._custom_sleep = sleep is not None
        self._rand = rand
        self.processing_key = keys.processing(worker_id)
        self._dirty = False

    # ---------- vòng chính ----------
    def poll_once(self, timeout: float = BLMOVE_TIMEOUT_S) -> bool:
        """Lấy và xử lý tối đa một job. Trả True nếu đã xử lý một job."""
        if self._dirty:  # lần trước lỗi giữa chừng: job có thể còn kẹt trong processing của mình
            self.requeue_own()
        # Arm recovery BEFORE the blocking move: network failure can hide a successful move.
        self._dirty = True
        raw = self._r.blmove(
            self._keys.pending, self.processing_key, timeout, src="RIGHT", dest="LEFT"
        )
        if raw is None:
            self._dirty = False
            return False
        self._r.lpush(self._keys.inflight, self._worker_id)
        self._dirty = True
        self._handle(raw)  # mọi đường ra (ACK, NACK, dead) đều đã xoá job khỏi processing
        self._r.lrem(self._keys.inflight, 1, self._worker_id)
        self._dirty = False
        return True

    def requeue_own(self) -> int:
        """Trả mọi job còn trong processing:<worker_id> về đầu pending, xoá dấu inflight của mình.

        Chỉ an toàn khi Worker này không còn chấm job nào (chấm tuần tự, WORKER_PREFETCH=1): gọi
        lúc khởi động (job của lần chạy trước, ví dụ container bị OOM kill rồi khởi động lại cùng
        tên Pod) và sau khi vòng xử lý gặp lỗi giữa chừng (ví dụ mất kết nối Redis trước khi ACK).
        """
        moved = requeue_list(self._r, self.processing_key, self._keys.pending)
        self._r.lrem(self._keys.inflight, 0, self._worker_id)
        self._dirty = False
        if moved:
            logger.warning("Trả %d job chưa chấm xong của chính Worker này về pending", moved)
        return moved

    def run(self, stop: threading.Event) -> None:
        if not self._custom_sleep:
            self._sleep = stop.wait  # SIGTERM cắt ngang thời gian chờ backoff
        while not stop.is_set():
            try:
                self.poll_once()
            except Exception as exc:  # mất kết nối Redis... -> chờ rồi thử lại, không thoát
                logger.error("Queue poll failed (%s); retry in 2 s", type(exc).__name__)
                stop.wait(2)

    # ---------- xử lý một job ----------
    def _handle(self, raw: bytes) -> None:
        try:
            job = json.loads(raw)
            validate_job(self._contracts_dir, job)
        except (ValueError, ContractViolation) as exc:
            # ContractViolation kế thừa ValueError; JSONDecodeError cũng vậy
            logger.warning("ContractViolation: job không hợp lệ -> dead (%s)", str(exc)[:300])
            self._move_to_dead(raw)
            if self._metrics:
                self._metrics.invalid_jobs.inc()
            return

        job_id = job["job_id"]
        attempts = int(self._r.hincrby(self._keys.attempts, job_id, 1))
        if attempts > MAX_ATTEMPTS:
            logger.error("Job %s đã thử %d lần -> dead", job_id, attempts - 1)
            now = self._clock()
            self._emit(
                self._completed(
                    job,
                    _system_error(job, f"Job thất bại sau {MAX_ATTEMPTS} lần thử"),
                    started_at=now,
                    finished_at=now,
                )
            )
            self._move_to_dead(raw)
            self._r.hdel(self._keys.attempts, job_id)
            if self._metrics:
                self._metrics.jobs.labels(verdict="system_error").inc()
                self._metrics.observe_end_to_end(job["created_at"], datetime.now(UTC))
            return

        started_at = self._clock()
        m = self._metrics
        if m:
            m.observe_queue_wait(job["created_at"], datetime.now(UTC))
            m.busy.set(1)
        t0 = time.monotonic()
        try:
            self._emit(self._envelope("started", job))
            outcome = self._grade(job)
            self._emit(self._completed(job, outcome, started_at, self._clock()))
        except Exception as exc:
            # Lượt cuối thì không chờ: lần nhận sau job vào dead ngay, chờ chỉ làm chậm kết quả
            delay = (
                retry_delay_s(attempts, self._backoff_s, self._backoff_max_s, self._rand())
                if attempts < MAX_ATTEMPTS
                else 0.0
            )
            logger.error(
                "Grading failed for job %s attempt %d (%s); requeue after %.1f s",
                job_id,
                attempts,
                type(exc).__name__,
                delay,
            )
            if m:
                m.busy.set(0)  # đang chờ backoff, không phải đang chấm
            if delay > 0:
                self._sleep(delay)  # job vẫn nằm trong processing của mình trong lúc chờ
            self._r.lpush(self._keys.pending, raw)
            self._r.lrem(self.processing_key, 1, raw)
            if m:
                m.requeued_jobs.inc()
            return
        finally:
            if m:
                m.busy.set(0)
        if m:
            m.grading_duration.observe(time.monotonic() - t0)
            m.jobs.labels(verdict=outcome["verdict"]).inc()
            m.observe_end_to_end(job["created_at"], datetime.now(UTC))

        self._r.lrem(self.processing_key, 1, raw)  # ACK
        self._r.hdel(self._keys.attempts, job_id)
        logger.info("Job %s: %s (%s điểm)", job_id, outcome["verdict"], outcome["score"])

    # ---------- tiện ích ----------
    def _move_to_dead(self, raw: bytes) -> None:
        # Ghi dead trước rồi mới xoá khỏi processing: chết giữa chừng thì job bị trùng, không mất
        self._r.lpush(self._keys.dead, raw)
        self._r.lrem(self.processing_key, 1, raw)

    def _envelope(self, event: str, job: Mapping[str, Any]) -> dict[str, Any]:
        return {
            "schema_version": "1.0",
            "event": event,
            "job_id": job["job_id"],
            "submission_id": job["submission_id"],
            "attempt": job["attempt"],
            "worker_id": self._worker_id,
            "emitted_at": self._clock(),
        }

    def _completed(
        self, job: Mapping[str, Any], outcome: Mapping[str, Any], started_at: str, finished_at: str
    ) -> dict[str, Any]:
        return {
            **self._envelope("completed", job),
            **outcome,
            "started_at": started_at,
            "finished_at": finished_at,
        }

    def _emit(self, event: dict[str, Any]) -> None:
        validate_result(self._contracts_dir, event)  # không gửi message sai hợp đồng
        self._r.lpush(self._keys.results, json.dumps(event, ensure_ascii=False))


def requeue_list(redis: RedisLike, source: str, pending: str) -> int:
    """LMOVE từng job từ `source` về đầu hàng pending (bên phải: BLMOVE lấy từ RIGHT) để được chấm
    trước bài mới. LEFT -> RIGHT: lấy job mới nhất của `source` trước, nên job cũ nhất được đặt sau
    cùng, nằm ngoài cùng bên phải và được lấy trước — giữ đúng thứ tự cũ trước, mới sau. Mỗi LMOVE
    nguyên tử nên nhiều Worker cùng thu hồi một list cũng không làm trùng hay mất job."""
    moved = 0
    while redis.lmove(source, pending, "LEFT", "RIGHT") is not None:
        moved += 1
    return moved


def _system_error(job: Mapping[str, Any], message: str) -> dict[str, Any]:
    return {
        "verdict": "system_error",
        "score": 0,
        "passed_count": 0,
        "total_count": len(job["test_cases"]),
        "max_time_ms": None,
        "max_memory_kb": None,
        "compile_output": None,
        "system_message": message,
        "test_results": [],
    }


class Heartbeat:
    """Luồng nền gia hạn khóa heartbeat:<worker_id>."""

    def __init__(self, redis: RedisLike, key: str, stop: threading.Event) -> None:
        self._r = redis
        self._key = key
        self._stop = stop
        self._thread = threading.Thread(target=self._loop, name="heartbeat", daemon=True)

    def beat(self) -> None:
        self._r.set(self._key, "1", ex=HEARTBEAT_TTL_S)

    def start(self) -> None:
        self.beat()  # báo sống ngay, trước khi nhận job đầu tiên
        self._thread.start()

    def _loop(self) -> None:
        while not self._stop.wait(HEARTBEAT_INTERVAL_S):
            try:
                self.beat()
            except Exception as exc:
                logger.error("Heartbeat failed (%s)", type(exc).__name__)
