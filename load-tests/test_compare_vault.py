"""Test cho compare_vault.py bằng dữ liệu giả dựng tại chỗ (không phải số đo thật)."""

from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).with_name("compare_vault.py")
BASE_CONDITIONS = {
    "git_commit": "abc1234",
    "k6": "k6 v2.4.0",
    "host_cpus": "2",
    "minikube_node": "2 CPU, 8Gi",
    "worker_scaledobject_min_max": "1-1",
    "worker_resources": "{}",
    "backend_hpa_min_max": "1-4",
    "rate_limit_per_min": "10",
    "SUBMISSIONS": "150",
    "DURATION": "5m",
    "USERS": "20",
    "k6_exit": "0",
    "drain_exit": "0",
}


def make_run(root: Path, name: str, p95: dict[str, float], **overrides: str) -> Path:
    run = root / name
    run.mkdir()
    metrics = {key: {"p(95)": value} for key, value in p95.items()}
    (run / "summary.json").write_text(json.dumps({"metrics": metrics}), encoding="utf-8")
    cond = {**BASE_CONDITIONS, **overrides}
    (run / "conditions.txt").write_text("\n".join(f"{k}={v}" for k, v in cond.items()), encoding="utf-8")
    return run


def p95s(post: float, wait: float, e2e: float, grading: float) -> dict[str, float]:
    return {
        "http_req_duration{name:POST /submissions}": post,
        "cj_queue_wait": wait,
        "cj_end_to_end": e2e,
        "cj_grading_time": grading,
    }


def run_script(*args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run([sys.executable, str(SCRIPT), *args], capture_output=True, text=True, check=False)


class CompareVaultTest(unittest.TestCase):
    def test_paired_differences_and_medians(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            off = [make_run(root, "o1", p95s(100, 1000, 3000, 2000)), make_run(root, "o2", p95s(120, 1200, 3200, 2100))]
            vault = [make_run(root, "v1", p95s(110, 1000, 3000, 2000)), make_run(root, "v2", p95s(150, 1200, 3200, 2100))]
            result = run_script("--off", *map(str, off), "--vault", *map(str, vault))
            self.assertEqual(result.returncode, 0, result.stderr)
            post_row = next(line for line in result.stdout.splitlines() if line.startswith("| POST /submissions"))
            # cặp 1 chênh 10, cặp 2 chênh 30 -> trung vị 20 [10-30]
            self.assertIn("20.0 [10.0–30.0]", post_row)
            self.assertIn("110.0 [100.0–120.0]", post_row)

    def test_refuses_when_conditions_differ(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            off = make_run(root, "o1", p95s(1, 1, 1, 1))
            vault = make_run(root, "v1", p95s(1, 1, 1, 1), git_commit="zzz9999")
            result = run_script("--off", str(off), "--vault", str(vault))
            self.assertEqual(result.returncode, 1)
            self.assertIn("git_commit", result.stderr)

    def test_refuses_failed_k6_run(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            off = make_run(root, "o1", p95s(1, 1, 1, 1), k6_exit="99")
            vault = make_run(root, "v1", p95s(1, 1, 1, 1))
            result = run_script("--off", str(off), "--vault", str(vault))
            self.assertEqual(result.returncode, 1)
            self.assertIn("k6_exit=99", result.stderr)

    def test_unequal_group_sizes(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            a = make_run(root, "a", p95s(1, 1, 1, 1))
            b = make_run(root, "b", p95s(1, 1, 1, 1))
            self.assertEqual(run_script("--off", str(a), str(b), "--vault", str(a)).returncode, 2)

    def test_missing_metric_is_an_error_not_zero(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            incomplete = {"cj_queue_wait": 1.0}
            off = make_run(root, "o1", incomplete)
            vault = make_run(root, "v1", incomplete)
            result = run_script("--off", str(off), "--vault", str(vault))
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("không có p(95)", result.stderr)


if __name__ == "__main__":
    unittest.main()
