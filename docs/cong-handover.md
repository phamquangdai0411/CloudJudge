# Bàn giao phần Web/API, bộ đề và QA của Công

Bàn giao ngày 09/12/2026. Đã hoàn tất 30/30 lượt chính thức lúc 01:58 (Asia/Saigon);
9.000 bài nộp duy nhất, 0 mismatch/false TLE/system error khi chấm. Dữ liệu đã phát lại độc lập.
Nhánh `cong/complete-cloudjudge`; giữ backend Node, Rust result-consumer ở mức pilot.
Không merge main hoặc force push. Báo cáo kiểm định gốc giữ nguyên SHA256
`655dc338019c50bbb1e5990d1fa00a52c4edb1f36cde2f89697584b8e75be5b2`.

## 1. Web/API

Web kết nối API thật cho đăng nhập, danh sách/chi tiết đề, ví dụ công khai, chọn C/C++/Python,
nộp mã, theo dõi queued/running, kết quả cuối, lịch sử và chi tiết bài nộp. Có loading/empty/error,
khóa gửi trùng, xử lý 401/403/404/409/413/429 và Retry-After. Poll tối đa 120 lần, backoff tối đa 10s,
request deadline 15s; bỏ phản hồi phiên cũ, dừng khi terminal/rời trang. JWT chỉ giữ trong bộ nhớ;
logout cục bộ, chưa có revoke token server. Statement hiển thị plaintext an toàn.

Quyền sở hữu được kiểm ở backend. Trong 124 lượt bank API, tài khoản khác truy cập từng bài đều nhận 404.
API không trả source hoặc test ẩn; frontend build không chứa thư mục test/lời giải. Client không kết nối Redis.
Kết quả trên Web dùng trường API; không đưa thông tin Kubernetes/queue nội bộ vào luồng sinh viên.
Code responsive có breakpoint; chưa nghiệm thu browser/mobile visual vì CUA inventory apps[]/browsers[].
React integration là test hợp đồng mô phỏng, không gọi thành browser E2E thật.

Bằng chứng: `frontend/src/App.tsx`, `frontend/src/lib/judge-api.ts`, `frontend/src/index.css`,
9 frontend tests và lint/typecheck/build; 35 backend tests với DB/Redis test riêng;
`qa/results/bank-api.json`. Commit Web chính `4cac7e4`, `b888e62`; bộ đề `f53dc44`; API QA `a9794e6`.

## 2. Bộ 30 bài mới

Có 30 slug duy nhất ngoài sample-sum, tổng 31 bài được import vào lab. Mỗi bài có đề tiếng Việt,
input/output/ràng buộc/ví dụ, mức độ, checker token, limits và test thường/biên/phân biệt lỗi phổ biến.
Lời giải chuẩn/sai ở `qa/reference` và `qa/wrong`, không đóng gói vào frontend/API công khai.
Golden outputs khai báo riêng, không chạy reference trên host để tự sinh expected;
đối chiếu bằng worker thật và các phép toán hữu hạn. Không tuyên bố oracle có chứng minh hình thức.

Bộ đầu 60/60 đúng dự kiến; bộ biên lớn sau bổ sung cũng 60/60 (30 AC/30 WA),
`qa/results/bank-sequential.json`. Lỗi escape generator lần đầu gây CE đã sửa và giữ riêng tại
`qa/results/bank-initial-generator-syntax.json`; không quy lỗi đó cho sandbox.

| Slug | B?i | S? test | Reference / sai |
|---|---|---:|---|
| difference | Hiệu hai số | 4 | AC / WA |
| product | Tích hai số | 4 | AC / WA |
| max-two | Số lớn hơn | 4 | AC / WA |
| parity | Chẵn hay lẻ | 4 | AC / WA |
| sign | Dấu của số | 4 | AC / WA |
| leap-year | Năm nhuận | 4 | AC / WA |
| triangle | Kiểm tra tam giác | 4 | AC / WA |
| min-three | Nhỏ nhất trong ba số | 4 | AC / WA |
| sum-n | Tổng từ một đến n | 4 | AC / WA |
| factorial | Giai thừa | 4 | AC / WA |
| digit-sum | Tổng chữ số | 4 | AC / WA |
| reverse-number | Đảo số nguyên | 4 | AC / WA |
| gcd | Ước chung lớn nhất | 5 | AC / WA |
| lcm | Bội chung nhỏ nhất | 5 | AC / WA |
| prime | Kiểm tra số nguyên tố | 6 | AC / WA |
| divisor-count | Đếm ước dương | 4 | AC / WA |
| fibonacci | Số Fibonacci | 4 | AC / WA |
| power-two | Lũy thừa của hai | 4 | AC / WA |
| array-max | Phần tử lớn nhất | 5 | AC / WA |
| array-sum | Tổng mảng | 5 | AC / WA |
| count-even | Đếm phần tử chẵn | 5 | AC / WA |
| reverse-array | Đảo mảng | 5 | AC / WA |
| sort-array | Sắp xếp tăng dần | 5 | AC / WA |
| first-index | Tìm vị trí đầu tiên | 5 | AC / WA |
| distinct-count | Đếm giá trị phân biệt | 5 | AC / WA |
| second-largest | Giá trị lớn thứ hai | 5 | AC / WA |
| palindrome | Chuỗi đối xứng | 5 | AC / WA |
| vowel-count | Đếm nguyên âm | 5 | AC / WA |
| word-count | Đếm từ | 5 | AC / WA |
| balanced-parentheses | Ngoặc đơn cân bằng | 5 | AC / WA |

CPU 1000ms/RAM 256MiB cho thuật toán cơ bản, input tối đa 10000 phần tử/ký tự hoặc công thức số có chặn;
output 128KiB bao phủ tối đa 120000 byte cho 10000 số có dấu. Đã thử trên corpus hữu hạn,
không bảo đảm mọi cách cài đặt kém hiệu quả đều AC. Import lại 31 slug không tăng bản ghi;
thay test chỉ tăng version bài đó.

API → PostgreSQL/outbox → Redis → worker → gVisor → results → DB đã kiểm 62 lượt fixed tuần tự
và 62 lượt với 8 client/KEDA 2 worker: 124/124 verdict đúng, có C/C++ đại diện; đủ test count theo manifest.
Đây là parity chức năng, không phải benchmark kiểm soát nhiễu. `tools/verify_bank_api.py` có thể tái lập.

## 3. Sandbox và độ đúng

Danh mục chính xác 37 skip: `qa/SKIPPED_TESTS_VI.md`, `qa/skipped-tests-inventory.json`.
Đã chạy 37/37 unique (17 integration + 20 security) trong Pod gVisor dùng một lần, 1 CPU/1GiB,
network deny-all/noSA, deadline 300s; có preflight kernel và finite fork denial trước nhóm nguy hiểm.
Không tắt assertion, không chạy payload nguy hiểm trên host/runc; Pod được dọn sau test.
`qa/results/full-security.json`: 86.45s. Runtime smoke thiếu sandbox vẫn giữ skip đúng điều kiện.

Corpus hỗ trợ AC/WA/CE/RE/TLE/MLE/OLE theo suite. `qa/results/limits-cleanup.json`:
10 lượt giữ process count 3 và box không còn file; RAM 12/20MiB quanh 16MiB cho AC/MLE;
wall 1.8/2.2s quanh 2s cho AC/TLE; output 65536/65537 byte quanh 64KiB cho AC/OLE.
RAM hiện phân loại maxRSS sau chạy, chưa hard per-test cgroup kill đúng ngưỡng đề.
`qa/results/cpu-parity.json`: cố định 194444444 vòng và 500ms sau calibrate;
3 baseline và 10 lượt theo cặp trên 2 runner đều AC. Không tăng limit hoặc giảm input sau mismatch.

Recovery/job trùng/retry/kết quả khác thứ tự dùng lại bằng chứng trước, không gọi là fault injection mới trong benchmark:

| Tình huống | Bằng chứng | Giới hạn |
|---|---|---|
| Worker chết khi giữ claim | `audit/evidence/remediation-20261208/worker-crash.json` | 5 bài C/C++/Python phục hồi đúng; E2E 37.424s không phải riêng latency reaper |
| Heartbeat hết hạn, requeue | `grading-worker/tests/test_consumer_redis.py` | Redis ACL thật; chưa chứng minh mọi crash instruction window |
| Hai reaper/job trùng | `grading-worker/tests/test_reaper.py` | At-least-once, không cam kết exactly-once |
| Completed rồi started/duplicate | `backend/tests/integration/api.test.ts` | DB terminal không bị sự kiện cũ ghi đè |
| Retry vượt giới hạn/lỗi trước ACK | `grading-worker/tests/test_consumer.py` | Có dead/system_error; chưa có delayed backoff riêng cho outage |

Không suy ra RPO0 hoặc thay backup storage. Xem `audit/REMEDIATION_VI.md`, `docs/remediation-handover.md`.

## 4. Môi trường và quyền riêng tư

Lab cloudjudge-remediation trên Windows/Docker/Minikube. Node outer quota 2 CPU/6GiB;
Kubernetes hiển thị CPU/RAM của VM lớn hơn, không được gọi thành cluster 12 CPU dedicated.
Kubernetes 1.37.0, containerd 2.3.4, Calico, metrics-server 15s, gVisor release 20261130.0;
runner kernel 4.19.0-gvisor thực. KEDA 2.21.1, cert-manager 1.21.3, kube-prometheus-stack 94.5.0,
Grafana 13.3.2, PostgreSQL 17/Redis 8 PVC, Node 24. ImageID thực lưu trong conditions từng run;
tag remediation không thay thế digest. Không đổi app image/quota trong cohort đo.

Cohort `7df8209` gặp WinError 1455 và Windows Event 2004 cùng giai đoạn thiếu bộ nhớ ảo;
một false wall-clock TLE của Python chuẩn, CPU 240ms ở test lỗi. Chưa chứng minh đây là nguyên nhân duy nhất.
Công cho phép tăng bộ nhớ: F pagefile 64GiB có hiệu lực ngay, tổng commit 85586513920 byte, không reboot;
RAM vật lý vẫn 16GiB, quota node giữ nguyên. `qa/results/pagefile-recovery.json`.
Kiểm mục tiêu sau thay đổi 33/33 đạt, 20 Python + 13 CPU giữ input/limit cũ:
`qa/results/memory-recovery.json`. Guard yêu cầu ≥16GiB free commit trước client, không bảo đảm ứng dụng khác
không dùng hết RAM/commit giữa lượt. Hai full-profile pilot mới vẫn bắt buộc.

K6 default summary-export từng chứa setup_data/JWT tài khoản thử. Đã đính chính, bỏ trường ngoài metrics
khỏi 13 summary, giữ nguyên metrics và cập nhật hash. 120 JWT từng push đều hết hạn, muộn nhất
06:33:56Z ngày 08/12/2026; JWT muộn nhất bị API từ chối 401. Không signing key bị xuất.
Không rewrite history nên token test hết hạn còn trong Git history. `handleSummary` và exporter mới chỉ giữ metrics;
finite network-none k6 smoke đạt. Xem `qa/results/research-privacy-recovery.json` để đối chiếu hash và phép kiểm.

## 5. Thí nghiệm

Đã hoàn tất đúng 30 lượt, 5 lần cho mỗi tổ hợp, tại commit đo `f951ff7`.
Đối soát 9.000 ID duy nhất, 9.000 terminal đúng fixture; không thiếu/trùng tuple, 0 mismatch,
0 false TLE, 0 system error khi chấm. Max sampler gap 12,498411s (<15s), max schedule lag 21ms (<1000ms).
Lỗi HTTP request và lỗi quan sát từng lượt được giữ trong raw/receipt, không gọi chúng là bằng 0.

| Kịch bản | Mode | p95 E2E (s), median [min–max] | Max pending median | Ready pod-phút median |
|---|---|---:|---:|---:|
| Tải đều | Fixed | 8,599 [7,610–10,276] | 5 | 11,082 |
| Tải đều | CPU-HPA | 7,633 [7,621–30,625] | 3 | 23,085 |
| Tải đều | KEDA | 11,232 [8,454–12,299] | 8 | 11,789 |
| Dồn cuối | Fixed | 196,525 [155,710–301,746] | 142 | 14,417 |
| Dồn cuối | CPU-HPA | 153,581 [133,606–534,678] | 129 | 22,750 |
| Dồn cuối | KEDA | 128,998 [124,965–237,615] | 118 | 18,750 |

Mỗi ô p95 là trung vị của 5 p95 theo lượt; không gộp 1.500 bài thành một mẫu lớn.

![Toàn bộ 5 lần lặp: p95 và Ready pod-phút](../research/results/matrix-30-20261209/results.png)
KEDA có median p95 thấp nhất ở tải dồn trong lab này, nhưng không tốt nhất ở tải đều.
Lượt CPU-HPA/late p95 534,678s vẫn được giữ nguyên; không loại lượt chậm để cải thiện kết luận.
`paired-differences.csv` giữ chênh lệch HPA/KEDA so fixed theo cùng profile/seed/repeat, chỉ mô tả.
Không kết luận ý nghĩa thống kê, production hoặc quan hệ nhân quả từ lab shared với n=5.

Bốn lượt trước shutdown và 26 lượt sau phục hồi được nối theo protocol 30 gốc, không chạy lại lượt đạt.
Runtime memory, image/resources và toàn bộ invariant khớp; source bộ đo không đổi. Adapter chỉ lọc lịch còn thiếu.
Lượt chuẩn bị bị ngắt chưa nộp bài được lưu riêng, không tính là trial. Có lỗi task logon/finite TLS preflight
trước khi load được khởi chạy; đều được giữ trong lịch sử phục hồi.
Từ giữa lượt thứ 5 có thêm bộ đếm Monitor READ ONLY mỗi 15s theo yêu cầu người dùng; chưa chứng minh zero overhead.
Phân biệt quan sát phụ này với các cấu hình cố định đã so khớp; không khẳng định mọi nhiễu host đều được kiểm soát.

Dữ liệu gọn, nguồn phục hồi và hướng dẫn phát lại: [matrix-30-20261209](../research/results/matrix-30-20261209/README_VI.md).
Hai pilot cùng phiên bản trước ma trận: [fixed/steady](../research/results/pilot-memory-fixed-steady-20261208/README_VI.md),
[KEDA/late](../research/results/pilot-memory-keda-late-20261208/README_VI.md). Pilot không tính vào 30 lượt.
Lịch sử lượt bị loại/gián đoạn vẫn ở research/results, gồm false TLE khi host cạn commit trong cohort cũ.
Không trộn 5 lượt thuộc cohort `7df8209` trước đổi môi trường vào 30 lượt chính thức này.

Thiết kế fixed/CPU-HPA/KEDA × steady/late, 5 repeat, seed 42; mỗi round dùng chung seed cho 6 tổ hợp,
order ngẫu nhiên có thể tái lập, seeds 43–47. Mỗi run 300 submission, khác số HTTP request gồm login/poll.
Steady 300/600s; late 60/480s + 240/120s; 20 user, public rate 10/min không tắt.
Corpus tải 6 lời giải sample-sum: 90 Python AC/75 C AC/60 CPP AC/30 Py WA/15 C CE/30 Py TLE;
khác bộ 30 bài QA.

Ba mode độc quyền. Trước tải queue/inflight 0, worker/backend desired/Ready 1 và DB không queued/running.
Đo tới queue 0/worker 1 ổn định 50s và ≥50s sau xác nhận container client terminal. Không flush DB/Redis.
TLS CA/hostname thật qua Ingress, không insecure flags. Client 1 CPU/1GiB/pids128/read-only/nonroot.
Observer request 10m/32Mi, limit 100m/64Mi; SA chỉ GET 2 Deployment, Redis ACL đọc LLEN, không Secret/write/job.
Agent timestamps mỗi 5s, giữ raw/window; max gap 15s, max schedule lag 1000ms; missing không biến thành 0.
DB CSV giữ microseconds, quantile nội suy `(n-1)*p`; E2E từ created_at tới finished_at,
wait từ created_at tới started_at.

Max pending là đỉnh quan sát; Ready pod-phút tích phân hình thang, không phải hóa đơn cloud.
First-sample→Ready2 khác desired2→Ready2; không tự thành latency quyết định autoscaler.
Null nếu chưa quan sát scale. Chỉ mô tả trên lab shared, không suy ra production hoặc nhân quả từ n=1.

## 6. Tái lập và việc ngoài đợt

Dựng/khôi phục đúng profile/PVC và build/load/rollout theo `docs/remediation-handover.md`;
đoạn nói frontend chỉ là landing ở tài liệu cũ là lịch sử trước đợt Web này.
API/queue/schema: `docs/api.md`, `docs/worker-contract.md`, `docs/database.md`, `contracts/`.
Connection/Secret local không đưa vào Git; không seed production.
Chạy `tools/check_problem_bank.py`, `tools/verify_bank_api.py`, `tools/check_memory_recovery.py`
chỉ khi lab idle, không cùng benchmark. Chi tiết `load-tests/RESEARCH_VI.md`, `docs/scaling-modes.md`.

Rà soát thời gian: [research-timing-review.md](research-timing-review.md). Không có build/install/seed lặp;
giữ đủ 300 phút tải danh định, drain và quy tắc ổn định. Có 4,998s trễ so với mẫu đủ điều kiện ở một lượt,
không phải bằng chứng cho khoảng nghỉ cố định tùy tiện. Không chạy lại 4 lượt hợp lệ sau reboot.

```powershell
python -X utf8 tools/research_background.py --start --pipeline all --seed 42 --repeats 5
python -X utf8 tools/export_research_evidence.py audit/logs/research-matrix/protocol-<id>.json --head <sha> --output research/results/<new-archive>
python -X utf8 tools/verify_research_evidence.py research/results/<new-archive>
```

Launcher Windows detached/mutex/giữ thức tạm, không đổi power plan. State/logs local ignored.
Đối chiếu PID/CreationDate/CommandLine và Docker thực; progress file/timeout quan sát không chứng minh tiến trình chết.
Không sửa source/đổi image/quota khi đang đo. Export dữ liệu số/gzip raw đã lọc credentials,
SHA đối chiếu Git bytes; `--allow-incomplete-report` chỉ báo rõ incomplete, không biến thiếu thành pass.

Vault/mã hóa/OPA, khảo sát lớp và bài báo chưa được coi hoàn thành; cần thống nhất người phụ trách.
Không quy trách nhiệm cá nhân từ commit count hoặc lỗi môi trường. Công dùng được Web/API/bộ đề và QA đã kiểm;
ma trận đã đủ 30 receipt đạt và phát lại offline. CI của commit bàn giao cuối được ghi trong GitHub Actions.

## 7. Các mốc và giới hạn bàn giao

Các commit đã push: `4cac7e4` Web; `f53dc44` bộ 30 bài; `b888e62` timeout/phiên;
`a9794e6` API bank/full sandbox; `6f5b3cf` near-limit/cleanup; `12bc1ec` danh mục 37 skip;
`6533453` sampler trong cluster; `5efc57e` launcher tách terminal; `7df8209` Git guard;
`f951ff7` phục hồi bộ nhớ, bảo vệ summary và công cụ phát lại. Commit đo vẫn là `f951ff7`,
không gán kết quả benchmark cho commit tài liệu tạo sau khi đo.

Công có thể dùng Web/API, 31 đề gồm 30 bài mới và corpus QA; dùng bộ số liệu 30 lượt cho báo cáo có nêu giới hạn.
Còn giới hạn: chưa browser/mobile visual E2E, logout chưa revoke JWT, memory maxRSS không hard per-test cgroup,
local lab dùng chung host, phục hồi sau shutdown và thay đổi Monitor phụ giữa lượt 5; không thay nghiệm thu production.
Mã hóa/Vault/OPA, khảo sát lớp và bài báo cần thống nhất người phụ trách, không tự coi đã hoàn thành.
