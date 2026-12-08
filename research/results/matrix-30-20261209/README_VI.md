# Ma trận chính thức: 30 lượt, 9.000 bài nộp

Hoàn tất lúc **01:58 ngày 09/12/2026 (Asia/Saigon)**. Commit đo:
`f951ff7ed075f7dd35ed61973bb5ee01f575b35d`.
Thiết kế fixed/CPU-HPA/KEDA × steady/late × 5 lần lặp, seed thiết kế 42.
Seed workload 43–47 dùng chung cho sáu tổ hợp trong mỗi round; thứ tự nằm trong `protocol.json`.
Không rút thời lượng và không chạy tải song song trên lab.

Đã kiểm đủ 30 tuple, 5 lượt/tổ hợp, không thiếu/trùng; **9.000 submission ID duy nhất, 9.000 kết quả đúng fixture,
0 mismatch, 0 false TLE, 0 system error khi chấm**. Đây không phải số HTTP request hay số verdict AC.
Một số lượt có lỗi HTTP request; `runs.csv` giữ tỷ lệ thật. Max gap sampler 12,498411s < 15s;
max lag lịch nộp 21ms < 1000ms. Mỗi lượt đều có raw/window/CSV và hoàn tất drain.

## Kết quả mô tả

Mỗi ô p95 là **trung vị của 5 p95 theo lượt**, kèm min–max; không gộp 1.500 bài thành một phân phối chung.

| Kịch bản | Mode | p95 E2E (giây), median [min–max] | Max pending, median | Ready pod-phút, median |
|---|---|---:|---:|---:|
| Tải đều | Fixed | 8,599 [7,610–10,276] | 5 | 11,082 |
| Tải đều | CPU-HPA | 7,633 [7,621–30,625] | 3 | 23,085 |
| Tải đều | KEDA | 11,232 [8,454–12,299] | 8 | 11,789 |
| Dồn cuối | Fixed | 196,525 [155,710–301,746] | 142 | 14,417 |
| Dồn cuối | CPU-HPA | 153,581 [133,606–534,678] | 129 | 22,750 |
| Dồn cuối | KEDA | 128,998 [124,965–237,615] | 118 | 18,750 |

Trong lab này, KEDA có median p95 thấp nhất ở tải dồn, nhưng không tốt nhất ở tải đều.
CPU-HPA có một lượt chậm 534,678s và giảm worker khi queue còn backlog; lượt hợp lệ này được giữ nguyên.
Không từ bảng này khẳng định ưu thế phổ quát, ý nghĩa thống kê, HA, chi phí cloud hoặc quan hệ nhân quả.
Ready pod-phút là tích phân số Ready từ mẫu, không phải hóa đơn. Backend HPA vẫn hoạt động với cùng policy;
Windows/Docker dùng chung host, cache và ứng dụng khác có thể gây nhiễu.

`runs.csv` giữ toàn bộ 30 số đo; `paired-differences.csv` so HPA/KEDA với fixed theo cùng profile/repeat/seed,
chỉ là chênh lệch mô tả. `matrix-summary.json` giữ median/range, cấu hình cố định và lịch sử trial khác.
First-sample→Ready2 khác desired2→Ready2; cả hai không phải latency quyết định scaler thuần.
Null nghĩa không quan sát Ready≥2, không phải 0 giây.

## Gián đoạn và nối tiếp

Bốn lượt đầu đủ bằng chứng trước khi người dùng tắt máy. Lượt chuẩn bị HPA/steady bị ngắt chưa có
conditions/client, không tính thành lượt đo. Sau phục hồi, chỉ pagefile F 64GiB hoạt động; commit limit,
registry và RAM vật lý khớp bản cũ. Quota node 2 CPU/6GiB, image ID, resources, backend HPA, CA, client,
metrics-server, runtime kernel và hash phép đo đều khớp.

Adapter chỉ lọc 4 tuple đã phát lại hợp lệ, giữ 26 tuple thiếu theo thứ tự protocol gốc; chạy nguyên
controller `f951ff7` bằng runpy, không sửa app/bộ đo/giới hạn. `recovery/` giữ plan, SHA, source snapshot,
preflight và state terminal. Snapshot là chứng cứ lịch sử, không phải hướng dẫn chạy trực tiếp tại archive.

Task logon ban đầu lỗi launcher; lần phục hồi đầu lỗi finite TLS preflight trước tải. Các lỗi được công bố,
không gán thành lượt tải lỗi. Sửa launcher để không tạo console và retry preflight có giới hạn, vẫn phải đạt
đủ kiểm tra; sau đó 26 lượt chạy thành công. Không reboot/đổi pagefile thêm sau yêu cầu cuối của người dùng.

Người dùng yêu cầu bộ đếm live trong Monitor giữa lượt thứ 5. Từ 13:02:07Z ngày 08/12 có thêm truy vấn
DB READ ONLY mỗi 15s, timeout SQL 1s. Đây là quan sát phụ, **chưa chứng minh zero overhead**, không có
trong 4 lượt trước; giữ disclosure/source trong `recovery/`. Đếm live không thay dữ liệu nghiệm thu.
Không tuyên bố mọi hoạt động quan sát giữa hai phiên hoàn toàn giống nhau; các cấu hình cố định đã so khớp vẫn đúng.

## Phát lại

```powershell
python -X utf8 tools/verify_research_evidence.py research/results/matrix-30-20261209
```

Verifier kiểm SHA, giải nén, phát lại raw/window/CSV, 300 ID/verdict/timeline và p50/p95 DB từng lượt,
so cấu hình cố định và đủ 30 receipt. E2E = finished_at − created_at; quantile nội suy `(n−1)×p` trên DB microseconds.
Window từ mẫu trước client launch tới mẫu đầu thỏa queue 0/worker 1 ổn định 50s và ≥50s sau client terminal.
Raw startup/idle ngoài window vẫn được giữ trong JSONL gzip; giữ cả lỗi quan sát và HPA diagnostic nếu có.

Archive số liệu khoảng 1,5MB trước khi thêm provenance, không gồm log ứng dụng nặng. Manifest `sha256.json`
được chốt trước commit. Summary chỉ có metrics, không setup_data/JWT; DB chỉ metadata và hash fixture,
không source, input hay expected output ẩn. Sáu lời giải sample-sum dùng tải khác bộ 30 bài dùng QA.
Gzip deterministic, Git binary để không đổi xuống dòng.

Pilot và lượt bị loại trước đó vẫn ở thư mục riêng trong `research/results`, không tính vào 30 lượt chính thức.
False wall TLE khi host cạn commit ở cohort cũ được công bố tại `incomplete-matrix-20261208`, không dựng lại pass.
Mã hóa/Vault/OPA, khảo sát lớp, bài báo và kiểm chứng production nằm ngoài nghiệm thu này.
