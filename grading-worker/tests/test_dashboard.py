"""Dashboard Grafana (monitoring/grafana/) chỉ dùng metric Worker có thật — tránh panel trống
khi đổi tên metric trong metrics.py."""

import json
import re
from pathlib import Path

import pytest
from prometheus_client import generate_latest

from cloudjudge_worker.metrics import WorkerMetrics

DASHBOARD = Path(__file__).resolve().parents[2] / "monitoring/grafana/cloudjudge-overview.json"
pytestmark = pytest.mark.skipif(not DASHBOARD.is_file(), reason="không có thư mục monitoring/")


def exprs(dashboard: dict) -> list[str]:
    return [t["expr"] for p in dashboard["panels"] for t in p.get("targets", [])]


def test_dashboard_is_valid_and_uses_prometheus_datasource():
    d = json.loads(DASHBOARD.read_text())
    assert d["uid"] == "cloudjudge-overview"
    assert exprs(d), "dashboard không có truy vấn nào"
    for p in d["panels"]:
        if p["type"] != "row":
            assert p["datasource"]["uid"] == "prometheus"


def test_dashboard_worker_metrics_exist():
    m = WorkerMetrics()
    m.queue_wait.observe(1)
    m.grading_duration.observe(1)
    exported = set(
        re.findall(r"^(cloudjudge_worker_\w+)", generate_latest(m.registry).decode(), re.M)
    )
    used = {
        name
        for e in exprs(json.loads(DASHBOARD.read_text()))
        for name in re.findall(r"cloudjudge_worker_\w+", e)
    }
    assert used, "dashboard phải có panel dùng metric Worker"
    assert used <= exported, f"metric không tồn tại: {sorted(used - exported)}"


def test_dashboard_json_matches_generator():
    """File JSON phải được sinh từ generate_dashboard.py, không sửa tay."""
    import runpy

    build = runpy.run_path(str(DASHBOARD.parent / "generate_dashboard.py"))["build"]
    assert json.loads(DASHBOARD.read_text()) == build()
