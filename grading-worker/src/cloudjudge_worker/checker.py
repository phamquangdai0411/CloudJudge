"""So sánh output của bài nộp với output mong đợi.

Ba kiểu checker (docs/worker-contract.md, mục 4.1):
  * exact — so từng dòng sau khi bỏ khoảng trắng cuối dòng và các dòng trống ở cuối;
            chuẩn hoá CRLF -> LF.
  * token — tách theo mọi khoảng trắng, so từng token.
  * float — như token; cặp token đều là số thực thì chấp nhận sai số tuyệt đối HOẶC tương đối
            không quá float_tolerance.
"""

from __future__ import annotations

import math

CHECKER_TYPES = frozenset({"exact", "token", "float"})


def _lines(text: str) -> list[str]:
    lines = [line.rstrip() for line in text.replace("\r\n", "\n").replace("\r", "\n").split("\n")]
    while lines and lines[-1] == "":
        lines.pop()
    return lines


def _parse_float(token: str) -> float | None:
    try:
        value = float(token)
    except ValueError:
        return None
    return None if math.isnan(value) else value


def _float_equal(expected: float, actual: float, tolerance: float) -> bool:
    if math.isinf(expected) or math.isinf(actual):
        return expected == actual
    diff = abs(expected - actual)
    return diff <= tolerance or diff <= tolerance * abs(expected)


def check(kind: str, expected: str, actual: str, tolerance: float | None = None) -> bool:
    """Trả về True nếu actual được chấp nhận là đúng so với expected."""
    if kind == "exact":
        return _lines(expected) == _lines(actual)

    exp_tokens = expected.split()
    act_tokens = actual.split()
    if kind == "token":
        return exp_tokens == act_tokens

    if kind == "float":
        if tolerance is None or tolerance < 0:
            raise ValueError("checker float cần float_tolerance >= 0")
        if len(exp_tokens) != len(act_tokens):
            return False
        for exp_tok, act_tok in zip(exp_tokens, act_tokens, strict=True):
            exp_num = _parse_float(exp_tok)
            act_num = _parse_float(act_tok)
            if exp_num is not None and act_num is not None:
                if not _float_equal(exp_num, act_num, tolerance):
                    return False
            elif exp_tok != act_tok:
                return False
        return True

    raise ValueError(f"checker không hỗ trợ: {kind}")
