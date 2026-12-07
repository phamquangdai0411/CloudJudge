"""Metrics Prometheus của Worker — tiêu chí 6.4, monitoring/README.md.

Prometheus đọc qua HTTP `/metrics` (cổng WORKER_METRICS_PORT, mặc định 9102). Mã bài nộp chạy trong
Isolate với network namespace rỗng nên không chạm được cổng này.

Ghi chú: KEDA có thể thu Worker về 0 nên bộ đếm reset theo vòng đời Pod — trên Grafana dùng
`sum(increase(...))`/`rate(...)` thay vì đọc giá trị tuyệt đối.
"""

from __future__ import annotations

import threading
from collections.abc import Iterable
from datetime import datetime

from prometheus_client import CollectorRegistry, Counter, Gauge, Histogram, start_http_server
from prometheus_client.metrics_core import Metric
from prometheus_client.registry import Collector

QUEUE_WAIT_BUCKETS = (0.5, 1, 2, 5, 10, 20, 30, 60, 120, 300, 600, 1800)
GRADING_BUCKETS = (0.1, 0.25, 0.5, 1, 2, 5, 10, 20, 30, 60, 120)
# Khớp $defs.finalVerdict trong contracts/grading-result.schema.json (có test kiểm tra)
FINAL_VERDICTS = (
    "accepted",
    "wrong_answer",
    "time_limit_exceeded",
    "memory_limit_exceeded",
    "output_limit_exceeded",
    "runtime_error",
    "compile_error",
    "system_error",
)


class _ScrapeMarker(Collector):
    """Không xuất metric nào; đánh dấu lúc registry được đọc (Prometheus scrape /metrics)."""

    def __init__(self, event: threading.Event) -> None:
        self._event = event

    def describe(self) -> Iterable[Metric]:
        return []  # có describe() thì registry không gọi collect() lúc đăng ký

    def collect(self) -> Iterable[Metric]:
        self._event.set()
        return []


class WorkerMetrics:
    """Các chỉ số của một Worker. Mỗi đối tượng có registry riêng để test độc lập."""

    def __init__(self, registry: CollectorRegistry | None = None) -> None:
        self.registry = registry if registry is not None else CollectorRegistry()
        self.jobs = Counter(
            "cloudjudge_worker_jobs",
            "Số job đã gửi kết quả completed, theo verdict",
            ["verdict"],
            registry=self.registry,
        )
        # Tạo sẵn mọi nhãn ở 0: Pod do KEDA tạo/xoá liên tục, chuỗi xuất hiện lần đầu với giá trị 1
        # sẽ bị increase()/rate() của Prometheus bỏ sót.
        for verdict in FINAL_VERDICTS:
            self.jobs.labels(verdict=verdict)
        self.invalid_jobs = Counter(
            "cloudjudge_worker_invalid_jobs",
            "Số message sai hợp đồng bị chuyển vào list dead",
            registry=self.registry,
        )
        self.requeued_jobs = Counter(
            "cloudjudge_worker_requeued_jobs",
            "Số job trả lại pending vì lỗi bất ngờ trong Worker (NACK)",
            registry=self.registry,
        )
        self.queue_wait = Histogram(
            "cloudjudge_worker_queue_wait_seconds",
            "Thời gian từ created_at của job (Backend tạo) đến lúc Worker bắt đầu chấm",
            buckets=QUEUE_WAIT_BUCKETS,
            registry=self.registry,
        )
        self.end_to_end = Histogram(
            "cloudjudge_worker_end_to_end_seconds",
            "Job creation to successful completed-event delivery (may include retries)",
            buckets=(1, 2, 5, 10, 20, 30, 60, 120, 300, 600, 1800, 3600, 7200),
            registry=self.registry,
        )
        self.grading_duration = Histogram(
            "cloudjudge_worker_grading_duration_seconds",
            "Thời gian chấm một job (biên dịch + chạy mọi test)",
            buckets=GRADING_BUCKETS,
            registry=self.registry,
        )
        self.reaped_jobs = Counter(
            "cloudjudge_worker_reaped_jobs",
            "Số job của Worker đã chết được reaper của Worker này trả về pending",
            registry=self.registry,
        )
        # Đặt khi /metrics được đọc lần đầu: Worker chờ mốc này rồi mới nhận job (xem main.py)
        self.scraped = threading.Event()
        self.registry.register(_ScrapeMarker(self.scraped))
        self.busy = Gauge(
            "cloudjudge_worker_busy",
            "1 khi Worker đang chấm một job, 0 khi rảnh",
            registry=self.registry,
        )

    def observe_end_to_end(self, created_at: str, now: datetime) -> None:
        try:
            created = datetime.fromisoformat(created_at.replace("Z", "+00:00"))
        except ValueError:
            return
        elapsed = (now - created).total_seconds()
        if elapsed >= 0:
            self.end_to_end.observe(elapsed)

    def observe_queue_wait(self, created_at: str, now: datetime) -> None:
        try:
            created = datetime.fromisoformat(created_at.replace("Z", "+00:00"))
        except ValueError:
            return
        # Đồng hồ Backend và Worker lệch nhau có thể cho số âm -> bỏ qua thay vì ghi sai
        wait = (now - created).total_seconds()
        if wait >= 0:
            self.queue_wait.observe(wait)

    def serve(self, port: int) -> int:
        """Mở HTTP /metrics ở luồng nền; trả về cổng thực tế (port=0 -> cổng trống bất kỳ)."""
        server, _thread = start_http_server(port, registry=self.registry)
        return int(server.server_port)
