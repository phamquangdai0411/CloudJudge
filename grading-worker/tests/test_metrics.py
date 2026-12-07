"""Metrics Prometheus của Worker (tiêu chí 6.4)."""

import json
import urllib.request
from datetime import UTC, datetime, timedelta

import pytest

from cloudjudge_worker.config import ConfigError, WorkerSettings
from cloudjudge_worker.consumer import MAX_ATTEMPTS
from cloudjudge_worker.metrics import FINAL_VERDICTS, WorkerMetrics

from .test_consumer import KEYS, FakeRedis, make_consumer, outcome_ok


def value(m: WorkerMetrics, name: str, labels: dict[str, str] | None = None) -> float:
    v = m.registry.get_sample_value(name, labels or {})
    return 0.0 if v is None else v


def consumer_with_metrics(fake, contracts_dir, grade_fn=outcome_ok):
    m = WorkerMetrics()
    c = make_consumer(fake, contracts_dir, grade_fn)
    c._metrics = m
    return c, m


def push(fake, job):
    raw = json.dumps(job).encode()
    fake.lpush(KEYS.pending, raw)
    return raw


def test_graded_job_counts_verdict_wait_and_duration(contracts_dir, job_example):
    fake = FakeRedis()
    created = datetime.now(UTC) - timedelta(seconds=7)
    job = dict(job_example, created_at=created.isoformat().replace("+00:00", "Z"))
    push(fake, job)
    c, m = consumer_with_metrics(fake, contracts_dir)

    assert c.poll_once(0)
    assert value(m, "cloudjudge_worker_jobs_total", {"verdict": "accepted"}) == 1
    assert value(m, "cloudjudge_worker_grading_duration_seconds_count") == 1
    assert value(m, "cloudjudge_worker_queue_wait_seconds_count") == 1
    assert value(m, "cloudjudge_worker_end_to_end_seconds_count") == 1
    assert value(m, "cloudjudge_worker_end_to_end_seconds_sum") >= 7
    wait = value(m, "cloudjudge_worker_queue_wait_seconds_sum")
    assert 7 <= wait < 60
    assert value(m, "cloudjudge_worker_busy") == 0


def test_future_created_at_is_not_recorded(contracts_dir, job_example):
    """Đồng hồ lệch (created_at ở tương lai) không được ghi thành thời gian chờ âm."""
    fake = FakeRedis()
    future = datetime.now(UTC) + timedelta(hours=1)
    push(fake, dict(job_example, created_at=future.isoformat().replace("+00:00", "Z")))
    c, m = consumer_with_metrics(fake, contracts_dir)
    c.poll_once(0)
    assert value(m, "cloudjudge_worker_queue_wait_seconds_count") == 0
    assert value(m, "cloudjudge_worker_end_to_end_seconds_count") == 0
    assert value(m, "cloudjudge_worker_jobs_total", {"verdict": "accepted"}) == 1


def test_invalid_message_counted(contracts_dir):
    fake = FakeRedis()
    fake.lpush(KEYS.pending, b"not json")
    c, m = consumer_with_metrics(fake, contracts_dir)
    c.poll_once(0)
    assert value(m, "cloudjudge_worker_invalid_jobs_total") == 1


def test_requeue_and_attempts_exceeded_counted(contracts_dir, job_example):
    fake = FakeRedis()
    push(fake, job_example)

    def boom(job):
        raise RuntimeError("bug")

    c, m = consumer_with_metrics(fake, contracts_dir, boom)
    for _ in range(MAX_ATTEMPTS + 1):
        c.poll_once(0)
    assert value(m, "cloudjudge_worker_requeued_jobs_total") == MAX_ATTEMPTS
    assert value(m, "cloudjudge_worker_jobs_total", {"verdict": "system_error"}) == 1
    assert value(m, "cloudjudge_worker_busy") == 0


def test_http_endpoint_serves_metrics():
    m = WorkerMetrics()
    m.jobs.labels(verdict="accepted").inc()
    port = m.serve(0)
    with urllib.request.urlopen(f"http://127.0.0.1:{port}/metrics", timeout=5) as resp:
        body = resp.read().decode()
    assert 'cloudjudge_worker_jobs_total{verdict="accepted"} 1.0' in body


def test_scraped_event_set_by_first_http_scrape():
    m = WorkerMetrics()
    port = m.serve(0)
    assert not m.scraped.is_set()  # đăng ký collector không tính là scrape
    with urllib.request.urlopen(f"http://127.0.0.1:{port}/metrics", timeout=5) as resp:
        body = resp.read().decode()
    assert m.scraped.is_set()
    assert "cloudjudge_worker_reaped_jobs_total 0.0" in body


def test_wait_first_scrape():
    import threading
    import time

    from cloudjudge_worker.main import wait_first_scrape

    scraped, stop = threading.Event(), threading.Event()
    scraped.set()
    assert wait_first_scrape(scraped, stop, 5) is True

    t0 = time.monotonic()
    assert wait_first_scrape(threading.Event(), stop, 0.3) is False  # hết giờ -> vẫn nhận job
    assert 0.25 < time.monotonic() - t0 < 2

    stop.set()  # SIGTERM trong lúc chờ -> thoát ngay
    t0 = time.monotonic()
    assert wait_first_scrape(threading.Event(), stop, 30) is False
    assert time.monotonic() - t0 < 1


def test_metrics_port_config(contracts_dir):
    base = {"CONTRACTS_DIR": str(contracts_dir)}
    assert WorkerSettings.from_env(base).metrics_port == 9102
    assert WorkerSettings.from_env({**base, "WORKER_METRICS_PORT": "0"}).metrics_port == 0
    with pytest.raises(ConfigError, match="WORKER_METRICS_PORT"):
        WorkerSettings.from_env({**base, "WORKER_METRICS_PORT": "abc"})


def test_metrics_text_format_contains_names():
    from prometheus_client import generate_latest

    m = WorkerMetrics()
    m.jobs.labels(verdict="wrong_answer").inc()
    text = generate_latest(m.registry).decode()
    assert 'cloudjudge_worker_jobs_total{verdict="wrong_answer"} 1.0' in text
    assert "cloudjudge_worker_queue_wait_seconds_bucket" in text


def test_all_verdicts_preinitialised_and_match_schema(contracts_dir):
    schema = json.loads((contracts_dir / "grading-result.schema.json").read_text())
    assert set(FINAL_VERDICTS) == set(schema["$defs"]["finalVerdict"]["enum"])
    m = WorkerMetrics()
    for v in FINAL_VERDICTS:
        assert m.registry.get_sample_value("cloudjudge_worker_jobs_total", {"verdict": v}) == 0
