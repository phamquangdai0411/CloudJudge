# Thử nghiệm gVisor + Isolate (Giai đoạn 1, Bước 1.0)

Mục tiêu: trả lời câu hỏi "Worker chạy mã sinh viên trong sandbox nào, trên Kubernetes thế nào?" bằng **số đo thật**
trước khi viết Worker. Kịch bản và Dockerfile dùng để đo: [`spikes/gvisor-isolate/`](spikes/gvisor-isolate/).

**Điều kiện đo (2026-12-05)**: GitHub Codespaces 2 vCPU, kernel `6.8.0-1070-azure`, cgroup v2; minikube v1.39.0,
Kubernetes v1.37.0, containerd 2.3.4, 1 node; gVisor `release-20261130.0`; Isolate v2.7 (biên dịch từ mã nguồn,
Debian trixie). Mỗi số đo là một lần chạy (overhead: trung bình 20 lần) — chỉ mang tính so sánh tương đối.

## Thử A — gVisor trên minikube

| Câu hỏi | Kết quả |
|---|---|
| Addon `gvisor` của minikube dùng được không? | **Không ngay**: addon tải từ đường dẫn `releases/release/latest/x86_64/runsc` đã bị bỏ, lưu **trang lỗi XML (205–224 byte)** thành file chương trình → Pod kẹt `ContainerCreating`, lỗi `exec format error` |
| Cách sửa | Tải bản cố định `20261130.0/x86_64/gvisor.tar.bz2`, kiểm tra SHA-512, `docker cp` `runsc`, `containerd-shim-runsc-v1`, `gvisor-bin/` vào `/usr/bin` của node (addon vẫn giữ để cấu hình containerd + RuntimeClass) |
| Pod có chạy trên kernel giả? | **Có**: `uname -r` = `4.19.0-gvisor` (Pod thường: `6.8.0-1070-azure`); `dmesg` in "Starting gVisor..." |
| Thời gian sẵn sàng (busybox, image có sẵn) | ~1,1 s (1 lần đo) |
| Tài nguyên lúc rảnh (`kubectl top`) | 1m CPU, 3Mi RAM (Pod thường: 0m, 0Mi). Có thể thấp hơn thực tế vì một phần tiến trình gVisor không được tính vào Pod |

## Thử B — Isolate (cgroup v2) trong container thường (runc), privileged

Cần: `--privileged`, cgroup namespace riêng, và chuyển tiến trình khỏi cgroup gốc để bật controller cho nhánh con
(`cg-setup.sh`).

| Ca thử | Docker | Pod minikube |
|---|---|---|
| `sum.c` / Python đúng | OK, output `7` | OK, output `7` |
| Vòng lặp vô hạn, `--time=1` | `TO` (1,10 s) | `TO` (1,04 s) |
| `sleep 30`, `--wall-time=3` | `TO` (wall 3,10 s) | `TO` (wall 3,10 s) |
| Cấp phát vô hạn, `--cg-mem=64MB` | `SG` + `cg-oom-killed:1` (→ MLE rõ ràng) | — |
| Chia cho 0 (`gcc -O2`) | `SG`, tín hiệu 4 (trình biên dịch sinh lệnh bẫy) | `SG`, tín hiệu 4 |
| Overhead `init + run(true) + cleanup` | ~11 ms | ~7 ms |

**Phát hiện**: dùng lại cùng một box thì thống kê cgroup của lần trước còn sót (lần chạy Python thành công vẫn báo
`cg-oom-killed:1`). → Worker phải `--init`/`--cleanup` box mới cho mỗi lần chạy.

## Thử C — Isolate bên trong gVisor

| Câu hỏi | Kết quả |
|---|---|
| Isolate chế độ cgroup (`--cg`) | **Không được**: gVisor chỉ giả lập cgroup **v1**; `mount -t cgroup2` → `unknown filesystem type`. Isolate 2.x bắt buộc v2 |
| Isolate không cgroup, box trên ổ gốc của container | **Không được**: `Unexpected mountpoint` — overlay của gVisor trả `st_dev` khác nhau cho từng file, kiểm tra an toàn của Isolate từ chối |
| Isolate không cgroup, box trên **tmpfs** | **Được** |
| `sum.c`, Python | OK, output `7` |
| Vòng lặp vô hạn | `TO` (1,05 s) |
| Fork bomb, `--processes=1` hoặc `8` | Bị chặn (`TO`), không còn tiến trình sót trong Pod |
| Cấp phát vô hạn, `--mem` (RLIMIT_AS) 64 / 128 / 256 MB | 64, 128 MB: **chương trình không khởi động được** (`execve: Cannot allocate memory`); 256 MB: dừng ở max-rss ~118 MB. Giới hạn bộ nhớ ảo **không chính xác** trong gVisor |
| Overhead `init + run(true) + cleanup` | ~46–71 ms (gấp ~5–7 lần runc) |

## Privileged trong runc và trong gVisor

Isolate cần Pod privileged ở cả hai cách. Kiểm tra ngay trong Pod privileged:

| | Mount ổ đĩa máy chủ (`/dev/sda1`) | Ghi tham số kernel máy chủ (`/proc/sys/vm/drop_caches`) |
|---|---|---|
| runc | **Được** — đọc được file của máy chủ | **Được** |
| gVisor | Không | Không |

→ Pod privileged trên runc gần như ngang quyền root máy chủ: nếu mã độc thoát Isolate là chiếm được node.
Trong gVisor, "privileged" chỉ có nghĩa bên trong kernel giả.

## Các phương án

| | P1: runc + Isolate cgroup v2 | P2: gVisor + Isolate không cgroup | P3: gVisor, không Isolate |
|---|---|---|---|
| Lớp bảo vệ | 1 (Isolate) — Pod privileged thật | 2 (Isolate + gVisor) | 1 (gVisor) |
| MLE | Chính xác (`cg-oom-killed`) | Gần đúng: RLIMIT_AS rộng + so `max-rss` với giới hạn | Chỉ giới hạn cả Pod |
| TLE, fork bomb | Có | Có | Phải tự cài (`prlimit`, timeout) |
| Overhead mỗi lần chạy | ~7 ms | ~50–70 ms | thấp nhất |
| Khớp đề cương (gVisor) | Không | **Có** | Có |

**Quyết định (2026-12-05): chọn P2** — ghi tại `docs/architecture.md` (ADR-04).

## Kết quả sau khi cài đặt P2 (Giai đoạn 1 của Đại)

Điều kiện đo chung: Codespaces 2 vCPU / 8 GB; minikube v1.39 driver docker (`--cpus 2`, `--memory 5g`), 1 node,
K8s v1.37, gVisor `release-20261130.0`, Isolate v2.7, image Worker `--target runtime`.

### Cách cài trong Worker

- Pod `runtimeClassName: gvisor`, container `privileged` + `runAsUser: 0` (chỉ có nghĩa trong kernel giả của gVisor;
  gVisor không thực hiện setuid nên Isolate phải chạy bằng root).
- `entrypoint.sh` mount tmpfs cho `/var/local/lib/isolate` và `/run/isolate` (emptyDir `medium: Memory` trong gVisor
  vẫn là 9p nên không dùng được).
- Giới hạn bộ nhớ: `--mem` = `memory_limit_kb` + 262 144 KB đệm; MLE khi `max-rss` > `memory_limit_kb`.
- Mỗi test chạy trong **box mới** (tránh thống kê sót từ lần trước).

### Kiểm thử

| Bộ test | Kết quả |
|---|---|
| Toàn bộ test Worker trong Pod gVisor (`--target test`, `CJ_SANDBOX_TESTS=1`) | 100/100 pass (83 chức năng + 17 tấn công) |
| Consumer với Redis thật bật ACL (`test_consumer_redis.py`) | Pass, gồm tiêu chí 3.4 (Worker chết → job chấm lại) |

### Cold start (scale 0 → 1, job `sample-sum` C hoặc Python)

| Lần | Đẩy job → `started` | Đẩy job → `completed` |
|---|---|---|
| 1 | 8,8 s | 9,5 s |
| 2 | 5,2 s | 6,2 s |
| 3 | 5,9 s | 6,6 s |

Các lần đo trên dùng image 550 MB, chưa tối ưu. Xem mục "Làm gọn image và giảm cold start" bên dưới.

### Làm gọn image và giảm cold start

Đo bên trong Pod gVisor (`date +%s%N` quanh từng lệnh, 2 lần liên tiếp) cho thấy cold start tốn chủ yếu ở
**khởi động Python**, không phải ở tải image (image đã nạp sẵn vào node, `imagePullPolicy: IfNotPresent`).
Nguyên nhân: image `python:3.13-slim` không kèm `.pyc` của thư viện chuẩn (633 file `.py`, 0 file `.pyc`), rootfs
chỉ đọc + `PYTHONDONTWRITEBYTECODE=1` ⇒ mỗi lần khởi động phải biên dịch lại `asyncio`, `zipfile`... từ mã nguồn.

Thay đổi trong `grading-worker/Dockerfile`:
- `python -m compileall` thư viện chuẩn lúc build.
- Bỏ phần gcc không bao giờ dùng (lệnh biên dịch cố định `-O2`, không `-flto`/`-fsanitize`/`-static`): `lto1`,
  thư viện sanitizer, thư viện C++ tĩnh, `gprofng`; bỏ `pip` và tài liệu khỏi runtime.

| Bước khởi động (ms, lần 1 / lần 2) | Trước | Sau |
|---|---|---|
| `python3 -c pass` | 212 / 74 | 102 / 78 |
| `import redis` | 2175 / 875 | 823 / 443 |
| `import jsonschema` | 567 / 581 | 462 / 260 |
| Nạp 2 JSON Schema | 727 / 630 | 409 / 399 |
| Tự kiểm tra sandbox (gồm import) | 1057 / 656 | 320 / 490 |

| | Trước | Sau |
|---|---|---|
| Image runtime (`docker images`, chưa nén / nén) | 550 MB / 141 MB | **450 MB / 114 MB** |
| Cold start: lệnh scale 0→1 → log "bắt đầu nhận job" | 6,8 / 4,3 / 4,2 s (TB 5,1 s) | 4,2 / 3,7 / 2,7 / 3,7 / 3,3 s (TB 3,5 s) |
| Trong đó: container chạy → Worker sẵn sàng | 3,6 / 3,3 / 2,4 s | 2,4 / 2,5 / 2,1 / 2,9 / 2,2 s |

Cách đo cold start: KEDA tạm dừng (`paused-replicas`), `kubectl scale` 0→1, theo dõi log mỗi 0,2 s; mốc K8s
(`creationTimestamp`, `startedAt`) chỉ chính xác tới giây nên số liệu có sai số ~±1 s. Kiểm tra lại sau khi đổi
image: 111 test Worker pass trong Pod gVisor (3 test cần Redis riêng được bỏ qua — đã pass ở lần chạy riêng);
23 job nặng với 1 Worker → 23 `accepted` trong 32,5 s (trước: 31,2 s); 5 job Python → 5 `accepted`.

Phần còn lại (~2–3 s) chủ yếu là khởi động Pod gVisor và import `redis` (redis-py tự nạp `redis.asyncio` →
`asyncio`). Chưa thử thêm.

### Thông lượng: 23 job CPU nặng

Job: C, vòng lặp 3·10⁸ lần, 3 test/job (~0,4 s CPU/test), `time_limit` 3000 ms. Thời gian tính từ lúc bắt đầu đẩy
job đến lúc có `completed` cuối cùng; đẩy job mất 0,3–0,4 s.

| Cấu hình | Lần | Xong job cuối | Số Worker | Verdict |
|---|---|---|---|---|
| 1 Worker cố định, đã chạy sẵn (KEDA `paused-replicas: 1`) | 1 | **31,2 s** | 1 | 23 `accepted` |
| KEDA 0→5, bắt đầu từ 0 Pod | 1 | 43,6 s | tối đa 4 | 23 `accepted` |
| KEDA 0→5, bắt đầu từ 0 Pod | 2 | 53,3 s | tối đa 5 | 23 `accepted` |

**Nhận xét (trung thực)**: trên minikube 1 node **2 CPU**, scale ngang **không** làm nhanh hơn với job thuần CPU —
còn chậm hơn. Lý do: thêm Pod không thêm CPU; 2 lõi phải gánh cả control plane, Redis, KEDA và tất cả Worker;
mỗi Pod gVisor mới tốn thêm CPU lúc khởi động (cold start ~5–9 s). Cơ chế scale của KEDA vẫn đúng (0→5→0), nhưng
muốn chứng minh tăng **thông lượng** cần nhiều CPU hơn (nhiều node, hoặc máy nhiều lõi) — hoặc tải có nhiều thời gian
chờ I/O hơn. Chưa đo trên cấu hình nhiều node.

Ghi chú đo: một lần đo trước bị bỏ vì script đẩy job (`kubectl exec -i` từng dòng) thỉnh thoảng gửi chuỗi rỗng;
Worker đưa chuỗi đó vào `dead` đúng thiết kế. Script đã sửa để đẩy toàn bộ trong một lần exec.

### CPU time trong gVisor bị tính cả thời gian host giành CPU (2026-12-05)

**Hiện tượng**: KEDA lên 5 Worker (23 job C nặng, mã nguồn giống hệt nhau, giới hạn 3 s/test) → 22 `accepted` +
1 `time_limit_exceeded`. Ba test của job bị TLE đo được CPU time **680 ms, 3040 ms, 1350 ms**. Trên 232 lần chạy
test nặng còn lưu trong `cloudjudge:grading:results`: p50 1020 ms, p90 1920 ms, lớn nhất 3040 ms.

**Thí nghiệm có đối chứng** (cùng chương trình 300 triệu vòng lặp, `gcc -O2`, đo `ru_utime+ru_stime` của tiến
trình con, 6 lần mỗi điều kiện; "bị chiếm" = 2 tiến trình `yes` chạy trên host, **ngoài** sandbox):

| Nơi chạy | Rảnh: CPU / wall (ms) | Host bị chiếm 2 luồng: CPU / wall (ms) |
|---|---|---|
| Native (kernel host) | 120–209 / 121–272 | **205–226** / 354–714 |
| Pod gVisor (giống Worker) | 130–390 / 136–459 | **300–660** / 330–743 |

Native: CPU time gần như không đổi khi bị tranh CPU, chỉ wall tăng. gVisor: CPU time ≈ wall và tăng ~3 lần — gVisor
tính thời gian tác vụ ở trạng thái "đang chạy" trong sandbox, kể cả lúc luồng của sandbox bị host tạm dừng. Vậy
trong gVisor, `--time` của Isolate thực chất gần với giới hạn wall-time, và phụ thuộc tải của cả node.

**Xử lý** (`grader.py`, `WORKER_TLE_RERUNS`, mặc định 1): test bị TLE được chạy lại; chỉ kết luận TLE khi mọi lần
đều TLE. Bài lặp vô hạn thật vẫn TLE (tốn thêm 1 lần giới hạn thời gian). Đo lại cùng bài thử (23 job, 0→5 Worker):
**23/23 `accepted`**, 2 test TLE ở lần đầu được chạy lại và đạt (2,43 s và 2,53 s); CPU time các test: p50 1770 ms,
p90 2620 ms, lớn nhất 2870 ms — máy lúc đo tải nặng hơn lần trước (CPU PSI ~92%). **Giới hạn còn lại**: bài chạy sát giới
hạn vẫn có thể bị TLE khi node rất tải; cách triệt để trên cụm thật là node chấm riêng và mỗi Worker giữ trọn
1 CPU (requests = limits = 1, CPU Manager `static`) — không làm được trên minikube 2 vCPU (requests đã 81%).
