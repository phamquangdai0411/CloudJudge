# CloudJudge — Hệ thống chấm bài lập trình tự động trên Kubernetes có tự mở rộng

> **Bản nháp báo cáo (2026-12-09).** Mọi số liệu lấy từ minh chứng đã có trong repo, kèm điều kiện đo. Mục nào chưa đo ghi "chưa đo".
> Phần tên nhóm, giảng viên hướng dẫn, mục tiêu đề cương gốc do nhóm bổ sung.
> Nhóm 7 — Đại (Worker, sandbox), Hân (hạ tầng K8s, giám sát), Công (Web, API, giao diện, load test).

## 1. Bài toán và mục tiêu

Chấm bài lập trình thủ công tốn thời gian và khó mở rộng khi nhiều sinh viên nộp cùng lúc (ví dụ gần hạn nộp). CloudJudge nhận bài, chấm bằng bộ test của giảng viên trong
môi trường cô lập, trả kết quả và **tự tăng giảm số Worker chấm theo tải**. Mục tiêu nghiên cứu: so sánh ba cách cấp Worker — cố định, HPA theo CPU, KEDA theo độ dài hàng đợi —
trên cùng khối lượng việc. Sản phẩm chạy thật trên Kubernetes (minikube một node), không phải mô phỏng.

## 2. Kiến trúc

Chi tiết và sơ đồ ở [`architecture.md`](architecture.md). Tóm tắt:

- **Frontend** React + TypeScript + Vite: ba vai trò (sinh viên, giảng viên, quản trị); token truy cập giữ trong bộ nhớ, refresh token là cookie HttpOnly.
- **Backend** Express + TypeScript: REST API, JWT, phân quyền, ghi bài nộp. Không bao giờ chạy mã người dùng.
- **Hàng đợi**: bài nộp và bản ghi outbox ghi cùng một giao dịch PostgreSQL; relay đẩy vào Redis (`pending`); Worker nhận (`processing:<id>`), gửi kết quả vào `results`;
  Backend nhận kết quả ghi lại CSDL. Worker chết thì job được trả về `pending` (reaper); quá 3 lần thì vào `dead`. Giao hàng **ít nhất một lần**, không cam kết RPO 0
  ([`queue-recovery.md`](queue-recovery.md)).
- **Worker** Python: chấm bằng Isolate chạy **bên trong Pod gVisor** (hai lớp cô lập); khi chấm lỗi hạ tầng, thử lại có backoff mũ ±20% jitter, tối đa 3 lần.
- **Hợp đồng Backend ↔ Worker**: JSON Schema ở `contracts/`, mô tả tại [`worker-contract.md`](worker-contract.md).
- **Giám sát**: Prometheus + Grafana; Backend có `/metrics`.

## 3. Bảo mật (bốn hạng mục theo đề cương)

| Hạng mục | Trạng thái và minh chứng |
|---|---|
| TLS tại Ingress (cert-manager, chứng chỉ tự ký) | Đã kiểm chứng trên cụm (2026-12-05): HTTPS 200 với CA của cụm, HTTP chuyển hướng 308 |
| gVisor cho Worker | Đã kiểm chứng: `uname` trong Pod ra `4.19.0-gvisor`; bộ test tấn công đạt trong gVisor |
| OPA/Gatekeeper | Đã kiểm chứng: `scripts/test-policies.sh` 8/8 ràng buộc |
| Vault Transit mã hóa mã nguồn | Phía hạ tầng đã dựng và kiểm chứng. Backend đã tích hợp (mã hóa khi lưu, giải mã khi relay), test integration với Vault **giả** đạt; **chưa chạy với Vault thật trên cụm**. Mã nguồn vẫn là bản rõ trong job Redis và trong Worker lúc chấm |

Nguyên tắc khác: không có mật khẩu/khóa trong repo; Worker không gọi Vault; Backend không thực thi mã người dùng.

## 4. Kiểm thử và chất lượng

| Kiểm tra | Kết quả | Điều kiện |
|---|---|---|
| `npm run check` (lint, typecheck, test, build) | thoát 0 | Máy nhóm, Windows 11, Node 26.14.0, bản sao nhánh `integration/lecturer-admin` commit `002ba5c` (2026-12-09) |
| Backend test | 120/120 đạt, gồm 5 file integration | PostgreSQL 17.12 và Redis (image `redis:8-alpine`, ACL user `backend`) bằng Docker 29.7.2 |
| Frontend test | 46/46 đạt | Vitest + jsdom, API giả |
| Worker | 136 đạt, 42 bị bỏ qua (cần Isolate/gVisor hoặc Redis ACL thật); `ruff` sạch | Môi trường VM thay thế, lần chạy trước |
| Lint | 0 lỗi, 1 cảnh báo React Compiler (`frontend/src/App.tsx`) | — |

Lần chạy lại toàn bộ ngày 10/12/2026 (chi tiết, điều kiện và log: [kiem-thu-2026-12-10.md](kiem-thu-2026-12-10.md)):

| Kiểm tra | Kết quả | Điều kiện |
|---|---|---|
| Tương đương 8 job CI | tất cả đạt | Docker 29.7.2, mã của commit `933d3ac` |
| Backend test | 147/147 đạt, gồm integration | PostgreSQL 17.12 + Redis 8.12.1 tạm |
| Frontend test | 57/57 đạt | sau bản sửa đăng xuất `7a7bc75` |
| Worker | 136 đạt, 42 bỏ qua; `ruff` sạch; kiểm runtime runc PASS | Python 3.13.18 |
| E2E Playwright (tiêu chí 4.5) | 6/6 đạt ở lần chạy cuối; lần 2 tìm ra lỗi đăng xuất, đã sửa | Chrome 150, Worker gVisor thật trên cụm |
| Gatekeeper / Vault / RBAC | 8/8, 13/13, 12/12 | cụm minikube `cloudjudge-remediation` |
| Worker chết giữa lúc chấm | job được trả về hàng đợi và chấm lại, không mất bài | `cluster_checks.py --crash-worker` |
| Trivy 0.76.2 | 0 CRITICAL trên 3 image | tiêu chí 7.4 |

Chưa có: CI trên GitHub (chưa kiểm tra lần chạy sau khi push); kiểm thử trên điện thoại thật.

## 5. Thí nghiệm so sánh ba chế độ Worker

**Thiết kế.** Ba chế độ: *Fixed* (1 Worker), *CPU-HPA* (mục tiêu 70% CPU, 1–2 Pod), *KEDA* (theo độ dài `pending`, 1–2 Pod, polling 15 s). Hai kịch bản: *tải đều* và *dồn cuối*,
mỗi kịch bản 300 bài trong 10 phút. **5 lượt cho mỗi tổ hợp, 30 lượt, 9.000 bài nộp**; lượt *n* của mọi chế độ dùng chung seed 42+*n*.
Đo trên commit `f951ff7`. Dữ liệu: `research/results/matrix-30-20261209/`; kiểm tra độc lập: [`matrix-30-analysis.md`](matrix-30-analysis.md).

**Tính toàn vẹn.** 9.000 bài nhận = 9.000 bài kết thúc; 0 sai lệch kết quả, 0 TLE giả, 0 lỗi hệ thống; trễ lịch nộp tối đa 21 ms. Verifier xác nhận 296 checksum khớp (chỉ xác nhận dữ liệu lưu giữ nhất quán).

**Kết quả mô tả** (trung vị trên 5 lượt, [min–max]):

| Kịch bản | Chế độ | p95 từ nộp đến có kết quả (s) | Pending tối đa | Pod Worker Ready-phút |
|---|---|---:|---:|---:|
| Tải đều | Fixed | 8,6 [7,6–10,3] | 5 | 11,1 |
| Tải đều | CPU-HPA | 7,6 [7,6–30,6] | 3 | 23,1 |
| Tải đều | KEDA | 11,2 [8,5–12,3] | 8 | 11,8 |
| Dồn cuối | Fixed | 196,5 [155,7–301,7] | 142 | 14,4 |
| Dồn cuối | CPU-HPA | 153,6 [133,6–534,7] | 129 | 22,8 |
| Dồn cuối | KEDA | 129,0 [125,0–237,6] | 118 | 18,8 |

**Có thể nói.** Khi tải dồn cuối, KEDA có p95 thấp hơn Fixed ở cả 5 cặp cùng seed (thấp hơn 29–85 s); CPU-HPA thấp hơn ở 4/5 cặp, riêng lượt 1 cao hơn 233 s. Khi tải đều, KEDA không thấp hơn Fixed;
hai trong năm lượt KEDA không bao giờ tăng quá 1 Worker nên thực chất là Fixed. Cả CPU-HPA và KEDA tốn nhiều Pod-phút hơn Fixed.

**Không thể kết luận.** Mỗi tổ hợp chỉ 5 lượt và có outlier lớn, chưa kiểm định thống kê, nên **không** suy ra "KEDA tốt hơn HPA" một cách tổng quát; cũng không có kết luận nhân quả
(vì sao KEDA nhanh hơn ở tải dồn, vì sao CPU-HPA có lượt chậm — cả hai lượt chậm nhất của CPU-HPA đều là lượt 1, chưa rõ nguyên nhân).

## 6. Giới hạn

- Một máy Windows/Docker dùng chung với ứng dụng khác; minikube 1 node (quota 2 CPU/6 GiB); tối đa quan sát được 2 Pod Worker Ready. Không suy ra cho cụm nhiều node, chi phí cloud hay tính sẵn sàng cao.
- Số đo thuộc commit `f951ff7`. **Chưa đo** phiên bản có mã hóa Vault; mã hóa thêm một lời gọi Vault mỗi bài nộp và mỗi lần relay nên thông lượng và độ trễ có thể khác.
- Giao diện giảng viên/quản trị mới có test với API giả; chưa duyệt trên trình duyệt thật. Chưa chạy Backend với Vault thật, chưa diễn tập demo trọn vẹn trên cụm.
- Khảo sát lớp: đã có thiết kế ([`survey-design.md`](survey-design.md)), phiếu hỏi và công cụ tổng hợp có test, nhưng **chưa thu dữ liệu** nên chưa có kết quả khảo sát.
- Corpus bài và ma trận lỗi (fault matrix) chưa đủ rộng; 20 bài pilot không sai lệch chỉ chứng minh cho tập nhỏ đó.

## 7. Hướng phát triển

Cụm nhiều node và nhiều Worker hơn; đo lại với Vault; thêm lượt chạy và kiểm định thống kê; SSE thay polling; E2E Playwright; khảo sát sinh viên/giảng viên.

## 8. Tài liệu và minh chứng

[`roadmap.md`](roadmap.md) (tiêu chí và trạng thái), [`architecture.md`](architecture.md), [`api.md`](api.md), [`database.md`](database.md), [`worker-contract.md`](worker-contract.md),
[`demo-script.md`](demo-script.md), [`matrix-30-analysis.md`](matrix-30-analysis.md), `research/results/matrix-30-20261209/`, `audit/`.
