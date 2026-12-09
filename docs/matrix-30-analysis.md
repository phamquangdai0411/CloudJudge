# Kiểm tra độc lập ma trận 30 lượt (fixed / CPU-HPA / KEDA)

Tài liệu này **không đo lại** gì. Nó kiểm tra số liệu đã công bố trong
[`research/results/matrix-30-20261209`](../research/results/matrix-30-20261209/README_VI.md) bằng cách tính lại từ dữ liệu
gốc, và ghi rõ điều gì có thể và không thể rút ra. Mọi bảng dưới đây được sinh bằng script từ `runs.csv` và
`paired-differences.csv`, không chép tay.

## 1. Đã kiểm tra những gì (2026-12-09)

| Kiểm tra | Kết quả |
|---|---|
| `python -X utf8 tools/verify_research_evidence.py research/results/matrix-30-20261209` (Linux, Python 3.12) | thoát 0; 296 checksum khớp; 30 lượt được phát lại; `matrix_complete: true`. Verifier chỉ xác nhận dữ liệu lưu giữ nhất quán, không chạy lại ứng dụng |
| Số dòng và định danh | 30 dòng, 30 `run_id` khác nhau, đúng 5 lượt cho mỗi tổ hợp trong 6 tổ hợp |
| Tổng bài nộp | 9.000 `accepted` = 9.000 `terminal`; `mismatch` = 0, `false_tle` = 0, `system_errors` = 0 (cộng trên cả 30 dòng) |
| Điều kiện đo | max lag lịch nộp 21 ms (< 1000 ms); max khoảng trống lấy mẫu 12,498 s (< 15 s) |
| Seed workload | lượt *n* của mọi tổ hợp dùng chung seed 42+*n* (43–47) |
| Bảng "Kết quả mô tả" trong `README_VI.md` | tính lại trung vị/min/max p95, trung vị max pending và Ready pod-phút: **cả 18 ô khớp** |
| Lỗi HTTP | chỉ 1/30 lượt có lỗi HTTP: `hpa`/`late` lượt 1, tỉ lệ 0,048% (README viết "một số lượt"; thực tế là một lượt) |

Cách tính: p95 mỗi lượt lấy từ cột `e2e_p95_ms` (không gộp 1.500 bài của một tổ hợp thành một phân phối);
trung vị trên 5 lượt của tổ hợp.

## 2. Tóm tắt theo tổ hợp (tính lại)

| Kịch bản | Mode | p95 E2E (s), trung vị [min–max] | Max pending, trung vị | Ready pod-phút, trung vị |
|---|---|---:|---:|---:|
| Tải đều | Fixed | 8,599 [7,610–10,276] | 5 | 11,082 |
| Tải đều | CPU-HPA | 7,633 [7,621–30,625] | 3 | 23,085 |
| Tải đều | KEDA | 11,232 [8,454–12,299] | 8 | 11,789 |
| Dồn cuối | Fixed | 196,525 [155,710–301,746] | 142 | 14,417 |
| Dồn cuối | CPU-HPA | 153,581 [133,606–534,678] | 129 | 22,750 |
| Dồn cuối | KEDA | 128,998 [124,965–237,615] | 118 | 18,750 |

## 3. p95 từng lượt (giây)

| Kịch bản | Mode | Lượt 1 | Lượt 2 | Lượt 3 | Lượt 4 | Lượt 5 |
|---|---|---:|---:|---:|---:|---:|
| Tải đều | Fixed | 7,6 | 10,0 | 8,6 | 10,3 | 8,5 |
| Tải đều | CPU-HPA | 30,6 | 7,9 | 7,6 | 7,6 | 7,6 |
| Tải đều | KEDA | 12,0 | 10,1 | 12,3 | 11,2 | 8,5 |
| Dồn cuối | Fixed | 301,7 | 170,9 | 196,5 | 210,2 | 155,7 |
| Dồn cuối | CPU-HPA | 534,7 | 153,6 | 176,2 | 133,6 | 148,1 |
| Dồn cuối | KEDA | 237,6 | 129,0 | 163,6 | 125,0 | 126,3 |

## 4. Chênh lệch ghép cặp so với Fixed (cùng seed, cùng lượt)

Δ < 0 nghĩa là mode đó có p95 thấp hơn Fixed ở cùng lượt. Số tính từ `paired-differences.csv`.

| Kịch bản | Mode | Δ p95 so với Fixed (giây), lượt 1→5 | Δ Ready pod-phút so với Fixed, lượt 1→5 |
|---|---|---|---|
| Tải đều | CPU-HPA | +23,0, −2,2, −1,0, −2,6, −0,9 | +12,0, +11,0, +11,7, +12,7, +12,8 |
| Tải đều | KEDA | +4,4, ≈0 (+0,007), +3,7, +1,0, ≈0 (−0,04) | +0,9, ≈0, +0,7, +1,4, ≈0 |
| Dồn cuối | CPU-HPA | +232,9, −17,3, −20,3, −76,6, −7,6 | +13,2, +8,7, +8,5, +6,6, +7,5 |
| Dồn cuối | KEDA | −64,1, −41,9, −32,9, −85,2, −29,4 | +6,0, +4,3, +5,3, +4,0, +4,7 |

## 5. Có thể mô tả (đều đã thấy trong các bảng trên và `runs.csv`)

- **Dồn cuối**: KEDA có p95 thấp hơn Fixed ở cả 5 cặp (−29,4 đến −85,2 s); CPU-HPA thấp hơn ở 4/5 cặp, ngoại lệ là lượt 1
  (p95 534,7 s, cao hơn Fixed 232,9 s). Trung vị p95 xếp KEDA < CPU-HPA < Fixed, nhưng khoảng min–max của ba mode chồng lấn nhau.
  Ở mọi lượt dồn cuối của CPU-HPA và KEDA, mốc Ready ≥ 2 Pod Worker rơi vào khoảng 505–580 s (cột `scale_to_2_ready_s`), tức gần cuối cửa sổ 10 phút.
- **Tải đều**: KEDA không thấp hơn Fixed: Δ p95 từ ≈0 đến +4,4 s ở cả 5 cặp. Hai trong năm lượt KEDA (lượt 2 và 5) không bao giờ tăng quá 1 Worker
  (`max_worker_ready` = 1) nên về thực chất là cấu hình Fixed; ba lượt còn lại có 2 Worker. CPU-HPA có trung vị p95 thấp nhất (7,6 s) và một lượt chậm
  (lượt 1: 30,6 s, +23,0 s so với Fixed); bốn lượt còn lại thấp hơn Fixed 0,9–2,6 s.
- **Ready pod-phút** (tích phân số Pod Worker Ready từ các mẫu, không phải hóa đơn): CPU-HPA cao hơn Fixed ở mọi cặp (6,6–13,2 pod-phút);
  KEDA cao hơn Fixed 4,0–6,0 ở dồn cuối và 0–1,4 ở tải đều.
- Hai lượt chậm nhất của CPU-HPA (tải đều và dồn cuối) đều là **lượt 1**. Chỉ ghi nhận sự trùng hợp; chưa có thí nghiệm xác định nguyên nhân
  (khởi động nguội, nhiễu máy chủ hay cấu hình scaler đều chưa được loại trừ).

## 6. Không thể kết luận

- **Ý nghĩa thống kê**: mỗi tổ hợp chỉ có 5 lượt, có outlier lớn; không có kiểm định nào được thực hiện và không nên suy ra "KEDA tốt hơn HPA" một cách tổng quát.
- **Quan hệ nhân quả** (vì sao KEDA nhanh hơn ở tải dồn, vì sao HPA có outlier): dữ liệu chỉ mô tả.
- **Phạm vi áp dụng**: một máy Windows/Docker dùng chung với ứng dụng khác, minikube 1 node (quota 2 CPU/6 GiB), tối đa 2 Pod Worker Ready quan sát được
  (`max_worker_ready` ≤ 2 ở mọi lượt). Không suy ra cho cụm nhiều node, chi phí cloud hay tính sẵn sàng cao.
- **Độ trễ của scaler**: `desired_to_2_ready_s` và `scale_to_2_ready_s` không phải độ trễ ra quyết định thuần của scaler; ô trống nghĩa là không quan sát được Ready ≥ 2, không phải 0 giây.

## 7. Số đo này áp dụng cho mã nào

Ma trận đo trên commit `f951ff7ed075f7dd35ed61973bb5ee01f575b35d` (nhánh `cong/complete-cloudjudge`). Các thay đổi sau đó
(mã hóa mã nguồn bằng Vault Transit trong Backend, refresh token, backoff khi thử lại của Worker, giao diện giảng viên/quản trị)
**chưa được đo**. Mã hóa thêm một lời gọi Vault cho mỗi bài nộp (lúc nhận) và mỗi lần relay (lúc giải mã), nên thông lượng nộp bài
và độ trễ end-to-end có thể khác; chưa đo thì phải ghi "chưa đo". Không dùng số của tài liệu này cho báo cáo về phiên bản có Vault nếu chưa đo lại.
Backoff của Worker chỉ tác động khi chấm lỗi, không thay đổi đường đi thành công.

Đã có một phép đo **riêng và hẹp hơn** cho Vault (2026-12-09, `docs/vault-overhead-measurement.md` mục 8): A/B `off` ↔ `vault`, 1 Worker cố định,
0,5 bài/s, 5 lượt mỗi nhóm, một node 2 vCPU trên Codespace (không phải lab Windows/Docker của ma trận). Trung vị p95 của `POST /submissions` là 87,1 ms (`off`) và 246,2 ms (`vault`);
p95 chờ hàng đợi và end-to-end chưa tách được khỏi nhiễu của máy (2/5 lượt `vault` có chờ hàng đợi p95 22–38 s, chưa rõ nguyên nhân). Phép đo này **không thay thế**
ma trận: ba chế độ scale × hai kiểu tải **vẫn chưa được đo với mã có Vault**, nên các số trong tài liệu này vẫn chỉ đúng cho commit `f951ff7`.
