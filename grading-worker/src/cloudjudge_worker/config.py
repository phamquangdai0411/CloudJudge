"""Đọc cấu hình Worker từ biến môi trường (fail-fast, không có secret mặc định)."""

from __future__ import annotations

import os
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path

_DEFAULT_CONTRACTS_DIR = Path(__file__).resolve().parents[3] / "contracts"
_TRUE_VALUES = {"1", "true", "yes", "on"}
_FALSE_VALUES = {"0", "false", "no", "off", ""}


class ConfigError(ValueError):
    """Cấu hình môi trường không hợp lệ."""


@dataclass(frozen=True, slots=True)
class QueueKeys:
    """Tên khóa Redis — docs/worker-contract.md mục 1.1."""

    pending: str = "cloudjudge:grading:pending"
    processing_prefix: str = "cloudjudge:grading:processing"
    dead: str = "cloudjudge:grading:dead"
    results: str = "cloudjudge:grading:results"
    attempts: str = "cloudjudge:grading:attempts"
    heartbeat_prefix: str = "cloudjudge:grading:heartbeat"
    inflight: str = "cloudjudge:grading:inflight"

    def processing(self, worker_id: str) -> str:
        return f"{self.processing_prefix}:{worker_id}"

    def heartbeat(self, worker_id: str) -> str:
        return f"{self.heartbeat_prefix}:{worker_id}"

    @classmethod
    def from_env(cls, source: Mapping[str, str]) -> QueueKeys:
        d = cls()
        return cls(
            pending=source.get("REDIS_QUEUE_PENDING", d.pending),
            processing_prefix=source.get("REDIS_QUEUE_PROCESSING_PREFIX", d.processing_prefix),
            dead=source.get("REDIS_QUEUE_DEAD", d.dead),
            results=source.get("REDIS_RESULTS", d.results),
            attempts=source.get("REDIS_ATTEMPTS", d.attempts),
            heartbeat_prefix=source.get("REDIS_HEARTBEAT_PREFIX", d.heartbeat_prefix),
            inflight=source.get("REDIS_QUEUE_INFLIGHT", d.inflight),
        )


@dataclass(frozen=True, slots=True)
class WorkerSettings:
    worker_id: str
    prefetch: int
    execution_enabled: bool
    contracts_dir: Path
    log_level: str
    runner_socket: str = ""
    redis_url: str | None = None
    queue_keys: QueueKeys = QueueKeys()
    isolate_bin: str = "/usr/local/bin/isolate"
    metrics_port: int = 9102
    tle_reruns: int = 1
    first_scrape_wait_s: int = 0
    retry_backoff_s: int = 5
    retry_backoff_max_s: int = 60

    @classmethod
    def from_env(cls, env: Mapping[str, str] | None = None) -> WorkerSettings:
        source = os.environ if env is None else env
        errors: list[str] = []

        worker_id = source.get("WORKER_ID", "").strip() or os.uname().nodename
        if len(worker_id) > 128:
            errors.append("WORKER_ID dài quá 128 ký tự")

        prefetch_raw = source.get("WORKER_PREFETCH", "1")
        try:
            prefetch = int(prefetch_raw)
            if not 1 <= prefetch <= 16:
                raise ValueError
        except ValueError:
            errors.append(f"WORKER_PREFETCH phải là số nguyên 1..16 (nhận '{prefetch_raw}')")
            prefetch = 1

        exec_raw = source.get("WORKER_EXECUTION_ENABLED", "false").strip().lower()
        if exec_raw in _TRUE_VALUES:
            execution_enabled = True
        elif exec_raw in _FALSE_VALUES:
            execution_enabled = False
        else:
            errors.append(f"WORKER_EXECUTION_ENABLED không hợp lệ: '{exec_raw}'")
            execution_enabled = False

        contracts_dir = Path(source.get("CONTRACTS_DIR", str(_DEFAULT_CONTRACTS_DIR)))
        if not (contracts_dir / "grading-job.schema.json").is_file():
            errors.append(f"Không tìm thấy schema trong CONTRACTS_DIR={contracts_dir}")

        log_level = source.get("LOG_LEVEL", "info").upper()
        if log_level not in {"CRITICAL", "ERROR", "WARNING", "WARN", "INFO", "DEBUG"}:
            errors.append(f"LOG_LEVEL không hợp lệ: '{log_level}'")

        metrics_raw = source.get("WORKER_METRICS_PORT", "9102")
        try:
            metrics_port = int(metrics_raw)
            if not 0 <= metrics_port <= 65535:
                raise ValueError
        except ValueError:
            errors.append(f"WORKER_METRICS_PORT phải là 0..65535, 0 = tắt (nhận '{metrics_raw}')")
            metrics_port = 0

        reruns_raw = source.get("WORKER_TLE_RERUNS", "1")
        try:
            tle_reruns = int(reruns_raw)
            if not 0 <= tle_reruns <= 3:
                raise ValueError
        except ValueError:
            errors.append(f"WORKER_TLE_RERUNS phải là 0..3 (nhận '{reruns_raw}')")
            tle_reruns = 1

        wait_raw = source.get("WORKER_METRICS_FIRST_SCRAPE_WAIT_S", "0")
        try:
            first_scrape_wait_s = int(wait_raw)
            if not 0 <= first_scrape_wait_s <= 60:
                raise ValueError
        except ValueError:
            errors.append(
                "WORKER_METRICS_FIRST_SCRAPE_WAIT_S phải là 0..60, 0 = không chờ "
                f"(nhận '{wait_raw}')"
            )
            first_scrape_wait_s = 0

        backoff_raw = source.get("WORKER_RETRY_BACKOFF_S", "5")
        try:
            retry_backoff_s = int(backoff_raw)
            if not 0 <= retry_backoff_s <= 60:
                raise ValueError
        except ValueError:
            errors.append(
                f"WORKER_RETRY_BACKOFF_S phải là 0..60, 0 = không chờ (nhận '{backoff_raw}')"
            )
            retry_backoff_s = 5

        backoff_max_raw = source.get("WORKER_RETRY_BACKOFF_MAX_S", "60")
        try:
            retry_backoff_max_s = int(backoff_max_raw)
            if not 1 <= retry_backoff_max_s <= 300:
                raise ValueError
        except ValueError:
            errors.append(f"WORKER_RETRY_BACKOFF_MAX_S phải là 1..300 (nhận '{backoff_max_raw}')")
            retry_backoff_max_s = 60

        runner_socket = source.get("RUNNER_SOCKET", "").strip()
        if runner_socket and not Path(runner_socket).is_absolute():
            errors.append("RUNNER_SOCKET must be an absolute Linux path")

        redis_url = source.get("REDIS_URL", "").strip() or None
        if execution_enabled:
            if redis_url is None:
                errors.append("WORKER_EXECUTION_ENABLED=true cần REDIS_URL")
            if prefetch != 1:
                errors.append("Hiện chỉ hỗ trợ WORKER_PREFETCH=1 (chấm tuần tự)")

        if errors:
            raise ConfigError("Cấu hình Worker không hợp lệ:\n  - " + "\n  - ".join(errors))

        return cls(
            worker_id=worker_id,
            prefetch=prefetch,
            execution_enabled=execution_enabled,
            contracts_dir=contracts_dir,
            log_level=log_level,
            redis_url=redis_url,
            runner_socket=runner_socket,
            queue_keys=QueueKeys.from_env(source),
            isolate_bin=source.get("ISOLATE_BIN", "/usr/local/bin/isolate"),
            metrics_port=metrics_port,
            tle_reruns=tle_reruns,
            first_scrape_wait_s=first_scrape_wait_s,
            retry_backoff_s=retry_backoff_s,
            retry_backoff_max_s=retry_backoff_max_s,
        )
