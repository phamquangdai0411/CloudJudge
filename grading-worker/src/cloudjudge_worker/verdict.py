"""Tổng hợp kết quả từng test case thành kết quả cuối của bài nộp.

Quy tắc (xem docs/worker-contract.md, mục "Quy tắc tổng hợp kết quả"):
  * Lỗi biên dịch  -> compile_error, điểm 0.
  * Tất cả test accepted -> accepted.
  * Ngược lại -> verdict của test đầu tiên (theo order) không accepted và không skipped.
  * Điểm = tổng weight test accepted / tổng weight * 100 (làm tròn 2 chữ số).
    Nếu tổng weight = 0 thì mọi test có trọng số bằng nhau.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

TEST_VERDICTS = frozenset(
    {
        "accepted",
        "wrong_answer",
        "time_limit_exceeded",
        "memory_limit_exceeded",
        "output_limit_exceeded",
        "runtime_error",
        "skipped",
    }
)


@dataclass(frozen=True, slots=True)
class CaseOutcome:
    order: int
    verdict: str
    weight: int
    time_ms: int | None = None
    memory_kb: int | None = None

    def __post_init__(self) -> None:
        if self.verdict not in TEST_VERDICTS:
            raise ValueError(f"verdict test không hợp lệ: {self.verdict}")
        if self.weight < 0:
            raise ValueError("weight phải >= 0")


@dataclass(frozen=True, slots=True)
class Summary:
    verdict: str
    score: float
    passed_count: int
    total_count: int
    max_time_ms: int | None
    max_memory_kb: int | None


def summarize(outcomes: Sequence[CaseOutcome], *, compile_failed: bool = False) -> Summary:
    total = len(outcomes)
    if compile_failed:
        return Summary("compile_error", 0.0, 0, total, None, None)
    if total == 0:
        return Summary("system_error", 0.0, 0, 0, None, None)

    ordered = sorted(outcomes, key=lambda o: o.order)
    passed = [o for o in ordered if o.verdict == "accepted"]

    total_weight = sum(o.weight for o in ordered)
    if total_weight == 0:
        score = len(passed) / total * 100
    else:
        score = sum(o.weight for o in passed) / total_weight * 100

    first_failure = next(
        (o for o in ordered if o.verdict not in {"accepted", "skipped"}),
        None,
    )
    if first_failure is not None:
        verdict = first_failure.verdict
    elif len(passed) == total:
        verdict = "accepted"
    else:
        # Chỉ còn test bị skipped mà không có lỗi nào -> trạng thái bất thường
        verdict = "system_error"

    times = [o.time_ms for o in ordered if o.time_ms is not None]
    mems = [o.memory_kb for o in ordered if o.memory_kb is not None]

    return Summary(
        verdict=verdict,
        score=round(score, 2),
        passed_count=len(passed),
        total_count=total,
        max_time_ms=max(times) if times else None,
        max_memory_kb=max(mems) if mems else None,
    )
