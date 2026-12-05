import pytest

from cloudjudge_worker import main as main_module
from cloudjudge_worker.config import ConfigError, WorkerSettings


def test_defaults(contracts_dir):
    s = WorkerSettings.from_env({"CONTRACTS_DIR": str(contracts_dir), "WORKER_ID": "w1"})
    assert s.worker_id == "w1"
    assert s.prefetch == 1
    assert s.execution_enabled is False


@pytest.mark.parametrize(
    "env",
    [
        {"WORKER_PREFETCH": "0"},
        {"WORKER_PREFETCH": "abc"},
        {"WORKER_EXECUTION_ENABLED": "maybe"},
        {"LOG_LEVEL": "loud"},
        {"CONTRACTS_DIR": "/nonexistent"},
    ],
)
def test_invalid_config(contracts_dir, env):
    with pytest.raises(ConfigError):
        WorkerSettings.from_env({"CONTRACTS_DIR": str(contracts_dir), **env})


def test_main_refuses_execution_without_sandbox(monkeypatch, contracts_dir):
    monkeypatch.setenv("CONTRACTS_DIR", str(contracts_dir))
    monkeypatch.setenv("WORKER_EXECUTION_ENABLED", "true")
    assert main_module.main() == 3


def test_main_skeleton_mode_starts(monkeypatch, contracts_dir):
    monkeypatch.setenv("CONTRACTS_DIR", str(contracts_dir))
    monkeypatch.setenv("WORKER_EXECUTION_ENABLED", "false")
    assert main_module.main() == 0
