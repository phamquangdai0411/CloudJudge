import pytest

from cloudjudge_worker.contracts import ContractViolation, validate_job, validate_result


def test_job_example_is_valid(contracts_dir, job_example):
    validate_job(contracts_dir, job_example)


def test_result_example_is_valid(contracts_dir, result_example):
    validate_result(contracts_dir, result_example)


def test_started_event_is_valid(contracts_dir, result_example):
    started = {
        k: result_example[k]
        for k in (
            "schema_version",
            "job_id",
            "submission_id",
            "attempt",
            "worker_id",
            "emitted_at",
        )
    }
    started["event"] = "started"
    validate_result(contracts_dir, started)


def test_started_event_rejects_result_fields(contracts_dir, result_example):
    result_example["event"] = "started"
    with pytest.raises(ContractViolation):
        validate_result(contracts_dir, result_example)


@pytest.mark.parametrize(
    ("mutate", "expected_path"),
    [
        (lambda j: j.update(language="brainfuck"), "language"),
        (lambda j: j.update(job_id="not-a-uuid"), "job_id"),
        (lambda j: j["problem"]["limits"].update(time_limit_ms=60_000), "problem/limits"),
        (lambda j: j.update(test_cases=[]), "test_cases"),
        (lambda j: j.update(unexpected="x"), "(root)"),
        (lambda j: j.update(source_code=""), "source_code"),
    ],
)
def test_job_rejects_invalid_messages(contracts_dir, job_example, mutate, expected_path):
    mutate(job_example)
    with pytest.raises(ContractViolation) as info:
        validate_job(contracts_dir, job_example)
    assert any(err.startswith(expected_path) for err in info.value.errors), info.value.errors


def test_float_checker_requires_tolerance(contracts_dir, job_example):
    job_example["problem"]["checker"] = {"type": "float"}
    with pytest.raises(ContractViolation):
        validate_job(contracts_dir, job_example)
    job_example["problem"]["checker"]["float_tolerance"] = 1e-6
    validate_job(contracts_dir, job_example)


def test_result_rejects_unknown_verdict(contracts_dir, result_example):
    result_example["verdict"] = "pending"
    with pytest.raises(ContractViolation):
        validate_result(contracts_dir, result_example)
