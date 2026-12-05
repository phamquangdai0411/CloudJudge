# infrastructure/ — Hạ tầng

| File/Thư mục | Nội dung | Trạng thái |
|---|---|---|
| `docker-compose.dev.yml` | PostgreSQL 17 + Redis 8 (ACL, AOF — dùng chung cấu hình với K8s) cho phát triển cục bộ, bind `127.0.0.1`, có healthcheck, giới hạn 512 MiB/dịch vụ | Đã có |
| `kubernetes/` | Kustomize: Namespace, StatefulSet (PostgreSQL, Redis), Deployment, Service, Ingress, ConfigMap, HPA, KEDA ScaledObject, NetworkPolicy; script dựng cụm & Secret | Đã có (trừ monitoring) — xem `kubernetes/README.md` |

## Docker Compose (dev)

```bash
cp .env.example .env    # điền POSTGRES_PASSWORD, REDIS_BACKEND/WORKER/KEDA_PASSWORD (openssl rand -hex 24)
npm run infra:up        # = docker compose -f infrastructure/docker-compose.dev.yml --env-file .env up -d
npm run infra:ps
npm run infra:down      # dừng (dữ liệu giữ trong volume); thêm `-v` để xoá volume
```

Compose sẽ báo lỗi ngay nếu thiếu `POSTGRES_PASSWORD` hoặc một trong các `REDIS_*_PASSWORD` — không có mật khẩu mặc định.

## Kubernetes (GĐ6)

```bash
infrastructure/kubernetes/scripts/setup-minikube.sh   # minikube + Calico + ingress + metrics-server + KEDA
infrastructure/kubernetes/scripts/deploy.sh           # build image, tạo Secret từ .env, apply manifest
```

Chi tiết, quyết định thiết kế và kết quả kiểm chứng: [`kubernetes/README.md`](kubernetes/README.md).
