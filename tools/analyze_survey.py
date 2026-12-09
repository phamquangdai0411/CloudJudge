#!/usr/bin/env python3
"""Tổng hợp phản hồi khảo sát CloudJudge từ CSV (docs/survey-design.md, mục 5).

Chỉ mô tả: số phản hồi, điểm SUS (trung vị, tứ phân vị, min-max), bảng đếm theo từng mức cho câu Likert, câu mở nguyên văn.
Không kiểm định thống kê, không tính trung bình của thang thứ tự. Thiếu hoặc sai dữ liệu thì báo rõ, không tự điền.
"""

from __future__ import annotations

import argparse
import csv
import statistics
import sys
from pathlib import Path

SUS_COLUMNS = [f"q{i}" for i in range(1, 11)]
STUDENT_LIKERT = [f"q{i}" for i in range(11, 15)]
LECTURER_LIKERT = ["l1", "l2", "l3"]
LEVELS = range(1, 6)


class SurveyDataError(ValueError):
    """Dữ liệu không hợp lệ (giá trị ngoài 1–5, thiếu cột)."""


def parse_level(raw: str, column: str, line: int) -> int | None:
    text = raw.strip()
    if not text:
        return None
    try:
        value = int(text)
    except ValueError:
        raise SurveyDataError(f"dòng {line}, cột {column}: '{text}' không phải số nguyên 1–5") from None
    if value not in LEVELS:
        raise SurveyDataError(f"dòng {line}, cột {column}: {value} ngoài khoảng 1–5")
    return value


def sus_score(answers: list[int]) -> float:
    """Điểm SUS 0–100 từ 10 đáp án (câu lẻ: đáp án − 1; câu chẵn: 5 − đáp án; tổng × 2,5)."""
    if len(answers) != 10:
        raise SurveyDataError("SUS cần đúng 10 đáp án")
    total = sum((a - 1) if index % 2 == 0 else (5 - a) for index, a in enumerate(answers))
    return total * 2.5


def read_rows(path: Path, required: list[str]) -> list[dict[str, str]]:
    with path.open(newline="", encoding="utf-8-sig") as handle:
        reader = csv.DictReader(handle)
        missing = [c for c in required if c not in (reader.fieldnames or [])]
        if missing:
            raise SurveyDataError(f"thiếu cột: {', '.join(missing)}")
        return list(reader)


def quartiles(values: list[float]) -> tuple[float, float] | None:
    if len(values) < 4:
        return None
    q1, _, q3 = statistics.quantiles(values, n=4, method="inclusive")
    return q1, q3


def fmt(x: float) -> str:
    return f"{x:.1f}".replace(".", ",")


def sus_section(rows: list[dict[str, str]]) -> tuple[list[str], list[float]]:
    scores: list[float] = []
    excluded = 0
    for number, row in enumerate(rows, start=2):
        answers = [parse_level(row.get(c, ""), c, number) for c in SUS_COLUMNS]
        if any(a is None for a in answers):
            excluded += 1
            continue
        scores.append(sus_score([a for a in answers if a is not None]))
    lines = ["## Điểm SUS (0–100)", ""]
    lines.append(f"- Số phiếu: {len(rows)}; dùng được: {len(scores)}; loại vì bỏ trống câu SUS: {excluded}")
    if not scores:
        lines.append("- Chưa có phiếu đủ 10 câu: không tính điểm.")
        return lines, scores
    lines.append(f"- Trung vị: {fmt(statistics.median(scores))}; min–max: {fmt(min(scores))}–{fmt(max(scores))}")
    iqr = quartiles(scores)
    lines.append(
        f"- Tứ phân vị (Q1–Q3): {fmt(iqr[0])}–{fmt(iqr[1])}" if iqr else "- Tứ phân vị: không tính (dưới 4 phiếu)"
    )
    lines.append("- Bản dịch SUS chưa kiểm định; mẫu thuận tiện, không đại diện. Không gán nhãn tốt/xấu theo ngưỡng ngoài.")
    return lines, scores


def likert_section(rows: list[dict[str, str]], columns: list[str], title: str) -> list[str]:
    lines = ["", f"## {title}", "", "| Câu | 1 | 2 | 3 | 4 | 5 | Bỏ trống | Trung vị |", "|---|---:|---:|---:|---:|---:|---:|---:|"]
    for column in columns:
        values: list[int] = []
        blank = 0
        for number, row in enumerate(rows, start=2):
            level = parse_level(row.get(column, ""), column, number)
            if level is None:
                blank += 1
            else:
                values.append(level)
        counts = [values.count(level) for level in LEVELS]
        median = fmt(statistics.median(values)) if values else "—"
        lines.append(f"| {column} | " + " | ".join(str(c) for c in counts) + f" | {blank} | {median} |")
    return lines


def open_section(rows: list[dict[str, str]], columns: list[str]) -> list[str]:
    lines = ["", "## Câu mở (nguyên văn, để nhóm chủ đề thủ công)"]
    for column in columns:
        answers = [row.get(column, "").strip() for row in rows if row.get(column, "").strip()]
        lines += ["", f"### {column}: {len(answers)} phản hồi", ""]
        lines += [f"- {answer}" for answer in answers]
    return lines


def analyze_student(path: Path) -> str:
    rows = read_rows(path, SUS_COLUMNS + STUDENT_LIKERT)
    lines, _ = sus_section(rows)
    lines += likert_section(rows, STUDENT_LIKERT, "Kết quả chấm và thời gian chờ (câu 11–14)")
    lines += open_section(rows, [c for c in ("open_like", "open_dislike", "open_want") if rows and c in rows[0]])
    return "\n".join(lines) + "\n"


def analyze_lecturer(path: Path) -> str:
    rows = read_rows(path, LECTURER_LIKERT)
    lines = [f"- Số phiếu giảng viên: {len(rows)}"]
    lines += likert_section(rows, LECTURER_LIKERT, "Giảng viên (L1–L3)")
    lines += open_section(rows, [c for c in ("open_improve",) if rows and c in rows[0]])
    return "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("csv", type=Path, help="tệp CSV phản hồi (xem survey/responses-template.csv)")
    parser.add_argument("--lecturer", action="store_true", help="CSV là phiếu giảng viên (cột l1, l2, l3, open_improve)")
    args = parser.parse_args(argv)
    try:
        report = analyze_lecturer(args.csv) if args.lecturer else analyze_student(args.csv)
    except (SurveyDataError, OSError) as error:
        print(f"Lỗi: {error}", file=sys.stderr)
        return 1
    sys.stdout.write(report)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
