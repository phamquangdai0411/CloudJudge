# Hợp đồng dữ liệu Backend ↔ Grading Worker

- Schema chuẩn (nguồn sự thật): [`contracts/grading-job.schema.json`](../contracts/grading-job.schema.json), [`contracts/grading-result.schema.json`](../contracts/grading-result.schema.json) — JSON Schema 2020-12.
- Ví dụ: [`contracts/examples/`](../contracts/examples/).
- Kiểm thử tự động: `grading-worker/tests/test_contracts.py` (ví dụ hợp lệ, các trường hợp sai phải bị từ chối).
- Phiên bản hiện tại: `schema_version = "1.0"`.

## 1. Hàng đợi Redis

> **Đã chốt ngày 2026-12-05.** Hạ tầng đã triển khai và kiểm chứng (Redis 8, ACL, AOF, KEDA — xem
> `infrastructure/kubernetes/README.md`). Đổi tên khóa hoặc quy trình dưới đây phải cập nhật đồng thời tài liệu này,
> ACL trong `infrastructure/kubernetes/base/redis/start-redis.sh`, ConfigMap và `.env.example`.
> Thay đổi tầng vận chuyển không đổi nội dung message, nên `schema_version` giữ nguyên `1.0`.
>
> **Cập nhật 08/12/2026, nhánh khắc phục:** Backend có reaper bổ sung cho cả worker processing,
> hoạt động khi không còn Worker và không có inflight. Worker vẫn có reaper riêng. Overlay nghiên cứu
> fixed/HPA/KEDA min1/max2; KEDA chỉ pending. Overlay minikube cũ giữ pending+inflight, không trộn kết quả.
> Xem [phục hồi queue](queue-recovery.md) và [bàn giao](remediation-handover.md).

### 1.1 Các khóa

Tiền tố chung: `cloudjudge:grading:` (viết tắt `…:` bên dưới). `<id>` là định danh tiến trình:
Worker dùng `WORKER_ID` (= tên Pod), Backend dùng tên Pod của nó.

| Khóa | Kiểu | Ai ghi → ai đọc | Vai trò |
|---|---|---|---|
| `…:pending` | list | Backend → Worker | Job chờ chấm (chuỗi JSON `GradingJob`). KEDA đọc độ dài để scale |
| `…:processing:<id>` | list | Worker | Job Worker `<id>` đang giữ. Chấm xong → xoá |
| `…:attempts` | hash | Worker | `job_id → số lần đã nhận` |
| `…:dead` | list | Worker → Admin | Job lỗi vĩnh viễn, chờ admin xem / đưa lại |
| `…:results` | list | Worker → Backend | Sự kiện `started` / `completed` (chuỗi JSON `GradingEvent`) |
| `…:results:processing:<id>` | list | Backend | Kết quả Backend `<id>` đang ghi vào CSDL |
| `…:heartbeat:<id>` | string, TTL 30 s | Worker, Backend | "Tôi còn sống". Gia hạn mỗi 10 s; hết hạn = tiến trình đã chết |
| `…:inflight` | list | Worker → KEDA | Mỗi job Worker đang giữ là một phần tử `<worker_id>`. KEDA: còn phần tử thì giữ ≥ 1 Worker |

### 1.2 Luồng một bài nộp

```mermaid
flowchart LR
    BE[Backend<br/>Outbox relay] -- "1. LPUSH" --> P[["pending"]]
    P -- "2. BLMOVE RIGHT→LEFT" --> PR[["processing:&lt;worker&gt;"]]
    PR --> W[Worker chấm<br/>trong sandbox]
    W -- "3. LPUSH started / completed" --> R[["results"]]
    W -- "4. LREM" --> PR
    R -- "5. BLMOVE" --> RP[["results:processing:&lt;backend&gt;"]]
    RP --> BC[Backend ghi CSDL] -- "6. LREM" --> RP
    PR -. "quá 3 lần / sai schema" .-> D[["dead"]]
    K[KEDA] -. "LLEN" .-> P
```

1. Backend (outbox relay, xem ADR-05) `LPUSH …:pending <GradingJob>`, rồi đánh dấu outbox đã gửi.
2. Worker `BLMOVE …:pending …:processing:<id> RIGHT LEFT <timeout>`: lấy job cũ nhất và chuyển sang danh sách của mình **trong một lệnh nguyên tử**, nên Worker chết ngay sau đó thì job vẫn còn trong Redis. Ngay sau đó `LPUSH …:inflight <id>`.
3. Worker `HINCRBY …:attempts <job_id> 1`. Nếu kết quả > 3 → bước "Job lỗi" bên dưới. Ngược lại: gửi `started`, chấm, gửi `completed` (`LPUSH …:results`).
4. Worker `LREM …:processing:<id> 1 <đúng chuỗi job>`, `HDEL …:attempts <job_id>`, rồi `LREM …:inflight 1 <id>`. **Chỉ xoá sau khi đã gửi `completed`** (tương đương "ack").
5. Backend `BLMOVE …:results …:results:processing:<id> RIGHT LEFT`, cập nhật CSDL (idempotent, mục 5).
6. Backend `LREM …:results:processing:<id> 1 <chuỗi>` sau khi transaction commit.

### 1.3 Job lỗi, Worker chết

| Tình huống | Xử lý |
|---|---|
| Message không parse được / sai schema | Worker `LPUSH …:dead <chuỗi gốc>` rồi `LREM …:processing:<id> 1 <chuỗi gốc>`, log cảnh báo, không thử lại |
| Lỗi bất ngờ trong Worker khi chấm (bug, không phải lỗi sandbox) | NACK: chờ backoff (xem dưới; job vẫn nằm trong `processing:<id>` trong lúc chờ) rồi `LPUSH …:pending <chuỗi gốc>` và `LREM …:processing:<id>`; `attempts` giữ nguyên nên sau 3 lần job vào `dead`. Ở mode runner RPC, lỗi sandbox/hạ tầng cũng NACK và retry có giới hạn; nhánh tương thích local cũ còn trả `system_error` trực tiếp |
| `attempts` > 3 | Worker gửi `completed` với `verdict = system_error`, chuyển job sang `…:dead`, `HDEL attempts` |
| Worker chết | Mất `heartbeat:<id>` sau ≤ 30 s. **Mọi Worker** chạy reaper mỗi 15 s (`grading-worker/src/cloudjudge_worker/reaper.py`): `SCAN` các khóa `processing:*`; khóa nào không còn heartbeat thì `LMOVE … LEFT RIGHT` từng phần tử về `pending` (lên đầu hàng để được lấy trước, giữ thứ tự cũ trước), rồi `LREM …:inflight 0 <id>`. Dấu inflight của Worker không còn heartbeat và processing rỗng (chết sau ACK) cũng bị xoá. Backend còn quét worker processing mỗi15s và khi startup, nên không cần Worker/inflight sống để thu hồi |
| Worker khởi động lại cùng `<id>` (container restart trong cùng Pod) | Lúc khởi động Worker trả mọi job trong `processing:<id>` của chính nó về `pending` (heartbeat cũ có thể chưa hết hạn nên reaper của Worker khác chưa thu hồi). Làm tương tự khi vòng xử lý lỗi giữa chừng (ví dụ mất kết nối Redis trước khi ACK) — job có thể được chấm 2 lần, Backend ghi idempotent (mục 5) |
| Backend chết | Backend chạy reaper của riêng nó: `results:processing:<id>` nào không còn `heartbeat:<id>` thì `LMOVE … LEFT RIGHT` về đầu `results` (`backend/src/services/result-reaper.ts`, mỗi 15 s; heartbeat như Worker) |
| Admin đưa lại job lỗi | Backend **chấm lại** bài nộp của job (`attempt + 1`, `job_id` mới qua outbox, như rejudge mục 5) rồi `LREM …:dead 1 <chuỗi>`. Không `LMOVE` nguyên job về `pending`: job vào `dead` sau khi Worker đã gửi `completed`/`system_error` cho đúng attempt đó, nên kết quả chấm lại với cùng attempt sẽ bị Backend bỏ qua. Message không đọc được giữ lại trong `dead` (`backend/src/routes/admin.ts`) |

**Backoff khi thử lại.** Sau lượt thử thứ *n* thất bại (n < 3) Worker chờ `WORKER_RETRY_BACKOFF_S × 2^(n-1)` giây (tối đa `WORKER_RETRY_BACKOFF_MAX_S`, jitter ±20%) rồi mới NACK; mặc định 5 s và 60 s, `0` = không chờ. Mục đích là cho runner/sandbox thời gian hồi phục thay vì đốt cả 3 lượt trong vài giây. Lượt thứ 3 không chờ (lần nhận sau job vào `dead` ngay). Trong lúc chờ job vẫn nằm trong `processing:<worker_id>` và heartbeat vẫn chạy, nên Worker chết giữa chừng vẫn được reaper thu hồi; SIGTERM cắt ngang thời gian chờ. Backoff chỉ ở phía Worker, không đổi schema nên không đổi `schema_version`. Chưa đo: mặc định 5 s/60 s là giá trị chọn theo kỹ thuật, chưa có số đo thời gian hồi phục thật của runner.

### 1.4 Hằng số và phân quyền

| Hạng mục | Giá trị |
|---|---|
| Số lần thử tối đa | 3 |
| Heartbeat | TTL 30 s, gia hạn mỗi 10 s (`SET …:heartbeat:<id> 1 EX 30`) |
| Reaper job | Worker và Backend mỗi15s; Backend startup cũng quét worker processing, không phụ thuộc inflight |
| Reaper kết quả | Chạy trong Backend (`results:processing:*`); job reaper bổ sung là luồng độc lập |
| Bền vững | AOF `appendfsync everysec` + PVC; `maxmemory-policy noeviction` (đầy thì từ chối ghi, không xoá job) |
| ACL `backend` | Mọi lệnh đọc/ghi thường trên khóa `cloudjudge:*`, không lệnh nguy hiểm (`FLUSHALL`, `CONFIG`, …) |
| ACL `worker` | Chỉ lệnh list/hash cần cho bước 2–4 trên `pending`, `processing*`, `dead`, `results`, `attempts`, `inflight`; `SCAN` (reaper); riêng `SET`/`EXISTS` chỉ trên `heartbeat:*` |
| ACL `keda` | Chỉ `LLEN`/`TYPE`/`EVAL` trên `pending` và `inflight` |

> Tên khóa đọc từ biến môi trường `REDIS_QUEUE_PENDING`, `REDIS_QUEUE_PROCESSING_PREFIX`, `REDIS_QUEUE_DEAD`,
> `REDIS_RESULTS`, `REDIS_RESULTS_PROCESSING_PREFIX`, `REDIS_ATTEMPTS`, `REDIS_HEARTBEAT_PREFIX`, `REDIS_QUEUE_INFLIGHT`
> (xem `.env.example`, ConfigMap `backend-config`/`worker-config`). Mỗi worker hiện xử lý tuần tự1job; `WORKER_PREFETCH` là cấu hình dự trữ, chưa tạo nhiều vòng chấm song song.

## 2. GradingJob (Backend → Worker)

| Trường | Kiểu | Ràng buộc | Ý nghĩa |
|---|---|---|---|
| `schema_version` | string | `"1.0"` | Phiên bản hợp đồng |
| `job_id` | uuid | | Định danh lần gửi (đổi khi rejudge) |
| `submission_id` | uuid | | Khoá idempotent |
| `attempt` | int | 1–5 | Lần chấm |
| `created_at` | date-time | | |
| `language` | enum | `c`, `cpp`, `python` | |
| `source_code` | string | 1–65 536 ký tự | |
| `problem.id/slug/version` | | | `version` để biết bộ test nào |
| `problem.limits` | object | `time_limit_ms` 100–10 000; `memory_limit_kb` 16 384–524 288; `output_limit_kb` 1–65 536 | |
| `problem.checker` | object | `type` ∈ `exact/token/float`; `float` bắt buộc `float_tolerance` | |
| `test_cases[]` | array | 1–100 phần tử; `input`, `expected_output` ≤ 1 MiB; `weight` 0–1000 | Gửi kèm (inline) |

**Giới hạn kích thước**: Backend phải đảm bảo tổng message ≤ 8 MiB. Với bộ test lớn hơn, GĐ sau sẽ bổ sung `testdata_ref` (Worker tải bộ test theo `problem.id` + `version` và cache cục bộ) với `schema_version = "1.1"` (tương thích ngược).

## 3. GradingEvent (Worker → Backend)

Hai loại sự kiện, phân biệt bằng `event`:

**`started`** — chỉ gồm trường chung: `schema_version`, `event`, `job_id`, `submission_id`, `attempt`, `worker_id`, `emitted_at`. Backend chuyển `status` → `running`.

**`completed`** — trường chung + kết quả:

| Trường | Kiểu | Ghi chú |
|---|---|---|
| `verdict` | enum | `accepted`, `wrong_answer`, `time_limit_exceeded`, `memory_limit_exceeded`, `output_limit_exceeded`, `runtime_error`, `compile_error`, `system_error` |
| `score` | number 0–100 | |
| `passed_count`, `total_count` | int | |
| `max_time_ms`, `max_memory_kb` | int \| null | null khi không chạy được test nào |
| `compile_output` | string \| null | Cắt ≤ 8 KiB |
| `system_message` | string \| null | Mô tả lỗi hệ thống (không lộ đường dẫn nội bộ) |
| `started_at`, `finished_at` | date-time | |
| `test_results[]` | array | `test_case_id`, `order`, `verdict` (thêm `skipped`), `time_ms`, `memory_kb`, `exit_code`, `signal`, `message` |

Mọi trường không khai báo đều bị từ chối (`unevaluatedProperties: false`).

## 4. Quy tắc tổng hợp kết quả

Hiện thực tại `grading-worker/src/cloudjudge_worker/verdict.py` (có unit test):

1. Lỗi biên dịch → `compile_error`, điểm 0.
2. Tất cả test `accepted` → `accepted`.
3. Ngược lại → verdict của test **đầu tiên theo `order`** không phải `accepted`/`skipped`.
4. Điểm = Σ`weight` test đạt / Σ`weight` × 100 (làm tròn 2 chữ số); nếu Σ`weight` = 0 thì chia đều.
5. `max_time_ms`, `max_memory_kb` = giá trị lớn nhất trên các test đã chạy.

## 5. Ngữ nghĩa giao nhận & idempotency

| Tình huống | Hành vi |
|---|---|
| Worker crash khi đang chấm | Job còn trong `processing:<worker_id>`; reaper trả về `pending` khi heartbeat hết hạn; quá 3 lần → `dead` (mục 1.3) |
| Message không hợp lệ schema | Worker chuyển sang `dead` (không thử lại); log `ContractViolation` |
| Lỗi hạ tầng sandbox | Runner RPC trả lỗi chung → retry job tối đa 3 lượt nhận, có backoff giữa các lượt (mục 1.3); vượt ngưỡng completed system_error + dead. Nhánh local cũ vẫn kết thúc system_error trực tiếp |
| Backend nhận `completed` trùng | Bỏ qua nếu `submissions.status` đã là trạng thái kết thúc với cùng `attempt` |
| Nhận `started` sau `completed` (sai thứ tự) | Bỏ qua — trạng thái kết thúc không bị ghi đè |
| Rejudge | Backend tạo `job_id` mới, `attempt + 1`, reset kết quả cũ trong cùng transaction |

## 6. Quản lý thay đổi hợp đồng

- Thêm trường tuỳ chọn → tăng minor (`1.1`). Vì schema hiện chặn trường lạ, phải **triển khai phía nhận (đã cập nhật schema) trước**, rồi mới triển khai phía gửi.
- Đổi/xoá trường bắt buộc → tăng major (`2.0`), triển khai Worker mới trước, chạy song song 2 hàng đợi trong thời gian chuyển đổi.
- Mọi thay đổi phải cập nhật schema + ví dụ + test trong cùng một commit.
