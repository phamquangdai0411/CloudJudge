# Ma trận chưa hoàn tất — dừng do thiếu bộ nhớ cam kết Windows

Protocol tại commit `7df8209`, seed 42, yêu cầu 30 lượt (5 lần cho mỗi tổ hợp).
Đã xác minh 5 lượt; lượt thứ 6 fixed/steady bị gián đoạn, 24 lượt sau chưa chạy.
**Không gọi đây là ma trận 30 lượt hoặc kết luận so sánh NCKH.**

| Mode/profile, repeat 1 seed 43 | Nhận/chấm xong | p50 DB (ms) | p95 DB (ms) | Max pending | Ready pod-phút |
|---|---:|---:|---:|---:|---:|
| KEDA/late | 300/300 | 144488.981 | 305690.416 | 168 | 24.755 |
| KEDA/steady | 300/300 | 806.907 | 7342.342 | 5 | 11.000 |
| HPA/late | 300/300 | 127693.808 | 237689.468 | 168 | 24.844 |
| Fixed/late | 300/300 | 123637.343 | 236963.184 | 165 | 15.167 |
| HPA/steady | 300/300 | 762.587 | 9333.436 | 5 | 23.330 |

Năm lượt này có 1.500 bài duy nhất, đều terminal đúng fixture; không mismatch/false TLE/system error.
Raw/window/CSV và quantile DB được phát lại độc lập. Cấu hình, images, quota, rate limit, CA và
phiên bản phép đo đồng nhất giữa năm lượt. Các số này là quan sát từng lượt, mỗi ô chỉ n=1;
không đủ để kết luận HPA/KEDA hơn fixed. `paired-differences.csv` chỉ mô tả cặp late có đủ ba mode.

## Lượt lỗi được giữ nguyên

`20261208t072723z-fixed-steady-1-b18b0f` nhận 235/300 bài trước khi dừng client.
Sau drain, 235/235 terminal; có một false TLE của fixture python-ac, không system error.
Test 3 ghi CPU240ms và `Time limit exceeded (wall clock)`; hai test đầu accepted.
Controller thất bại ở CreateProcess/kubectl logs với WinError1455. Windows Event2004 cùng giai đoạn
ghi nhận thiếu bộ nhớ ảo; lần đọc ngay sau lỗi còn259668KiB free virtual memory.
Đây là bằng chứng đồng thời, chưa chứng minh thiếu bộ nhớ là nguyên nhân duy nhất của false TLE.
Thiếu end/terminal confirmation của cửa sổ đo nên lượt này không đủ điều kiện và không có receipt pass dựng lại.
Xem recovery-analysis/host-failure/raw trong thư mục lượt lỗi. Không đổi time limit để che mismatch.

Công cho phép tăng bộ nhớ; pagefile F được đặt64GiB và runtime đã nhận ngay, không reboot.
Giữ quota node2CPU/6GiB, không đổi app image. Bằng chứng ở `qa/results/pagefile-recovery.json` và
kiểm mục tiêu33/33 tại `qa/results/memory-recovery.json`. Cần hai pilot mới và một ma trận mới cùng
điều kiện bộ nhớ; không ghép năm lượt trước thay đổi với những lượt sau thành đủ30.

## Phát lại và phạm vi

```powershell
python -X utf8 tools/verify_research_evidence.py research/results/incomplete-matrix-20261208
```

`sha256.json` xác nhận byte từng artifact; gzip deterministic, LF canonical và được Git coi binary.
`samples.csv.gz`, `observer-raw.jsonl.gz`, `submissions-with-corpus.csv.gz` đủ phát lại cửa sổ đo,
trạng thái fixture và p50/p95 DB. Dữ liệu số của lượt lỗi là `recovered-submissions.csv.gz`;
không chứa mã nguồn, tài khoản, JWT, password, chứng thư riêng hoặc log ứng dụng.
`matrix-summary.json` giữ danh mục trial khác, incomplete/missing/extra và `complete=false`.
README không nằm trong manifest vì được viết sau lúc export; manifest bao phủ các artifact số.

E2E tính từ created_at tới finished_at, quantile nội suy `(n-1)*p`; không gộp bài của nhiều lượt để
giả lập số lần lặp. Max queue là max pending quan sát được, không phải đỉnh liên tục đã chứng minh.
Ready pod-phút dùng hình thang từ samples; không phải hóa đơn cloud. Thời gian từ desired2 tới Ready2
chỉ là trễ sẵn sàng quan sát được với chu kỳ5s; trường scale_to_2_ready_s cũ tính từ mẫu đầu,
không phải trễ quyết định CPU/queue. Trống/null nếu chưa quan sát Ready>=2.
Corpus tải gồm sáu lời giải sample-sum, khác bộ30bài dùng QA độ đúng. Lab shared Windows/Docker,
quota2CPU/6GiB; không suy rộng sang production, HA hoặc chi phí thực tế.
