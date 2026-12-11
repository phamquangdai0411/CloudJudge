"""Test cho summarize_run.py bằng dữ liệu giả (không phải số đo)."""

from __future__ import annotations

import csv
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import summarize_run  # noqa: E402

FIELDS = [
    "submission_id", "problem", "language", "status", "passed_count", "total_count", "max_time_ms",
    "max_memory_kb", "attempt", "worker_id", "created_at", "started_at", "finished_at",
    "queue_wait_ms", "grading_ms", "end_to_end_ms",
]


def row(i: int, created: str, finished: str, queue: str, grading: str, e2e: str, worker: str, status: str) -> dict:
    return {
        "submission_id": f"id-{i}", "problem": "sample-sum", "language": "python", "status": status,
        "passed_count": "", "total_count": "", "max_time_ms": "", "max_memory_kb": "", "attempt": "1",
        "worker_id": worker, "created_at": created, "started_at": created if finished else "",
        "finished_at": finished, "queue_wait_ms": queue, "grading_ms": grading, "end_to_end_ms": e2e,
    }


def write_run(root: Path, rows: list[dict]) -> Path:
    run = root / "run"
    run.mkdir()
    with (run / "submissions.csv").open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=FIELDS)
        writer.writeheader()
        writer.writerows(rows)
    return run


class PercentileTest(unittest.TestCase):
    def test_linear_interpolation_matches_percentile_cont(self) -> None:
        # percentile_cont(0.95) của 1..10 = 1 + 0.95 * 9 = 9.55
        self.assertAlmostEqual(summarize_run.percentile([float(v) for v in range(1, 11)], 0.95), 9.55)
        self.assertEqual(summarize_run.percentile([4.0], 0.95), 4.0)

    def test_empty_raises(self) -> None:
        with self.assertRaises(ValueError):
            summarize_run.percentile([], 0.5)


class SummarizeTest(unittest.TestCase):
    def test_counts_makespan_and_unfinished(self) -> None:
        rows = [
            row(1, "2026-12-11T10:00:00.000Z", "2026-12-11T10:00:02.000Z", "500", "1500", "2000", "w1", "accepted"),
            row(2, "2026-12-11T10:00:30.000Z", "2026-12-11T10:01:00.000Z", "1000", "29000", "30000", "w2",
                "time_limit_exceeded"),
            row(3, "2026-12-11T10:00:40.000Z", "", "", "", "", "", "queued"),
        ]
        result = dict(summarize_run.summarize(rows))
        self.assertEqual(result["Số bài nộp"], "3")
        self.assertEqual(result["Đã có kết quả cuối"], "2")
        self.assertEqual(result["Makespan (s)"], "60.0")
        self.assertEqual(result["Thông lượng (bài/phút)"], "2.0")
        self.assertEqual(result["Số Worker đã chấm"], "2")
        self.assertEqual(result["Theo trạng thái"], "accepted 1, queued 1, time_limit_exceeded 1")
        self.assertIn("p95 28.60", result["End-to-end (s)"])  # 2 + 0.95 * (30 - 2)

    def test_cli_prints_table(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            run = write_run(Path(tmp), [row(1, "2026-12-11T10:00:00.000Z", "2026-12-11T10:00:01.000Z", "100",
                                            "900", "1000", "w1", "accepted")])
            result = subprocess.run(  # noqa: S603 - chạy chính script trong repo
                [sys.executable, str(HERE / "summarize_run.py"), str(run)],
                capture_output=True, text=True, check=False,
            )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("| Số bài nộp | 1 |", result.stdout)

    def test_missing_csv_fails(self) -> None:
        with tempfile.TemporaryDirectory() as tmp, self.assertRaises(SystemExit):
            summarize_run.read_rows(Path(tmp))


if __name__ == "__main__":
    unittest.main()
