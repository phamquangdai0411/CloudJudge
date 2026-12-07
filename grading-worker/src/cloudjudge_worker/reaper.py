"""Reaper — thu hồi job của Worker đã chết (docs/worker-contract.md mục 1.3).

Mọi Worker đều chạy reaper ở luồng nền, mỗi REAPER_INTERVAL_S giây:
  * SCAN processing:*; Worker nào không còn heartbeat:<id> (TTL 30 s) thì LMOVE từng job của nó
    về đầu pending rồi xoá dấu inflight của nó.
  * Dọn dấu inflight "mồ côi" (Worker chết sau khi ACK nhưng trước khi xoá dấu): Worker không còn
    heartbeat và processing rỗng.

Vì sao cần list inflight: KEDA chỉ đọc LLEN pending. Nếu Worker duy nhất chết khi pending đã trống,
KEDA có thể thu Worker về 0 và không còn ai chạy reaper -> job kẹt trong processing. ScaledObject có
thêm trigger LLEN inflight: còn dấu inflight thì giữ >= 1 Worker, Worker đó thu hồi job sau <= 30 s
(hết heartbeat) + REAPER_INTERVAL_S.

Phần kết quả (results:processing:<backend>) vẫn do Backend tự thu hồi: đó là trạng thái của Backend,
user Redis `worker` không có quyền trên các khóa đó.
"""

from __future__ import annotations

import logging
import threading
from typing import Any, Protocol

from .config import QueueKeys
from .consumer import RedisLike, requeue_list
from .metrics import WorkerMetrics

logger = logging.getLogger("cloudjudge_worker.reaper")

REAPER_INTERVAL_S = 15


class ReaperRedis(RedisLike, Protocol):
    def scan_iter(self, match: str | None = None, count: int | None = None) -> Any: ...
    def exists(self, *names: str) -> Any: ...
    def llen(self, name: str) -> Any: ...
    def lrange(self, name: str, start: int, end: int) -> Any: ...


def _text(value: bytes | str) -> str:
    return value.decode() if isinstance(value, bytes) else value


class Reaper:
    def __init__(
        self,
        redis: ReaperRedis,
        keys: QueueKeys,
        worker_id: str,
        metrics: WorkerMetrics | None = None,
    ) -> None:
        self._r = redis
        self._keys = keys
        self._worker_id = worker_id
        self._metrics = metrics

    def _alive(self, worker_id: str) -> bool:
        return bool(self._r.exists(self._keys.heartbeat(worker_id)))

    def reap_once(self) -> int:
        """Một lượt thu hồi. Trả về số job đã đưa lại pending."""
        moved_total = 0
        prefix = self._keys.processing_prefix + ":"
        for key in self._r.scan_iter(match=prefix + "*", count=100):
            name = _text(key)
            worker_id = name[len(prefix) :]
            # Danh sách của chính mình do Consumer.requeue_own lo (heartbeat của mình luôn còn)
            if worker_id == self._worker_id or self._alive(worker_id):
                continue
            moved = requeue_list(self._r, name, self._keys.pending)
            self._r.lrem(self._keys.inflight, 0, worker_id)
            if moved:
                logger.warning(
                    "Worker %s không còn heartbeat: trả %d job về pending", worker_id, moved
                )
                if self._metrics:
                    self._metrics.reaped_jobs.inc(moved)
            moved_total += moved

        for worker_id in {_text(x) for x in self._r.lrange(self._keys.inflight, 0, -1)}:
            if (
                worker_id != self._worker_id
                and not self._alive(worker_id)
                and int(self._r.llen(self._keys.processing(worker_id))) == 0
            ):
                self._r.lrem(self._keys.inflight, 0, worker_id)
                logger.info("Xoá dấu inflight mồ côi của Worker %s", worker_id)
        return moved_total

    def start(
        self, stop: threading.Event, interval_s: float = REAPER_INTERVAL_S
    ) -> threading.Thread:
        def loop() -> None:
            while not stop.wait(interval_s):
                try:
                    self.reap_once()
                except Exception as exc:  # mất kết nối Redis... -> lượt sau thử lại
                    logger.error("Reaper failed (%s)", type(exc).__name__)

        thread = threading.Thread(target=loop, name="reaper", daemon=True)
        thread.start()
        return thread
