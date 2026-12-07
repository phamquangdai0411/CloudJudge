import io
import json

import pytest

from cloudjudge_worker.runner import read_message


def test_runner_transport_preserves_contract_example(job_example):
    assert read_message(io.BytesIO(json.dumps(job_example).encode() + b"\n")) == job_example


@pytest.mark.parametrize("raw", [b"[]\n", b"{}", b"garbage\n"])
def test_runner_rejects_bad_transport(raw):
    with pytest.raises(ValueError):
        read_message(io.BytesIO(raw))


def test_runner_refuses_queue_credentials_before_sandbox_start(monkeypatch):
    from cloudjudge_worker.runner import serve

    monkeypatch.setenv("REDIS_URL", "synthetic-private-credential")
    with pytest.raises(RuntimeError, match="runner_received_forbidden_environment"):
        serve()
