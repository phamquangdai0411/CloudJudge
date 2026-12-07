import json
import logging

import pytest

from cloudjudge_worker.config import QueueKeys
from cloudjudge_worker.consumer import Consumer
from cloudjudge_worker.contracts import ContractViolation, validate_job

from .test_consumer import FakeRedis

CANARY = "CANARY_PRIVATE_DO_NOT_LOG"


@pytest.mark.parametrize("field", ["source_code", "input", "expected_output", "credential"])
def test_bad_payload_does_not_log_values(contracts_dir, job_example, caplog, field):
    if field == "source_code":
        job_example[field] = CANARY + "x" * 65536
    elif field in {"input", "expected_output"}:
        job_example["test_cases"][0][field] = {"token": CANARY}
    else:
        job_example[CANARY] = CANARY
    with pytest.raises(ContractViolation) as error:
        validate_job(contracts_dir, job_example)
    assert CANARY not in str(error.value)
    fake = FakeRedis()
    fake.lpush(QueueKeys().pending, json.dumps(job_example))
    with caplog.at_level(logging.WARNING):
        Consumer(fake, QueueKeys(), "safe-log-test", contracts_dir, lambda _: {}).poll_once(0)
    assert CANARY not in caplog.text


def test_unexpected_grader_exception_does_not_log_payload(contracts_dir, job_example, caplog):
    def fail(_job):
        raise RuntimeError(CANARY + " source input expected_output token credential")

    fake = FakeRedis()
    fake.lpush(QueueKeys().pending, json.dumps(job_example))
    with caplog.at_level(logging.ERROR):
        Consumer(fake, QueueKeys(), "safe-log-test", contracts_dir, fail).poll_once(0)
    assert "RuntimeError" in caplog.text
    assert CANARY not in caplog.text
