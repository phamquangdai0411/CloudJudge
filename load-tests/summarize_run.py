#!/usr/bin/env python3
"""Tính bảng kết quả của một lượt k6 từ số liệu thô `submissions.csv` (do `load-tests/run.sh` xuất từ CSDL).

Mọi con số trong bảng kết quả của báo cáo lấy từ đây, không đọc từ biểu đồ:

    python3 load-tests/summarize_run.py load-tests/results/<run_id>

Phân vị tính bằng nội suy tuyến tính, giống `percentile_cont` của PostgreSQL trong `db-stats.txt`,
nên hai nguồn phải khớp nhau. Bài chưa có kết quả cuối (không có `finished_at`) được đếm riêng, không bị bỏ qua.
"""

from __future__ import annotations

import csv
import sys
from collections import Counter
from datetime import datetime
from pathlib import Path

DURATION_COLUMNS = [
    ("Chờ hàng đợi (s)", "queue_wait_ms"),
    ("Thời gian chấm (s)", "grading_ms"),
    ("End-to-end (s)", "end_to_end_ms"),
]


def percentile(values: list[float], q: float) -> float:
    """Phân vị q (0..1) bằng nội suy tuyến tính, như percentile_cont của PostgreSQL."""
    if not values:
        raise ValueError("không có giá trị")
    ordered = sorted(values)
    pos = q * (len(ordered) - 1)
    low = int(pos)
    high = min(low + 1, len(ordered) - 1)
    return ordered[low] + (ordered[high] - ordered[low]) * (pos - low)


def parse_time(value: str) -> datetime:
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def read_rows(run_dir: Path) -> list[dict[str, str]]:
    path = run_dir / "submissions.csv"
    if not path.is_file():
        raise SystemExit(f"{run_dir}: không có submissions.csv")
    with path.open(encoding="utf-8", newline="") as handle:
        return list(csv.DictReader(handle))


def summarize(rows: list[dict[str, str]]) -> list[tuple[str, str]]:
    if not rows:
        raise SystemExit("submissions.csv không có dòng nào")
    finished = [r for r in rows if r["finished_at"]]
    lines: list[tuple[str, str]] = [
        ("Số bài nộp", str(len(rows))),
        ("Đã có kết quả cuối", str(len(finished))),
    ]
    if finished:
        start = min(parse_time(r["created_at"]) for r in rows)
        end = max(parse_time(r["finished_at"]) for r in finished)
        makespan = (end - start).total_seconds()
        lines.append(("Makespan (s)", f"{makespan:.1f}"))
        if makespan > 0:
            lines.append(("Thông lượng (bài/phút)", f"{len(finished) * 60 / makespan:.1f}"))
    for label, column in DURATION_COLUMNS:
        values = [float(r[column]) / 1000 for r in rows if r[column]]
        if values:
            mean = sum(values) / len(values)
            p50, p95 = percentile(values, 0.5), percentile(values, 0.95)
            lines.append((label, f"TB {mean:.2f} · p50 {p50:.2f} · p95 {p95:.2f} · max {max(values):.2f}"))
    workers = {r["worker_id"] for r in rows if r["worker_id"]}
    lines.append(("Số Worker đã chấm", str(len(workers))))
    statuses = Counter(r["status"] for r in rows)
    lines.append(("Theo trạng thái", ", ".join(f"{k} {v}" for k, v in sorted(statuses.items()))))
    return lines


def main(argv: list[str]) -> int:
    if len(argv) != 1:
        print(__doc__, file=sys.stderr)
        return 2
    run_dir = Path(argv[0])
    print(f"Lượt: {run_dir.name} (nguồn: submissions.csv)\n")
    print("| Chỉ số | Giá trị |")
    print("|---|---|")
    for label, value in summarize(read_rows(run_dir)):
        print(f"| {label} | {value} |")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
