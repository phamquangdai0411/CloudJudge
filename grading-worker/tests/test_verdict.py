import pytest

from cloudjudge_worker.verdict import CaseOutcome, summarize


def outcome(order, verdict, weight=1, time_ms=10, memory_kb=1000):
    return CaseOutcome(order, verdict, weight, time_ms, memory_kb)


def test_all_accepted():
    s = summarize([outcome(1, "accepted"), outcome(2, "accepted", time_ms=30, memory_kb=2048)])
    assert s.verdict == "accepted"
    assert s.score == 100
    assert (s.passed_count, s.total_count) == (2, 2)
    assert (s.max_time_ms, s.max_memory_kb) == (30, 2048)


def test_first_failure_by_order_decides_verdict():
    s = summarize(
        [
            outcome(3, "runtime_error"),
            outcome(1, "accepted"),
            outcome(2, "time_limit_exceeded"),
        ]
    )
    assert s.verdict == "time_limit_exceeded"
    assert s.passed_count == 1
    assert s.score == pytest.approx(33.33)


def test_weighted_score():
    s = summarize([outcome(1, "accepted", weight=3), outcome(2, "wrong_answer", weight=1)])
    assert s.score == 75


def test_zero_total_weight_falls_back_to_equal_weight():
    s = summarize([outcome(1, "accepted", weight=0), outcome(2, "wrong_answer", weight=0)])
    assert s.score == 50


def test_compile_error():
    s = summarize([outcome(1, "skipped"), outcome(2, "skipped")], compile_failed=True)
    assert s.verdict == "compile_error"
    assert s.score == 0
    assert s.total_count == 2


def test_skipped_after_failure_are_ignored():
    s = summarize([outcome(1, "wrong_answer"), outcome(2, "skipped", time_ms=None)])
    assert s.verdict == "wrong_answer"


def test_empty_is_system_error():
    assert summarize([]).verdict == "system_error"


def test_invalid_verdict_rejected():
    with pytest.raises(ValueError):
        CaseOutcome(1, "pending", 1)
