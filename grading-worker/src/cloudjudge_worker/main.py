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
import time
from types import FrameType

from . import __version__
from .config import ConfigError, WorkerSettings
from .contracts import JOB_SCHEMA, RESULT_SCHEMA, _validator
from .sandbox import IsolateSandbox, Limits, SandboxError

logger = logging.getLogger("cloudjudge_worker")

SELF_TEST_BOX_ID = 99


def sandbox_self_test(sandbox: IsolateSandbox) -> None:
    """Ném SandboxError nếu không tạo/dọn được box (thiếu Isolate, thiếu quyền, sai box_root...)."""
    with sandbox.box(SELF_TEST_BOX_ID) as box:
        box.write("probe.txt", b"ok")
        if box.read("probe.txt", 16) != b"ok":
            raise SandboxError("không ghi/đọc được file trong box")
        result = box.run(
            ("/usr/local/bin/cj-run", "/usr/bin/true"),
            Limits(1, 3, 262144),
            env={"PATH": "/usr/bin:/bin"},
        )
        if result.status != "OK" or result.exit_code != 0:
            raise SandboxError("runtime process guard self-test failed")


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

    runner_socket = settings.runner_socket
    if runner_socket:
        from .runner import request

        deadline = time.monotonic() + 60
        while time.monotonic() < deadline:
            try:
                if request(runner_socket, {"operation": "probe"}, timeout_s=2).get("ready") is True:
                    return run_consumer(settings, None, runner_socket)
            except (OSError, ValueError, RuntimeError):
                pass  # runner may start after queue worker; do not claim any job yet
            time.sleep(0.5)
        logger.error("Runner not ready after 60 s; refusing jobs")
        return 3

    sandbox = IsolateSandbox(settings.isolate_bin)
    try:
        sandbox_self_test(sandbox)
    except (SandboxError, OSError) as exc:
        logger.error("Sandbox không dùng được, từ chối nhận job: %s", exc)
        return 3

    return run_consumer(settings, sandbox)


def run_consumer(
    settings: WorkerSettings, sandbox: IsolateSandbox | None, runner_socket: str = ""
) -> int:
    import redis  # nhập muộn: chế độ khung không cần thư viện Redis

    from .consumer import BLMOVE_TIMEOUT_S, Consumer, Heartbeat
    from .grader import GraderConfig, grade
    from .metrics import WorkerMetrics
    from .reaper import Reaper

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

    from .runner import request

    def execute(job: dict) -> dict:
        if runner_socket:
            return request(runner_socket, job)
        assert sandbox is not None  # noqa: S101 -- local execution path only
        return grade(job, sandbox, grader_config, box_id=0)

    consumer = Consumer(
        client,
        settings.queue_keys,
        settings.worker_id,
        settings.contracts_dir,
        execute,
        metrics=metrics,
        retry_backoff_s=settings.retry_backoff_s,
        retry_backoff_max_s=settings.retry_backoff_max_s,
    )
    # Job của lần chạy trước cùng WORKER_ID (container khởi động lại trong cùng Pod) -> về pending
    consumer.requeue_own()
    Heartbeat(client, settings.queue_keys.heartbeat(settings.worker_id), stop).start()
    Reaper(client, settings.queue_keys, settings.worker_id, metrics).start(stop)
    if settings.metrics_port and settings.first_scrape_wait_s:
        wait_first_scrape(metrics.scraped, stop, settings.first_scrape_wait_s)
    logger.info(
        "CloudJudge worker %s (id=%s) bắt đầu nhận job từ %s",
        __version__,
        settings.worker_id,
        settings.queue_keys.pending,
    )
    consumer.run(stop)
    logger.info("Worker dừng.")
    return 0


def wait_first_scrape(scraped: threading.Event, stop: threading.Event, timeout_s: float) -> bool:
    """Chờ Prometheus đọc /metrics lần đầu (tối đa timeout_s) rồi mới nhận job.

    Pod Worker do KEDA tạo có thể chấm xong job trước lần scrape đầu tiên; khi đó chuỗi counter xuất
    hiện lần đầu với giá trị >= 1 và increase()/rate() bỏ sót phần đó (monitoring/README.md, "Đếm
    thiếu"). Chờ đổi lấy thời gian: job đầu tiên sau khi scale từ 0 chậm thêm tối đa timeout_s.
    """
    deadline = time.monotonic() + timeout_s
    while not stop.is_set():
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            logger.warning(
                "Prometheus chưa đọc /metrics sau %.0f s — vẫn nhận job "
                "(dashboard có thể đếm thiếu)",
                timeout_s,
            )
            return False
        if scraped.wait(min(remaining, 0.5)):
            logger.info(
                "Prometheus đã đọc /metrics sau %.1f s", timeout_s - (deadline - time.monotonic())
            )
            return True
    return False


if __name__ == "__main__":
    sys.exit(main())
