"""Sinh dashboard Grafana "CloudJudge — Tổng quan" (tiêu chí 6.4).

Sửa dashboard ở file này rồi chạy lại (không sửa tay file JSON):
    python3 monitoring/grafana/generate_dashboard.py > monitoring/grafana/cloudjudge-overview.json
Test grading-worker/tests/test_dashboard.py kiểm tra metric Worker dùng trong dashboard có tồn tại.
"""

from __future__ import annotations

import json
from typing import Any

DS = {"type": "prometheus", "uid": "prometheus"}
APP_NS = 'namespace=~"cloudjudge|cloudjudge-judge"'
ING = 'ingress="cloudjudge"'


def quantile(q: float, metric: str, window: str = "1m", by: str = "le", sel: str = "") -> str:
    """Phân vị từ histogram Prometheus (giá trị nội suy theo bucket)."""
    return f"histogram_quantile({q}, sum by ({by}) (rate({metric}_bucket{sel}[{window}])))"


def key(name: str) -> str:
    return f'redis_key_size{{key="cloudjudge:grading:{name}"}}'


class Builder:
    def __init__(self) -> None:
        self.panels: list[dict[str, Any]] = []
        self.y = 0

    def _id(self) -> int:
        return len(self.panels) + 1

    def row(self, title: str) -> None:
        self.panels.append(
            {
                "type": "row",
                "title": title,
                "id": self._id(),
                "collapsed": False,
                "gridPos": {"h": 1, "w": 24, "x": 0, "y": self.y},
            }
        )
        self.y += 1

    def stat(
        self, title: str, expr: str, x: int, w: int, unit: str = "short", desc: str = ""
    ) -> None:
        self.panels.append(
            {
                "type": "stat",
                "title": title,
                "description": desc,
                "id": self._id(),
                "datasource": DS,
                "gridPos": {"h": 4, "w": w, "x": x, "y": self.y},
                "fieldConfig": {"defaults": {"unit": unit}, "overrides": []},
                "options": {
                    "reduceOptions": {"calcs": ["lastNotNull"], "fields": "", "values": False},
                    "colorMode": "value",
                    "graphMode": "area",
                    "textMode": "auto",
                },
                "targets": [{"datasource": DS, "refId": "A", "expr": expr}],
            }
        )

    def ts(
        self,
        title: str,
        targets: list[tuple[str, str]],
        x: int,
        w: int,
        unit: str = "short",
        desc: str = "",
        stack: bool = False,
    ) -> None:
        self.panels.append(
            {
                "type": "timeseries",
                "title": title,
                "description": desc,
                "id": self._id(),
                "datasource": DS,
                "gridPos": {"h": 8, "w": w, "x": x, "y": self.y},
                "fieldConfig": {
                    "defaults": {
                        "unit": unit,
                        "min": 0,
                        "custom": {
                            "lineWidth": 2,
                            "fillOpacity": 10,
                            "showPoints": "never",
                            "stacking": {"mode": "normal" if stack else "none"},
                        },
                    },
                    "overrides": [],
                },
                "options": {
                    "legend": {"displayMode": "list", "placement": "bottom"},
                    "tooltip": {"mode": "multi", "sort": "desc"},
                },
                "targets": [
                    {"datasource": DS, "refId": chr(65 + i), "expr": e, "legendFormat": legend}
                    for i, (e, legend) in enumerate(targets)
                ],
            }
        )

    def next_line(self, h: int) -> None:
        self.y += h


def build() -> dict[str, Any]:
    b = Builder()
    workers = (
        "kube_deployment_status_replicas_available"
        '{namespace="cloudjudge-judge",deployment="grading-worker"}'
    )
    wait = "cloudjudge_worker_queue_wait_seconds"
    grading = "cloudjudge_worker_grading_duration_seconds"

    b.row("Tổng quan")
    b.stat("Job đang chờ", f"sum({key('pending')}) or vector(0)", 0, 6)
    b.stat("Job lỗi (dead)", f"sum({key('dead')}) or vector(0)", 6, 6)
    b.stat("Worker đang chạy", f"sum({workers}) or vector(0)", 12, 6)
    b.stat(
        "Queue Wait p95 (5 phút)",
        quantile(0.95, wait, "5m"),
        18,
        6,
        "s",
        "Từ created_at của job đến lúc Worker bắt đầu chấm",
    )
    b.next_line(4)

    b.row("Hàng đợi")
    b.ts(
        "Độ dài hàng đợi Redis",
        [
            (f"sum({key('pending')}) or vector(0)", "pending (chờ)"),
            (
                'sum(redis_key_size{key=~"cloudjudge:grading:processing:.*"}) or vector(0)',
                "processing (đang chấm)",
            ),
            (f"sum({key('dead')}) or vector(0)", "dead (lỗi)"),
        ],
        0,
        12,
        desc="redis_exporter, user Redis `metrics` chỉ đọc",
    )
    b.ts(
        "Queue Wait — thời gian chờ trước khi được chấm",
        [
            (
                quantile(0.5, wait),
                "p50",
            ),
            (
                quantile(0.95, wait),
                "p95",
            ),
        ],
        12,
        12,
        "s",
        "Từ created_at của job (Backend tạo) đến lúc Worker bắt đầu chấm. Ước lượng từ histogram "
        "(bucket 0,5..1800 s) nên là giá trị nội suy",
    )
    b.next_line(8)

    b.row("Auto-scaling")
    b.ts(
        "Worker (KEDA, theo hàng đợi)",
        [
            (
                'sum(kube_deployment_spec_replicas{namespace="cloudjudge-judge",deployment="grading-worker"})',
                "replicas mong muốn",
            ),
            (f"sum({workers}) or vector(0)", "replicas sẵn sàng"),
            (
                'count(redis_key_size{key=~"cloudjudge:grading:heartbeat:.*"}) or vector(0)',
                "Worker có heartbeat",
            ),
            ("sum(cloudjudge_worker_busy) or vector(0)", "Worker đang chấm"),
        ],
        0,
        12,
    )
    b.ts(
        "Backend (HPA, theo CPU)",
        [
            (
                'sum(kube_deployment_spec_replicas{namespace="cloudjudge",deployment="backend"})',
                "replicas mong muốn",
            ),
            (
                'sum(kube_deployment_status_replicas_available{namespace="cloudjudge",deployment="backend"})',
                "replicas sẵn sàng",
            ),
        ],
        12,
        12,
    )
    b.next_line(8)

    b.row("HTTP (Ingress NGINX)")
    b.ts(
        "Request rate theo service",
        [
            (
                f"sum by (service) (rate(nginx_ingress_controller_requests{{{ING}}}[1m]))",
                "{{service}}",
            )
        ],
        0,
        8,
        "reqps",
        "Mọi request vào cloudjudge.local đi qua Ingress",
    )
    b.ts(
        "Request rate theo mã trạng thái",
        [(f"sum by (status) (rate(nginx_ingress_controller_requests{{{ING}}}[1m]))", "{{status}}")],
        8,
        8,
        "reqps",
        stack=True,
    )
    b.ts(
        "Latency p95 theo service",
        [
            (
                quantile(
                    0.95,
                    "nginx_ingress_controller_request_duration_seconds",
                    by="le, service",
                    sel=f"{{{ING}}}",
                ),
                "p95 {{service}}",
            )
        ],
        16,
        8,
        "s",
        "Đo tại Ingress (gồm thời gian Backend/Frontend xử lý). Giá trị nội suy từ histogram",
    )
    b.next_line(8)

    b.row("HTTP Backend theo route (prom-client)")
    api = 'route!~"/health/.*|/metrics"'
    b.ts(
        "Request rate theo route",
        [
            (
                f"sum by (method, route) (rate(cloudjudge_http_requests_total{{{api}}}[1m]))",
                "{{method}} {{route}}",
            )
        ],
        0,
        8,
        "reqps",
        "Đo trong Backend (/metrics, PodMonitor backend); bỏ health probe",
    )
    b.ts(
        "Latency p95 theo route",
        [
            (
                quantile(
                    0.95,
                    "cloudjudge_http_request_duration_seconds",
                    window="5m",
                    by="le, method, route",
                    sel=f"{{{api}}}",
                ),
                "p95 {{method}} {{route}}",
            )
        ],
        8,
        8,
        "s",
        "Thời gian Backend xử lý (không gồm Ingress). Giá trị nội suy từ histogram, cửa sổ 5 phút",
    )
    b.ts(
        "Lỗi 5xx theo route",
        [
            (
                (
                    "sum by (route, status) "
                    '(rate(cloudjudge_http_requests_total{status=~"5.."}[1m]))'
                ),
                "{{status}} {{route}}",
            )
        ],
        16,
        8,
        "reqps",
        "503 khi PostgreSQL hoặc Vault không sẵn sàng",
        stack=True,
    )
    b.next_line(8)

    b.row("Chấm bài")
    b.ts(
        "Thông lượng chấm (job/phút) theo verdict",
        [("sum by (verdict) (rate(cloudjudge_worker_jobs_total[1m])) * 60", "{{verdict}}")],
        0,
        12,
        stack=True,
    )
    b.ts(
        "Thời gian chấm một job",
        [
            (
                quantile(0.5, grading),
                "p50",
            ),
            (
                quantile(0.95, grading),
                "p95",
            ),
        ],
        12,
        12,
        "s",
        "Biên dịch + chạy mọi test trong sandbox",
    )
    b.next_line(8)

    b.ts(
        "End-to-end (job creation -> completed delivery)",
        [(quantile(0.5, "cloudjudge_worker_end_to_end_seconds"), "p50"),
         (quantile(0.95, "cloudjudge_worker_end_to_end_seconds"), "p95")],
        0, 24, "s",
        "Includes queue/retries; duplicate deliveries may count twice. Exact per-submission latency comes from DB.",
    )
    b.next_line(8)

    b.row("Tài nguyên")
    cpu = f'container_cpu_usage_seconds_total{{{APP_NS},container!="",container!="POD"}}'
    mem = f'container_memory_working_set_bytes{{{APP_NS},container!="",container!="POD"}}'
    b.ts("CPU theo Pod", [(f"sum by (pod) (rate({cpu}[1m]))", "{{pod}}")], 0, 8, "cores")
    b.ts("RAM theo Pod", [(f"sum by (pod) ({mem})", "{{pod}}")], 8, 8, "bytes")
    b.ts(
        "CPU node (toàn máy)",
        [('1 - avg(rate(node_cpu_seconds_total{mode="idle"}[1m]))', "đang dùng")],
        16,
        8,
        "percentunit",
    )
    b.next_line(8)

    return {
        "title": "CloudJudge — Tổng quan",
        "uid": "cloudjudge-overview",
        "editable": True,
        "schemaVersion": 39,
        "version": 1,
        "refresh": "5s",
        "tags": ["cloudjudge"],
        "time": {"from": "now-30m", "to": "now"},
        "timezone": "browser",
        "templating": {"list": []},
        "annotations": {"list": []},
        "panels": b.panels,
    }


if __name__ == "__main__":
    print(json.dumps(build(), ensure_ascii=False, indent=2))
