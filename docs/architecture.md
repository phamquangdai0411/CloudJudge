# Kiến trúc hệ thống CloudJudge

> Cập nhật bản khắc phục08/12/2026: xem [bàn giao](remediation-handover.md) và
> [bằng chứng](../audit/REMEDIATION_VI.md). Các số đo/ADR05–06/12 giữ làm lịch sử; không thay nghiệm thu mới.

## 1. Mục tiêu kiến trúc

| Mục tiêu | Cách đạt được |
|---|---|
| **An toàn** khi chạy mã không đáng tin cậy | Chỉ Worker được chạm vào mã người dùng, chạy trong sandbox Isolate bên trong Pod gVisor (2 lớp cô lập, ADR-04); Backend không bao giờ thực thi mã. |
| **Mở rộng theo tải** | Tách nhận bài (API) và chấm bài (Worker) qua hàng đợi Redis; Worker scale theo độ dài hàng đợi (KEDA), API scale theo CPU (HPA). |
| **Phục hồi bài nộp** | PostgreSQL/outbox là nguồn đối soát; Redis AOF everysec có thể mất đuôi chưa fsync; ACK sau completed/DB commit, reaper và operator replay. Delivery ít nhất một lần, cần backup; không cam kết RPO0. |
| **Quan sát được** | Prometheus thu thập metrics (Ingress, Redis, Worker; Backend route metrics chưa có), Grafana dashboard, log JSON có `request_id`. |
| **Dễ triển khai lại** | Mọi thành phần đóng gói Docker, khai báo bằng manifest Kubernetes, CI/CD GitHub Actions. |

## 2. Tổng quan thành phần

```mermaid
flowchart LR
    subgraph Client["Trình duyệt"]
        FE["Frontend SPA<br/>React + TS + Vite<br/>Monaco Editor"]
    end

    subgraph K8s["Kubernetes cluster"]
        ING["Ingress<br/>(NGINX)"]
        subgraph App["Namespace: cloudjudge"]
            API["Backend API<br/>Express + TS<br/>(HPA theo CPU)"]
            RELAY["Outbox relay<br/>(trong Backend)"]
            CONS["Result consumer<br/>(trong Backend)"]
        end
        subgraph Data["Stateful"]
            PG[("PostgreSQL")]
            MQ[["Redis<br/>pending / processing / results / dead"]]
        end
        subgraph Judge["Namespace: cloudjudge-judge<br/>(node pool riêng, NetworkPolicy chặn egress)"]
            W1["Queue worker + runner 1<br/>Python + Isolate/gVisor"]
            W2["Pod worker + runner N<br/>(fixed/HPA/KEDA)"]
        end
        subgraph Obs["Namespace: monitoring"]
            PROM["Prometheus"]
            GRAF["Grafana"]
        end
    end

    FE -- "HTTPS /api/v1" --> ING --> API
    API -- "SQL" --> PG
    RELAY -- "đọc outbox" --> PG
    RELAY -- "LPUSH job" --> MQ
    MQ -- "BLMOVE job" --> W1 & W2
    W1 & W2 -- "LPUSH kết quả" --> MQ
    MQ -- "đọc kết quả" --> CONS
    CONS -- "cập nhật submission" --> PG
    PROM -. "scrape /metrics" .-> API & MQ & W1 & W2
    GRAF -. "query" .-> PROM
```

| Thành phần | Công nghệ | Trách nhiệm | Trạng thái |
|---|---|---|---|
| Frontend | React 19, TypeScript 5.9, Vite 8, Tailwind 4 | Giao diện 3 vai trò, editor, theo dõi trạng thái chấm | **[Đã có]** khung + health card |
| Backend API | Node 24, Express 5, TypeScript 5.9, zod, pino | REST API, xác thực JWT, phân quyền, ghi submission, outbox, consumer kết quả | **[Đã có]** health/auth/problems/submissions/outbox/results; xem docs/api.md |
| PostgreSQL | 17 | Nguồn sự thật: người dùng, lớp, đề, test, bài nộp, kết quả | **[Đã có]** schema `001_init.sql` |
| Redis | 8.x | Hàng đợi job/kết quả (list + `BLMOVE`), danh sách lỗi `dead`, ACL theo thành phần, AOF | **[Đã có]** Compose + K8s (ACL, AOF, KEDA đã kiểm chứng); tên khóa đã chốt trong worker-contract.md/schema1.0 |
| Grading Worker | Python 3.13, jsonschema, Isolate | Nhận job, biên dịch, chạy test trong sandbox, so sánh output, gửi kết quả | **[Đã có]** consumer Redis, sandbox Isolate trong gVisor, checker, bộ test tấn công (GĐ3) |
| Monitoring | kube-prometheus-stack (Prometheus, Grafana), redis_exporter | Metrics, dashboard (cảnh báo: chưa làm) | **[Đã có]** dashboard 6.4 — `monitoring/README.md` |
| Hạ tầng | Docker, Kubernetes (minikube), HPA, KEDA, gVisor, cert-manager, OPA Gatekeeper, HashiCorp Vault | Triển khai, tự mở rộng, cô lập Worker, TLS, luật Pod, mã hoá mã nguồn | **[Đã có]** manifest + HPA/KEDA/NetworkPolicy, TLS ở Ingress, Gatekeeper, Vault Transit trên minikube (xem `infrastructure/kubernetes/README.md`); Backend gọi Vault **[Thiết kế — GĐ4]** |

## 3. Luồng nộp bài và chấm bài

```mermaid
sequenceDiagram
    autonumber
    actor SV as Sinh viên
    participant FE as Frontend
    participant API as Backend API
    participant DB as PostgreSQL
    participant R as Outbox relay
    participant MQ as Redis
    participant W as Grading Worker
    participant SB as Sandbox (Isolate)

    SV->>FE: Viết mã, bấm "Nộp bài"
    FE->>API: POST /api/v1/submissions (JWT)
    API->>API: Validate (ngôn ngữ, kích thước, rate limit)
    API->>DB: Transaction: INSERT submissions (queued) + INSERT outbox_events
    API-->>FE: 202 Accepted {submissionId, status: queued}
    R->>DB: SELECT outbox chưa publish (FOR UPDATE SKIP LOCKED)
    R->>MQ: LPUSH GradingJob vào pending
    R->>DB: UPDATE outbox SET published_at = now()
    MQ->>W: BLMOVE pending → processing:<worker_id>
    W->>W: Validate theo grading-job.schema.json
    W->>MQ: GradingEvent{event: started}
    MQ->>API: consumer → UPDATE submissions SET status=running
    W->>SB: Biên dịch (giới hạn thời gian/bộ nhớ)
    loop Mỗi test case
        W->>SB: Chạy với input, đo thời gian/bộ nhớ
        SB-->>W: exit code, time, memory, output
        W->>W: So sánh output (exact/token/float)
    end
    W->>MQ: GradingEvent{event: completed, verdict, score, test_results}
    W->>MQ: LREM job khỏi processing
    MQ->>API: consumer nhận kết quả
    API->>DB: UPDATE submissions + INSERT submission_test_results (idempotent)
    FE->>API: GET /api/v1/submissions/{id} (polling 1s, sau này SSE)
    API-->>FE: Kết quả, điểm, thời gian, bộ nhớ
```

**Xử lý lỗi**

- Worker chết giữa chừng → job còn trong `processing:<worker_id>` được trả về `pending`; `attempts` tăng; sau 3 lần → `dead`, Backend đánh dấu `system_error`.
- Message sai hợp đồng → Worker chuyển thẳng sang `dead` (không thử lại), ghi log cảnh báo.
- Kết quả nhận trùng → Backend bỏ qua nếu submission đã ở trạng thái kết thúc (idempotent theo `submission_id` + `attempt`).
- Relay publish lỗi → outbox vẫn còn `published_at IS NULL`, lần quét sau publish lại.

## 4. Kiến trúc triển khai trên Kubernetes (Giai đoạn 6)

```mermaid
flowchart TB
    U((Người dùng)) --> ING[Ingress NGINX]
    subgraph ns1["namespace: cloudjudge"]
        ING --> FE_SVC[Service frontend] --> FE_DEP["Deployment frontend<br/>(nginx static, 1 replica)"]
        ING --> API_SVC[Service backend] --> API_DEP["Deployment backend<br/>1–4 replicas"]
        HPA["HPA<br/>CPU 70%"] -. scale .-> API_DEP
        PG_SS[("StatefulSet postgres<br/>PVC")]
        MQ_SS[["StatefulSet redis<br/>AOF + PVC"]]
        API_DEP --> PG_SS
        API_DEP --> MQ_SS
    end
    subgraph ns2["namespace: cloudjudge-judge"]
        W_DEP["Deployment grading-worker<br/>fixed1 hoặc min1/max2<br/>nodeSelector: cloudjudge.io/judge=true"]
        KEDA["KEDA pending-only hoặc HPA CPU<br/>chỉ một controller worker"] -. scale .-> W_DEP
        NP["NetworkPolicy:<br/>chỉ cho phép tới Redis + API"]
    end
    W_DEP --> MQ_SS
    W_DEP --> API_SVC
    KEDA -. "đọc độ dài queue" .-> MQ_SS
    subgraph ns3["namespace: monitoring"]
        PROM[Prometheus] --> GRAF[Grafana]
    end
    PROM -. scrape .-> ING & W_DEP & MQ_SS
```

- **Backend**: HPA theo CPU vì tải API chủ yếu là I/O + JSON, tăng tuyến tính theo số request.
- **Worker bản nghiên cứu**: fixed1, HPA Pod CPU70% hoặc KEDA pending-only (mục tiêu5job/worker), min1/max2, cùng resources. Runner cùng Pod nên CPU HPA gồm tải chấm. Mode minikube cũ0–5/pending+inflight không là mode nghiên cứu mới.
- **Môi trường thực hành**: minikube trên Codespaces (2 vCPU, 7.8 GiB RAM) — đủ cho demo với 1 node; giới hạn tài nguyên mỗi Pod được đặt nhỏ (xem `docs/environment.md`).

## 5. Quyết định kiến trúc (ADR tóm tắt)

| # | Quyết định | Lý do | Phương án đã cân nhắc |
|---|---|---|---|
| ADR-01 | Monorepo, npm workspaces cho FE/BE, Python worker độc lập | Một nơi review/CI; chia sẻ `contracts/` | Nhiều repo — khó đồng bộ hợp đồng |
| ADR-02 | Hàng đợi Redis (list + `BLMOVE`, reliable queue) thay vì gọi HTTP trực tiếp tới Worker | Thống nhất với thuyết minh đề cương; hấp thụ đột biến tải; KEDA Redis Lists scaler sẵn có; nhẹ (đo 2026-12-05 lúc rảnh: 2m CPU, 3 MiB RAM theo `kubectl top`) cho cụm 2 vCPU; ACL giới hạn từng thành phần. Đánh đổi: ack/retry/dead-letter tự cài đặt ở ứng dụng (xem `docs/worker-contract.md`) | RabbitMQ (ack/DLQ sẵn có, đã thử nghiệm 2026-12-05 nhưng lệch đề cương); Kafka (quá nặng cho quy mô đồ án) |
| ADR-03 | Worker viết bằng Python | Thư viện xử lý tiến trình/so sánh output gọn; gọi CLI `isolate` dễ; tách biệt runtime với Backend | Node.js (dùng chung ngôn ngữ nhưng xử lý tiến trình con kém tường minh hơn) |
| ADR-04 | Isolate (chế độ không cgroup) chạy **bên trong Pod gVisor** — 2 lớp cô lập (2026-12-05) | gVisor chỉ giả lập cgroup v1 nên Isolate dùng rlimit; box trên tmpfs; Pod privileged + root nhưng chỉ trong kernel giả của gVisor; MLE xác định bằng `max-rss`. Đổi lại overhead ~50–70 ms/lần chạy (runc ~7–11 ms) | Isolate cgroup v2 trên runc (Pod privileged thật = gần root node), gVisor không Isolate — xem `research/spike-gvisor-isolate.md` |
| ADR-05 | Transactional Outbox | Tránh trường hợp ghi DB thành công nhưng publish thất bại (hoặc ngược lại) | Publish trực tiếp sau commit — có thể mất job khi crash |
| ADR-06 | Hợp đồng message bằng JSON Schema trong `contracts/` | Ngôn ngữ trung lập, kiểm tra ở cả 2 phía, có `schema_version` | Protobuf — cần codegen, khó đọc khi debug |
| ADR-07 | TypeScript 5.9 thay vì 7.x | `typescript-eslint` hiện chỉ hỗ trợ `typescript <6.1.0`; TS 7 (bản native) còn mới | TS 7.0.2 |
| ADR-08 | Lint bằng oxlint | Template Vite 8 dùng sẵn; nhanh; không ràng buộc phiên bản TypeScript | ESLint + typescript-eslint |
| ADR-09 (08/12) | Queue worker non-root và runner không credential cùng Pod gVisor, RPC Unix socket | Tách Redis secret khỏi runner; CPU HPA gồm runner. IPC cần gVisor mount hints. Runtime cj-run seccomp cấm tạo process; compiler vẫn Isolate riêng. RAM có headroom/maxRSS, chưa hard cgroup per-test; xem bàn giao | Tách Pod runner cần job scheduling và accounting CPU khác; chưa triển khai trong bản này |

## 6. Mô hình bảo mật

| Mối đe doạ | Biện pháp |
|---|---|
| Mã người dùng thoát sandbox, đọc file hệ thống, gọi mạng | Isolate: mount namespace + chroot tối thiểu, network namespace rỗng, giới hạn tiến trình, rlimit CPU/bộ nhớ/file; lớp 2 là gVisor (kernel giả, syscall không chạm kernel node); bản08/12 đã chạy14kiểm tra hữu hạn trong `grading-worker/tests/test_security.py` (6ca khác không chạy); NetworkPolicy chặn egress trừ DNS, Redis và Backend API; Pod không mount ServiceAccount token |
| Fork bomb, ghi file khổng lồ, output vô hạn | Giới hạn số tiến trình, quota đĩa (`--fsize`), `output_limit_kb`, wall-time limit |
| Lộ secret | Secret chỉ qua biến môi trường / Kubernetes Secret; `.env` bị `.gitignore`; log pino redact `authorization`, `cookie`, `password`, `token` |
| Lộ mã nguồn bài nộp khi CSDL/bản sao lưu bị lộ | **Thiết kế chưa tích hợp**: DB hiện còn source_code bản rõ. Vault Transit (`aes256-gcm96`, khóa không xuất được, tự xoay 90 ngày): CSDL chỉ lưu bản mã; chỉ ServiceAccount Backend (token audience `vault`, TLS, NetworkPolicy) được mã hoá/giải mã; audit log không chứa bản rõ. Worker không giữ token Vault (chạy mã không tin cậy) — mã nguồn ở dạng rõ trong Redis lúc chờ chấm (Redis có ACL). Backend tích hợp ở GĐ4 |
| Nghe lén / sửa dữ liệu trên đường truyền | TLS ở Ingress (cert-manager, CA nội bộ của cụm; HTTP → HTTPS 308). Trong cụm: lưu lượng giữa Pod chưa mã hoá (mTLS ngoài phạm vi), giới hạn bằng NetworkPolicy |
| Tấn công API | helmet, CORS whitelist, giới hạn body 256 KB, rate limit nộp bài (GĐ2), JWT ngắn hạn, mật khẩu băm argon2id/bcrypt |
| Leo thang quyền | Phân quyền theo role ở middleware + kiểm tra quyền sở hữu tài nguyên; container chạy user non-root (Backend uid 1000). Ngoại lệ: chỉ container runner chạy root + privileged **bên trong gVisor** vì Isolate cần; queue worker UID10001/dropALL (namespace `cloudjudge-judge` PSA `privileged`). OPA Gatekeeper chặn ngay ở `kubectl apply`: Pod trong `cloudjudge-judge` phải có `runtimeClassName: gvisor`, container root chỉ được phép trong gVisor, mọi container phải có `limits.memory` (`infrastructure/kubernetes/policies/`). Webhook `failurePolicy: Ignore` — khi Gatekeeper ngừng thì luật tạm không được kiểm tra (đánh đổi trên cụm 1 node) |
| Message giả mạo/hỏng | Redis ACL: tắt user `default`, mỗi thành phần một user chỉ được dùng đúng lệnh/khóa cần thiết; validate JSON Schema ở cả 2 phía; list `dead` |

## 7. Yêu cầu phi chức năng (mục tiêu, sẽ đo ở Giai đoạn 7)

> Đây là **mục tiêu thiết kế**, chưa phải kết quả đo. Kết quả đo thật bằng k6 sẽ được ghi vào `load-tests/` và báo cáo.

- API `GET` p95 < 300 ms ở 50 người dùng đồng thời trên minikube.
- Bài nộp được chuyển sang `running` trong < 5 s khi hàng đợi trống.
- Không mất bài nộp khi xoá ngẫu nhiên một Pod Worker đang chấm.
- Mục tiêu thiết kế cũ Worker1→≥3 chưa nghiệm thu trên lab2CPU; bản pilot mới min1/max2 đã kiểm tra1→2→1. Cần capacity/correctness review trước tăngmax.
