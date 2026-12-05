# monitoring/ — Prometheus & Grafana (Giai đoạn 6)

Chưa hiện thực. Kế hoạch:

| Nguồn metrics | Cách thu thập | Chỉ số chính |
|---|---|---|
| Backend | `prom-client`, endpoint `/metrics` nội bộ | request rate, latency p50/p95/p99 theo route, tỉ lệ lỗi 5xx, số submission theo trạng thái |
| Redis | `redis_exporter` (cổng 9121) | độ dài `pending`/`results`/`dead`, số kết nối, bộ nhớ |
| Worker | `prometheus_client` (Python) | số job đã chấm, thời gian chấm, phân bố verdict, lỗi sandbox |
| Kubernetes | kube-state-metrics, metrics-server | số replicas (HPA/KEDA), CPU/RAM Pod |

Dự kiến thư mục:

```
monitoring/
├── prometheus/   # ServiceMonitor, rules cảnh báo
└── grafana/      # dashboard JSON (CloudJudge Overview, Grading Pipeline)
```
