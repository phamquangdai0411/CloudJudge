# load-tests/ — Kiểm thử tải bằng k6 (Giai đoạn 7)

> Bản08/12: kịch bản có seed/chính xác300 và60+240 tại [RESEARCH_VI.md](RESEARCH_VI.md).
> Số đo dưới là lịch sử, không là benchmark bản runner mới. Không dùng compare-workers.sh cũ max5
> làm nghiên cứu mới trên node2CPU; chọn [ba mode mới](../docs/scaling-modes.md).

Mọi số liệu trong thư mục này là **số đo thật** trên cụm minikube của nhóm, kèm điều kiện đo trong từng thư mục
kết quả. Không ước lượng.

| Kịch bản | Mục đích | Tham số (biến môi trường) |
|---|---|---|
| `browse.js` | Duyệt/tìm bài tập — latency API chỉ đọc | `RATE` (20 lượt/s, mỗi lượt 2 request), `DURATION` (2m), `USERS` (10) |
| `submit.js` | Kịch bản của đề cương: **300 lượt nộp / 10 phút**, tốc độ đều; chờ từng bài chấm xong | `SUBMISSIONS` (300), `DURATION` (10m), `USERS` (20) |
| `submit-burst.js` | Đột biến: `BURST` bài nộp gần như cùng lúc — dùng cho so sánh 7.2 | `BURST` (60), `USERS` (20) |
| `compare-workers.sh` | Tiêu chí 7.2: chạy `submit-burst` xen kẽ Worker cố định 1 bản sao / KEDA 1→5 | `BURST`, `REPEATS` (2) |

Mỗi lượt nộp bài: `POST /submissions` → hỏi `GET /submissions/{id}` mỗi giây tới khi có kết quả cuối, rồi kiểm tra
verdict đúng như mong đợi. Bài nộp lấy từ 6 lời giải mẫu cho đề `sample-sum` theo tỉ lệ cố định
(`lib/common.js`): Python/C/C++ đúng 75%, sai đáp án 10%, lỗi biên dịch 5%, vòng lặp vô hạn (TLE) 10%.

Metric riêng (ms, theo **mốc thời gian server ghi** trong CSDL, không phụ thuộc chu kỳ hỏi của k6):

| Metric | Ý nghĩa |
|---|---|
| `cj_queue_wait` | `createdAt → startedAt`: chờ trong outbox + hàng đợi Redis (gồm thời gian KEDA bật thêm Worker) |
| `cj_grading_time` | `startedAt → finishedAt`: Worker biên dịch + chạy test trong sandbox |
| `cj_end_to_end` | `createdAt → finishedAt` |
| `cj_verdict_mismatch` | Tỉ lệ bài có verdict khác mong đợi (ngưỡng: 0) |

## 1. Cài k6 và chạy

Bản cố định **v2.4.0**, kiểm tra SHA-256 với file checksum của bản phát hành (bản này không có GitHub attestation):

```bash
D=$(mktemp -d) && cd "$D"
gh release download v2.4.0 -R grafana/k6 -p 'k6-v2.4.0-linux-amd64.tar.gz' -p 'k6-v2.4.0-checksums.txt'
grep 'linux-amd64.tar.gz$' k6-v2.4.0-checksums.txt | sha256sum -c -     # phải in "OK"
tar -xzf k6-v2.4.0-linux-amd64.tar.gz && install -m 755 k6-v2.4.0-linux-amd64/k6 ~/.local/bin/k6
cd - && rm -rf "$D"
```

SHA-256 của `k6-v2.4.0-linux-amd64.tar.gz`: `5a5ecf23529ccf93135bc7e5b0c1cd5126ecf5f2672e22eed1556a0ab74abb87`.

```bash
load-tests/run.sh browse
load-tests/run.sh submit                          # ~11 phút
SUBMISSIONS=6 DURATION=30s load-tests/run.sh submit thu   # chạy thử nhanh
load-tests/compare-workers.sh                     # 7.2, ~20 phút; tự trả ScaledObject về min=0/max=5
```

`run.sh` gọi thẳng Ingress HTTPS `https://cloudjudge.local/api/v1` (phân giải về `minikube ip`, xác minh TLS bằng CA
của cụm — không tắt kiểm tra chứng chỉ). Mỗi lần chạy tạo tài khoản sinh viên thử `k6-<run_id>-<n>@loadtest.invalid`
(mật khẩu ngẫu nhiên, không lưu) và để lại bài nộp trong CSDL để đối chiếu.

Kết quả ở `results/<run_id>/` (được commit, tiêu chí 7.1):

| File | Nội dung |
|---|---|
| `summary.json` | Tóm tắt k6 (`--summary-export`); token JWT của tài khoản thử trong `setup_data` được thay bằng `REDACTED` |
| `report.html` | Báo cáo HTML của k6 web dashboard (mở bằng trình duyệt) |
| `k6.log` | Đầu ra k6 (ngưỡng đạt/không đạt) |
| `samples.csv` | Mỗi 5 s: số Worker (desired/ready), số Pod Backend sẵn sàng, độ dài `pending` |
| `db-stats.txt` | Từ CSDL, chỉ bài nộp của lần chạy đó: makespan, thông lượng, chờ hàng đợi, số Worker đã chấm, verdict |
| `conditions.txt` | Thời điểm, commit, tài nguyên node, cấu hình KEDA/HPA, giới hạn nộp bài, tham số |
| `submissions.csv` | **Số liệu thô** từ CSDL: mỗi bài nộp một dòng (ngôn ngữ, trạng thái, Worker, mốc `created/started/finished` do server ghi, chờ hàng đợi, thời gian chấm, end-to-end theo ms). Không có mã nguồn, email |
| `k6-metrics.csv.gz` | **Số liệu thô** của k6 (`--out csv`): mọi mẫu đo của từng request và metric `cj_*`, nén gzip |

Bảng kết quả tính từ số liệu thô, không đọc từ biểu đồ: `python3 load-tests/summarize_run.py load-tests/results/<run_id>`
(phân vị nội suy tuyến tính như `percentile_cont` trong `db-stats.txt`, nên hai nguồn phải khớp nhau).

## Chạy lại trên commit cuối (2026-12-12)

Theo nhận xét của giảng viên: chạy lại tiêu chí 7.1 trên mã của `main` sau khi gộp PR #4 và #5 (`a3024f8`; image build từ
`a3024f8` + thay đổi trong `load-tests/`, mã ứng dụng giống hệt). `conditions.txt` ghi `git_commit=f4674e3`: đó là mã
commit trên máy trước khi bỏ dòng `Co-Authored-By` khỏi message; cây tệp trùng hoàn toàn với `cc68dfb` trên GitHub. Cụm minikube dựng mới bằng
`setup-minikube.sh`, `setup-vault.sh`, `deploy.sh`. Điều kiện như mục 2 bên dưới, khác ở: runner xin CPU 300m (overlay
minikube, PR #5). Vault đã dựng nhưng mã hoá mã nguồn **tắt** (`SOURCE_ENCRYPTION=off`, mặc định của manifest; mọi bài
có `source_encrypted=false`), giống lần 06/12 — chi phí khi bật Vault xem `docs/vault-overhead-measurement.md`. Số liệu
thô: `submissions.csv`, `k6-metrics.csv.gz`;
bảng dưới tính bằng `summarize_run.py` và khớp `db-stats.txt`.

| Lượt | Kết quả |
|---|---|
| [`20261212T052846Z-browse`](results/20261212T052846Z-browse/) — 20 lượt/s × 2 request, 2 phút | 4 822 request, **0 lỗi**; p95 `GET /problems` 10,6 ms, `GET /problems/{slug}` 7,1 ms |
| [`20261212T053143Z-submit`](results/20261212T053143Z-submit/) — 0,5 lượt/s, 10 phút | **301/301** bài chấm xong, **0 verdict sai**, 0 lỗi HTTP (0/1 994 request); `POST /submissions` p95 68,8 ms; chờ hàng đợi TB 3,57 s / p95 16,48 s; chấm TB 1,50 s / p95 7,46 s; end-to-end TB 5,08 s / p95 17,99 s; makespan 601,2 s, thông lượng 30,0 bài/phút; KEDA đặt tối đa 2 Worker nhưng chỉ 1 Worker sẵn sàng và chấm toàn bộ; hàng đợi dài nhất 11; Backend giữ 1 Pod |

Verdict: accepted 226, wrong_answer 30, time_limit_exceeded 30, compile_error 15 (giống lần 06/12). Chênh lệch so với
06/12 (chờ hàng đợi, end-to-end thấp hơn) là một lần đo trên Codespace dùng chung CPU với k6, chưa lặp lại nên không kết
luận là cải thiện.

## 2. Kết quả (2026-12-06)

Điều kiện chung: minikube 1 node **2 vCPU / 8 GB** trên Codespace 2 vCPU (k6 chạy trên cùng máy, chiếm một phần CPU),
Backend HPA 1–4 Pod (CPU limit 500m), Worker CPU limit 1 / bộ nhớ 1 GiB, chạy Isolate trong gVisor. Giới hạn nộp
bài 10 lượt/phút/người. Chi tiết từng lượt: `results/<run_id>/conditions.txt`.

### 2.1 Tiêu chí 7.1 — duyệt bài và 300 lượt nộp / 10 phút

| Lượt | Kết quả |
|---|---|
| [`20261206T152343Z-browse`](results/20261206T152343Z-browse/) — 20 lượt/s × 2 request, 2 phút | 4 822 request, **0 lỗi**; p95 `GET /problems` 14,9 ms, `GET /problems/{slug}` 11,7 ms; Backend giữ 1 Pod |
| [`20261206T152559Z-submit`](results/20261206T152559Z-submit/) — 0,5 lượt/s, 10 phút | **301/301** bài chấm xong, **0 verdict sai**, 0 lỗi HTTP; `POST /submissions` p95 122 ms; chờ hàng đợi TB 6,1 s / p95 21,3 s; chấm TB 2,2 s; end-to-end TB 8,3 s / p95 25,4 s; KEDA bật tối đa **2 Worker**, hàng đợi dài nhất 14 |

Theo verdict (lượt submit): accepted 226, wrong_answer 30, time_limit_exceeded 30, compile_error 15 — đúng tỉ lệ lời
giải mẫu. Thông lượng 30,1 bài/phút = tốc độ nộp: hệ thống theo kịp tải của đề cương.

### 2.2 Tiêu chí 7.2 — 1 Worker cố định và KEDA (đột biến 60 bài) — **CHƯA CHỐT**

`compare-workers.sh`, mỗi lượt 60 bài nộp gần như cùng lúc, mọi chế độ bắt đầu với 1 Worker đang chạy.
Makespan = bài đầu tiên được tạo → bài cuối chấm xong (theo CSDL).

| Lượt | Chế độ | Makespan | Thông lượng | Chờ hàng đợi TB | Verdict sai |
|---|---|---|---|---|---|
| `…154501Z-…-fixed1-r1` | 1 Worker | 135,2 s | 26,6 bài/phút | 79,0 s | 0 |
| `…155407Z-…-fixed1-r2` | 1 Worker | 135,2 s | 26,6 bài/phút | 63,9 s | 0 |
| `…154741Z-…-keda2-r1` | KEDA 1→2 | 113,2 s | 31,8 bài/phút | 62,6 s | 0 |
| `…155647Z-…-keda2-r2` | KEDA 1→2 | 208,7 s | 17,2 bài/phút | 113,3 s | 0 |
| `…155050Z-…-keda5-r1` | KEDA 1→5 | 160,5 s | 22,4 bài/phút | 84,8 s | **2** (bài đúng → TLE) |

Nhận xét từ số đo hiện có:

- Trên node **2 vCPU**, KEDA tối đa 5 Worker **chậm hơn** 1 Worker và làm **sai verdict**: 5 Worker (mỗi Worker
  limit 1 CPU) tranh 2 vCPU, gVisor tính cả thời gian bị giành CPU vào CPU time -> bài đúng bị TLE dù đã chạy lại.
- KEDA tối đa 2 Worker (= số vCPU) cho kết quả dao động mạnh giữa 2 lượt (31,8 và 17,2 bài/phút): **cần thêm lượt
  đo** trước khi kết luận. Lượt `keda5-r2` bị ngắt do Codespace khởi động lại (đã xoá, không dùng).
- Hai lượt `…153629Z-…-fixed1-r1` và `…153836Z-…-keda-r1` chạy **trước khi sửa** lỗi biên dịch quá thời gian của
  Worker (commit `a7fbd40`): lượt KEDA 1→5 có 3 bài C++ đúng bị chấm `compile_error`. Giữ lại làm minh chứng lỗi,
  không dùng để so sánh.

Việc còn lại cho 7.2: chạy lại `REPEATS=3 load-tests/compare-workers.sh`, quyết định `maxReplicaCount` của KEDA
cho cụm 2 vCPU (đề xuất 2), cập nhật bảng trên.
