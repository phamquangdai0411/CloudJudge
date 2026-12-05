"""Điểm vào của Grading Worker.

  * WORKER_EXECUTION_ENABLED=false (mặc định): chế độ khung — kiểm tra cấu hình + hợp đồng rồi
    thoát 0, KHÔNG nhận job, KHÔNG chạy mã.
  * WORKER_EXECUTION_ENABLED=true: tự kiểm tra sandbox (Isolate tạo/dọn được box) — lỗi thì
    thoát 3 và không nhận job; đạt thì nhận job từ Redis và chấm trong sandbox.
    Chỉ bật sau khi tiêu chí 3.3 (bộ test tấn công) đạt — CLAUDE.md quy tắc 3,
    tests/test_security.py.

Mã thoát: 0 bình thường, 2 cấu hình sai, 3 sandbox không dùng được.
"""

from __future__ import annotations

import logging
import signal
import sys
import threading
from types import FrameType

from . import __version__
from .config import ConfigError, WorkerSettings
from .contracts import JOB_SCHEMA, RESULT_SCHEMA, _validator
from .sandbox import IsolateSandbox, SandboxError

logger = logging.getLogger("cloudjudge_worker")

SELF_TEST_BOX_ID = 99


def sandbox_self_test(sandbox: IsolateSandbox) -> None:
    """Ném SandboxError nếu không tạo/dọn được box (thiếu Isolate, thiếu quyền, sai box_root...)."""
    with sandbox.box(SELF_TEST_BOX_ID) as box:
        box.write("probe.txt", b"ok")
        if box.read("probe.txt", 16) != b"ok":
            raise SandboxError("không ghi/đọc được file trong box")


def main() -> int:
    try:
        settings = WorkerSettings.from_env()
    except ConfigError as exc:
        print(exc, file=sys.stderr)
        return 2

    logging.basicConfig(
        level=settings.log_level,
        format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
    )

    # Nạp trước schema để phát hiện lỗi hợp đồng ngay khi khởi động
    for name in (JOB_SCHEMA, RESULT_SCHEMA):
        _validator(settings.contracts_dir.resolve(), name)

    if not settings.execution_enabled:
        logger.info(
            "CloudJudge worker %s (id=%s) ở chế độ khung (WORKER_EXECUTION_ENABLED=false) — "
            "không nhận job.",
            __version__,
            settings.worker_id,
        )
        return 0

    sandbox = IsolateSandbox(settings.isolate_bin)
    try:
        sandbox_self_test(sandbox)
    except (SandboxError, OSError) as exc:
        logger.error("Sandbox không dùng được, từ chối nhận job: %s", exc)
        return 3

    return run_consumer(settings, sandbox)


def run_consumer(settings: WorkerSettings, sandbox: IsolateSandbox) -> int:
    import redis  # nhập muộn: chế độ khung không cần thư viện Redis

    from .consumer import BLMOVE_TIMEOUT_S, Consumer, Heartbeat
    from .grader import GraderConfig, grade
    from .metrics import WorkerMetrics

    assert settings.redis_url is not None  # noqa: S101 — đã kiểm tra trong WorkerSettings
    # socket_timeout phải dài hơn BLMOVE_TIMEOUT_S (redis-py 8 mặc định 5 s = đúng bằng thời gian
    # chờ của BLMOVE -> hàng đợi trống là bị TimeoutError)
    client = redis.Redis.from_url(
        settings.redis_url,
        socket_timeout=BLMOVE_TIMEOUT_S + 10,
        socket_connect_timeout=5,
        health_check_interval=30,
    )
    grader_config = GraderConfig(tle_reruns=settings.tle_reruns)
    metrics = WorkerMetrics()
    if settings.metrics_port:
        metrics.serve(settings.metrics_port)
        logger.info("Metrics Prometheus tại :%d/metrics", settings.metrics_port)
    stop = threading.Event()

    def on_signal(signum: int, _frame: FrameType | None) -> None:
        logger.info("Nhận tín hiệu %s — chấm xong job hiện tại rồi dừng", signum)
        stop.set()

    signal.signal(signal.SIGTERM, on_signal)
    signal.signal(signal.SIGINT, on_signal)

    consumer = Consumer(
        client,
        settings.queue_keys,
        settings.worker_id,
        settings.contracts_dir,
        lambda job: grade(job, sandbox, grader_config, box_id=0),
        metrics=metrics,
    )
    Heartbeat(client, settings.queue_keys.heartbeat(settings.worker_id), stop).start()
    logger.info(
        "CloudJudge worker %s (id=%s) bắt đầu nhận job từ %s",
        __version__,
        settings.worker_id,
        settings.queue_keys.pending,
    )
    consumer.run(stop)
    logger.info("Worker dừng.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
