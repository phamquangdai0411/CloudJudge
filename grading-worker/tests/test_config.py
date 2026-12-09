import pytest

from cloudjudge_worker import main as main_module
from cloudjudge_worker.config import ConfigError, WorkerSettings


def test_defaults(contracts_dir):
    s = WorkerSettings.from_env({"CONTRACTS_DIR": str(contracts_dir), "WORKER_ID": "w1"})
    assert s.worker_id == "w1"
    assert s.prefetch == 1
    assert s.execution_enabled is False
    assert s.tle_reruns == 1
    assert s.first_scrape_wait_s == 0
    assert s.queue_keys.inflight == "cloudjudge:grading:inflight"


def test_tle_reruns_from_env(contracts_dir):
    s = WorkerSettings.from_env({"CONTRACTS_DIR": str(contracts_dir), "WORKER_TLE_RERUNS": "0"})
    assert s.tle_reruns == 0


@pytest.mark.parametrize(
    "env",
    [
        {"WORKER_PREFETCH": "0"},
        {"WORKER_PREFETCH": "abc"},
        {"WORKER_EXECUTION_ENABLED": "maybe"},
        {"LOG_LEVEL": "loud"},
        {"CONTRACTS_DIR": "/nonexistent"},
        {"WORKER_TLE_RERUNS": "4"},
        {"WORKER_TLE_RERUNS": "-1"},
        {"WORKER_TLE_RERUNS": "x"},
        {"WORKER_METRICS_FIRST_SCRAPE_WAIT_S": "61"},
        {"WORKER_METRICS_FIRST_SCRAPE_WAIT_S": "-1"},
        {"WORKER_METRICS_FIRST_SCRAPE_WAIT_S": "soon"},
    ],
)
def test_invalid_config(contracts_dir, env):
    with pytest.raises(ConfigError):
        WorkerSettings.from_env({"CONTRACTS_DIR": str(contracts_dir), **env})


def test_main_refuses_execution_without_sandbox(monkeypatch, contracts_dir):
    monkeypatch.setenv("CONTRACTS_DIR", str(contracts_dir))
    monkeypatch.setenv("WORKER_EXECUTION_ENABLED", "true")
    monkeypatch.setenv("REDIS_URL", "redis://worker:x@localhost:6379/0")
    monkeypatch.setenv("ISOLATE_BIN", "/nonexistent/isolate")
    assert main_module.main() == 3


@pytest.mark.parametrize(
    "env",
    [
        {"WORKER_EXECUTION_ENABLED": "true"},  # thiếu REDIS_URL
        {"WORKER_EXECUTION_ENABLED": "true", "REDIS_URL": "redis://x", "WORKER_PREFETCH": "2"},
    ],
)
def test_execution_requires_redis_and_single_prefetch(contracts_dir, env):
    with pytest.raises(ConfigError):
        WorkerSettings.from_env({"CONTRACTS_DIR": str(contracts_dir), **env})


def test_queue_keys_from_env(contracts_dir):
    s = WorkerSettings.from_env(
        {
            "CONTRACTS_DIR": str(contracts_dir),
            "WORKER_ID": "grading-worker-abc",
            "REDIS_QUEUE_PENDING": "p",
            "REDIS_HEARTBEAT_PREFIX": "hb",
            "REDIS_QUEUE_INFLIGHT": "inf",
            "WORKER_METRICS_FIRST_SCRAPE_WAIT_S": "15",
        }
    )
    assert s.queue_keys.inflight == "inf"
    assert s.first_scrape_wait_s == 15
    assert s.queue_keys.pending == "p"
    assert s.queue_keys.heartbeat("grading-worker-abc") == "hb:grading-worker-abc"
    assert s.queue_keys.processing("w") == "cloudjudge:grading:processing:w"


def test_main_skeleton_mode_starts(monkeypatch, contracts_dir):
    monkeypatch.setenv("CONTRACTS_DIR", str(contracts_dir))
    monkeypatch.setenv("WORKER_EXECUTION_ENABLED", "false")
    assert main_module.main() == 0


def test_retry_backoff_defaults_and_env(contracts_dir):
    s = WorkerSettings.from_env({"CONTRACTS_DIR": str(contracts_dir)})
    assert (s.retry_backoff_s, s.retry_backoff_max_s) == (5, 60)
    s = WorkerSettings.from_env(
        {
            "CONTRACTS_DIR": str(contracts_dir),
            "WORKER_RETRY_BACKOFF_S": "0",
            "WORKER_RETRY_BACKOFF_MAX_S": "120",
        }
    )
    assert (s.retry_backoff_s, s.retry_backoff_max_s) == (0, 120)


@pytest.mark.parametrize(
    "env",
    [
        {"WORKER_RETRY_BACKOFF_S": "-1"},
        {"WORKER_RETRY_BACKOFF_S": "61"},
        {"WORKER_RETRY_BACKOFF_S": "x"},
        {"WORKER_RETRY_BACKOFF_MAX_S": "0"},
        {"WORKER_RETRY_BACKOFF_MAX_S": "301"},
    ],
)
def test_retry_backoff_rejects_invalid(contracts_dir, env):
    with pytest.raises(ConfigError):
        WorkerSettings.from_env({"CONTRACTS_DIR": str(contracts_dir), **env})
