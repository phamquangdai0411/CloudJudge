#!/usr/bin/env python3
"""So sánh hai nhóm lượt k6 `submit`: SOURCE_ENCRYPTION=off và SOURCE_ENCRYPTION=vault.

Chỉ đọc `summary.json` và `conditions.txt` mà `load-tests/run.sh` đã ghi; không tự tạo số đo.
Quy trình đo: docs/vault-overhead-measurement.md.

    python3 load-tests/compare_vault.py \
        --off  load-tests/results/<off-r1> load-tests/results/<off-r2> ... \
        --vault load-tests/results/<vault-r1> load-tests/results/<vault-r2> ...

Thứ tự thư mục trong mỗi nhóm là thứ tự vòng (vòng 1, vòng 2, ...): chênh lệch ghép cặp tính theo cùng vị trí.
Từ chối so sánh khi điều kiện đo khác nhau (commit, tài nguyên node, cấu hình scale, tham số tải) hoặc k6 thoát lỗi.
"""

from __future__ import annotations

import argparse
import json
import statistics
import sys
from pathlib import Path

# (tên hiển thị, khóa metric trong summary.json). Thời gian chấm (`cj_grading_time`) là đối chứng: chạy trong
# sandbox của Worker, không đi qua Vault, nên nếu nó đổi nhiều giữa hai nhóm thì máy đang nhiễu.
METRICS = [
    ("POST /submissions p95 (ms)", "http_req_duration{name:POST /submissions}"),
    ("Chờ hàng đợi p95 (ms)", "cj_queue_wait"),
    ("End-to-end p95 (ms)", "cj_end_to_end"),
    ("Thời gian chấm p95 (ms) — đối chứng", "cj_grading_time"),
]

# Các dòng trong conditions.txt phải giống hệt nhau giữa mọi lượt (không gồm run_id, thời điểm, mẫu hàng đợi)
MUST_MATCH = [
    "git_commit",
    "k6",
    "host_cpus",
    "minikube_node",
    "worker_scaledobject_min_max",
    "worker_resources",
    "backend_hpa_min_max",
    "rate_limit_per_min",
    "SUBMISSIONS",
    "DURATION",
    "USERS",
]


def read_conditions(run_dir: Path) -> dict[str, str]:
    result: dict[str, str] = {}
    for line in (run_dir / "conditions.txt").read_text(encoding="utf-8").splitlines():
        if "=" in line:
            key, _, value = line.partition("=")
            result[key.strip()] = value.strip()
    return result


def read_p95(run_dir: Path, metric: str) -> float:
    summary = json.loads((run_dir / "summary.json").read_text(encoding="utf-8"))
    try:
        return float(summary["metrics"][metric]["p(95)"])
    except KeyError as exc:  # thiếu metric: không điền 0, báo lỗi
        raise SystemExit(f"{run_dir}: summary.json không có p(95) của {metric}") from exc


def check_runs(groups: dict[str, list[Path]]) -> list[str]:
    problems: list[str] = []
    reference: dict[str, str] | None = None
    for name, dirs in groups.items():
        for run_dir in dirs:
            if not (run_dir / "summary.json").is_file() or not (run_dir / "conditions.txt").is_file():
                problems.append(f"{run_dir}: thiếu summary.json hoặc conditions.txt")
                continue
            cond = read_conditions(run_dir)
            if cond.get("k6_exit") != "0":
                problems.append(f"{run_dir}: k6_exit={cond.get('k6_exit')} (lượt không đạt ngưỡng k6, xem k6.log)")
            if cond.get("drain_exit", "0") != "0":
                problems.append(f"{run_dir}: drain_exit={cond.get('drain_exit')}")
            if reference is None:
                reference = cond
                continue
            for key in MUST_MATCH:
                if cond.get(key) != reference.get(key):
                    problems.append(f"{run_dir} ({name}): {key}={cond.get(key)!r} khác {reference.get(key)!r}")
    return problems


def fmt(value: float) -> str:
    return f"{value:,.1f}"


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--off", nargs="+", required=True, type=Path)
    parser.add_argument("--vault", nargs="+", required=True, type=Path)
    parser.add_argument("--allow-mismatch", action="store_true", help="vẫn in bảng khi điều kiện đo khác nhau")
    args = parser.parse_args(argv)

    if len(args.off) != len(args.vault):
        print("Số lượt của hai nhóm phải bằng nhau (ghép cặp theo vòng).", file=sys.stderr)
        return 2

    problems = check_runs({"off": args.off, "vault": args.vault})
    if problems:
        print("ĐIỀU KIỆN ĐO KHÔNG HỢP LỆ:", file=sys.stderr)
        for problem in problems:
            print(f"  - {problem}", file=sys.stderr)
        if not args.allow_mismatch:
            return 1

    n = len(args.off)
    print(f"Số vòng: {n} lượt mỗi nhóm. Mỗi ô là trung vị của {n} giá trị p95 theo lượt, kèm [min–max].\n")
    print("| Chỉ số | off | vault | Chênh lệch ghép cặp (vault − off), trung vị [min–max] |")
    print("|---|---|---|---|")
    for label, metric in METRICS:
        off = [read_p95(d, metric) for d in args.off]
        vault = [read_p95(d, metric) for d in args.vault]
        diffs = [v - o for o, v in zip(off, vault, strict=True)]

        def cell(values: list[float]) -> str:
            return f"{fmt(statistics.median(values))} [{fmt(min(values))}–{fmt(max(values))}]"

        print(f"| {label} | {cell(off)} | {cell(vault)} | {cell(diffs)} |")
    print(
        "\nChỉ là chênh lệch mô tả: không kiểm định thống kê, không suy ra quan hệ nhân quả. "
        "Nếu dòng đối chứng (thời gian chấm) đổi nhiều giữa hai nhóm thì máy đang nhiễu, đừng diễn giải các dòng còn lại."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
