# Đo chi phí của Vault Transit trên đường nộp bài

**Trạng thái (2026-12-09): đã đo một lần trên cụm Codespace, kết quả ở mục 8.** Phép đo hẹp (A/B `off` ↔ `vault`, 1 Worker,
5 lượt mỗi nhóm), **không phải** ma trận 30 lượt: ma trận fixed/CPU-HPA/KEDA vẫn **chưa được đo lại với Vault**. Công cụ so sánh
`load-tests/compare_vault.py` có test bằng dữ liệu giả (`cd load-tests && python3 -m unittest test_compare_vault`);
script điều khiển phép đo là `load-tests/vault-ab.sh`.

## 1. Đo cái gì, và không đo cái gì

Vault chỉ nằm trên đường **Backend**, không nằm trên đường Worker/sandbox:

- `POST /submissions`: mã hoá mã nguồn bằng Transit **đồng bộ** trong request → chỉ số chính `POST /submissions p95`.
- Relay outbox: giải mã mã nguồn ngay trước khi đẩy vào Redis → nằm trong `cj_queue_wait`.
- Worker nhận mã rõ qua Redis, nên **thời gian chấm không đổi** → dùng làm chỉ số đối chứng: nếu nó đổi nhiều giữa hai nhóm
  thì máy đang nhiễu và không được diễn giải các dòng còn lại.

Cách đo: A/B cùng cụm, cùng commit, cùng tải, chỉ đổi `SOURCE_ENCRYPTION` (`off` ↔ `vault`), xen kẽ nhiều vòng.

**Không dùng các số cũ làm mốc "chưa có Vault".** Số 43,6–53,3 s trong `infrastructure/kubernetes/README.md` là của 23 job C
nặng trên KEDA 0→5, trước khi cài cert-manager/Gatekeeper/Vault; đó là tải và cấu hình khác, và lúc đó Backend chưa gọi Vault.
Số lượt `submit` ngày 06/12 (`20261206T152559Z-submit`, commit `f0b62f0`) cũng khác commit, khác cấu hình KEDA.

**Khác với ma trận 30 lượt.** `docs/verification-runbook.md` mục 4 nói "dùng cùng giao thức ma trận". Phép đo ở đây hẹp hơn có chủ đích
(1 Worker cố định, tải đều 0,5 bài/s, 2 chế độ mã hoá) vì chế độ scale không liên quan tới Vault, và chạy được trong khoảng 1,5 giờ
trên cụm Codespace. Nó **không** thay thế ma trận và không dùng chung bộ kiểm soát của `tools/run_research_matrix.py`. Nếu nhóm
muốn đúng giao thức ma trận trên lab Windows/Docker thì phải cài Vault lên lab đó (hiện lab không có) và kiểm tra controller có
chấp nhận đổi cấu hình giữa các lượt — việc này ngoài phạm vi tài liệu này.

## 2. Điều kiện trước khi đo (mọi mục phải đạt, ghi lại đầu ra)

1. Cụm minikube đã dựng bằng `setup-minikube.sh` + `deploy.sh`, **không dùng để demo trong lúc đo**. Ghi `git rev-parse --short HEAD` (cây làm việc sạch).
2. Vault đã unseal (sau mỗi lần Codespace/Pod khởi động lại Vault luôn sealed): chạy `infrastructure/kubernetes/scripts/setup-vault.sh`, rồi
   `kubectl -n vault exec vault-0 -- vault status -format=json | grep '"sealed"'` phải ra `false`.
3. Worker chạy được: `kubectl get pods -n cloudjudge-judge` có Pod `Running`. Nếu `Pending` vì `Insufficient cpu`: **dừng và hỏi Hân/Đại**
   (xem `docs/demo-script.md` mục 1); mọi lượt đo phải dùng cùng một request CPU của `runner`, và giá trị đó được `run.sh` ghi vào `conditions.txt`.
4. Cố định 1 Worker (giống `fixed1` trong `compare-workers.sh`):
   `kubectl -n cloudjudge-judge patch scaledobject grading-worker --type merge -p '{"spec":{"minReplicaCount":1,"maxReplicaCount":1}}'`
   rồi chờ `kubectl -n cloudjudge-judge get deploy grading-worker` thấy 1/1.
5. Không có tải khác, hàng đợi rỗng, k6 đã cài (`load-tests/README.md` mục 1), `kubectl top node` ghi lại.
6. Đóng Grafana/profile nặng nếu không cần (RAM node 8 GB); ghi `profile.sh` đang dùng.

## 3. Rủi ro khi chuyển `vault` → `off`

Dòng đã mã hoá trong CSDL **không tự giải mã** khi chạy `off`:

- Relay từ chối đẩy sự kiện outbox còn là bản mã. Vì vậy **chỉ chuyển sang `off` khi outbox đã hết sự kiện chưa gửi**:
  ```bash
  kubectl -n cloudjudge exec -i postgres-0 -- sh -c 'psql -X -q -At -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
    -c "SELECT count(*) FROM outbox_events WHERE published_at IS NULL"'    # phải in 0
  ```
- Xem mã nguồn hoặc chấm lại (rejudge) bài **đã mã hoá** khi đang ở `off` sẽ lỗi. Trong lúc đo, không rejudge và không mở bài nộp cũ;
  bài của k6 thuộc tài khoản `k6-*@loadtest.invalid`, không ai cần xem.
- Dòng bản rõ vẫn hợp lệ khi chạy `vault` (cờ `source_encrypted=false`), nên chiều `off` → `vault` an toàn.
- Kết thúc phép đo ở chế độ mà buổi demo dùng (`vault`) để mọi dòng mã hoá còn đọc được.

## 4. Quy trình một vòng

> **Cách đã chạy thật (2026-12-09).** Mỗi lần đổi chế độ, rollout Backend cần thêm 100m CPU trống (`maxSurge 1`), trong khi cụm đã dùng
> khoảng 79% requests và 1 Worker chiếm 350m. Vì vậy `load-tests/vault-ab.sh` tạm dừng KEDA ở 0 Worker
> (`kubectl -n cloudjudge-judge annotate scaledobject grading-worker autoscaling.keda.sh/paused-replicas=0 --overwrite`), chờ Pod Worker biến mất,
> đổi `SOURCE_ENCRYPTION`, chờ rollout xong và đọc lại giá trị từ Pod, gỡ annotation, chờ đúng 1 Worker Ready, rồi mới `sleep 60` và chạy k6.
> Khi sang `off` script kiểm outbox = 0. Sau mỗi lượt script đọc `source_encrypted` từ CSDL. Các lệnh dưới đây là phần cốt lõi của một vòng;
> dùng script để khỏi quên bước.

Làm **5 vòng**. Mỗi vòng chạy cả hai chế độ; vòng lẻ chạy `off` trước, vòng chẵn chạy `vault` trước (giảm thiên lệch do máy
chậm dần hoặc nóng lên). Ghi mỗi lượt vào bảng nhật ký (mục 6).

Cho chế độ `M` ∈ {`off`, `vault`} ở vòng `N`:

```bash
# 1) Chuyển chế độ (khi sang off: kiểm outbox = 0 như mục 3)
kubectl -n cloudjudge set env deploy/backend SOURCE_ENCRYPTION=$M
kubectl -n cloudjudge rollout status deploy/backend --timeout=180s
kubectl -n cloudjudge exec deploy/backend -- printenv SOURCE_ENCRYPTION        # phải in đúng $M
kubectl -n cloudjudge get hpa backend                                          # chờ về số Pod ổn định, ghi lại
sleep 60                                                                       # Pod Backend mới nguội/khởi động xong

# 2) Đo (cùng tham số mọi lượt; nhãn mang chế độ và vòng)
SUBMISSIONS=150 DURATION=5m load-tests/run.sh submit $M-r$N

# 3) Kiểm chế độ thật sự đã áp dụng cho bài của lượt này (đọc từ CSDL, không tin biến môi trường)
RUN=$(ls -d load-tests/results/*-submit-$M-r$N | tail -1 | xargs basename | tr 'A-Z' 'a-z' | sed 's/[^a-z0-9-]/-/g')
kubectl -n cloudjudge exec -i postgres-0 -- sh -c 'psql -X -q -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v run="$1"' sh "k6-$RUN-%" <<'SQL'
SELECT s.source_encrypted, count(*) FROM submissions s JOIN users u ON u.id = s.user_id WHERE u.email LIKE :'run' GROUP BY 1;
SQL
```

- Chế độ `off`: kết quả chỉ có `f`. Chế độ `vault`: chỉ có `t`. **Lẫn hoặc sai → lượt không hợp lệ**: ghi vào nhật ký, giữ thư mục kết quả, đo lại lượt đó.
- `run.sh` đã tự chờ hàng đợi và Worker về trạng thái nghỉ (drain) và ghi `conditions.txt`; không bắt đầu lượt kế tiếp khi `drain_exit` khác 0.
- 150 bài / 5 phút = 0,5 bài/s, cùng tốc độ với kịch bản `submit` 300/10 phút; 20 tài khoản nên 1,5 lượt/phút/người, dưới giới hạn 10 lượt/phút.
- Thời gian ước tính: mỗi lượt khoảng 6–7 phút, 10 lượt + 10 lần chuyển chế độ ≈ 1,5 giờ.

## 5. Đọc kết quả

```bash
python3 load-tests/compare_vault.py \
  --off   load-tests/results/*-submit-off-r1 load-tests/results/*-submit-off-r2 ... \
  --vault load-tests/results/*-submit-vault-r1 load-tests/results/*-submit-vault-r2 ...
```

Thứ tự thư mục trong mỗi nhóm phải theo vòng 1…5. Công cụ **từ chối** so sánh khi commit, node, cấu hình Worker/KEDA/HPA, tham số tải
hoặc phiên bản k6 khác nhau giữa các lượt, hoặc khi `k6_exit`/`drain_exit` khác 0. Nó in median và [min–max] của p95 theo lượt cho mỗi nhóm,
cùng chênh lệch ghép cặp (vault − off) theo vòng. Đó là chênh lệch mô tả, không phải kiểm định thống kê.

## 6. Cách ghi vào tài liệu (quy tắc CLAUDE.md số 4 và 5)

Chỉ ghi khi đã có đủ 5 vòng hợp lệ. Bảng kết quả dán nguyên đầu ra của `compare_vault.py` kèm:

- commit, ngày giờ, `conditions.txt` chung (node, Worker 1 bản sao, request CPU `runner`, HPA Backend), phiên bản k6, k6 chạy cùng máy với cụm;
- nhật ký từng lượt, kể cả lượt không hợp lệ và lý do đo lại;
- câu kết luận chỉ đúng trong phạm vi: một node 2 vCPU, 1 Worker, tải 0,5 bài/s, một mã nguồn mẫu cỡ nhỏ.
  Nếu dòng đối chứng (thời gian chấm) lệch rõ giữa hai nhóm, ghi "nhiễu, chưa kết luận" thay vì diễn giải chênh lệch.

Rồi mới đổi roadmap (dòng Vault Transit, mục "chưa kiểm chứng") và `docs/matrix-30-analysis.md` mục 7. Thư mục `load-tests/results/<run_id>/`
được commit như các lượt 7.1.

## 7. Dọn sau khi đo

```bash
kubectl -n cloudjudge set env deploy/backend SOURCE_ENCRYPTION-                 # gỡ ghi đè, về giá trị của ConfigMap
kubectl -n cloudjudge exec deploy/backend -- printenv SOURCE_ENCRYPTION         # xác nhận đúng chế độ cho buổi demo
kubectl -n cloudjudge-judge patch scaledobject grading-worker --type merge -p '{"spec":{"minReplicaCount":0,"maxReplicaCount":5}}'
```

Tài khoản `k6-*@loadtest.invalid` và bài nộp thử được giữ như các lượt k6 trước để đối chiếu; xoá chúng chỉ khi nhóm quyết định.

## 8. Kết quả đo (2026-12-09)

**Phạm vi câu kết luận:** một node minikube 2 vCPU trên Codespace, 1 Worker cố định, tải 0,5 bài/s (150 bài / 5 phút), một mã nguồn mẫu cỡ nhỏ,
k6 chạy cùng máy với cụm, 5 lượt mỗi nhóm. Đây là chênh lệch mô tả, không phải kiểm định thống kê.

Điều kiện chung (từ `conditions.txt` của các lượt, `compare_vault.py` đã kiểm tra chúng giống nhau giữa hai nhóm):
commit `fd56297`; node 2 CPU, 8.132.872 KiB RAM; ScaledObject `grading-worker` min = max = 1; Worker `50m/64Mi` + `runner` request CPU `300m`
(đã hạ từ 500m trên cụm này); HPA Backend 1–4; giới hạn nộp bài 10 lượt/phút; k6 v2.4.0; `SUBMISSIONS=150`, `DURATION=5m`; hàng đợi rỗng trước và sau mỗi lượt
(`pending_before=0`, `pending_after=0`, `drain_exit=0`). Vault 2.2.2 (chart 0.35.0) cài bằng `setup-vault.sh` ngay trước phép đo.

### 8.1 Tóm tắt (dán từ `compare_vault.py`)

| Chỉ số (p95 theo lượt) | off | vault | Chênh lệch ghép cặp (vault − off), trung vị [min–max] |
|---|---|---|---|
| `POST /submissions` (ms) | 87,1 [62,8–163,4] | 246,2 [120,0–675,2] | +126,3 [−11,6 – +588,1] |
| Chờ hàng đợi (ms) | 6.319,8 [5.500,0–6.682,5] | 6.487,5 [5.649,5–37.753,5] | +237,0 [+149,5 – +31.176,5] |
| End-to-end (ms) | 8.283,4 [7.463,0–8.620,5] | 8.449,0 [7.614,0–39.712,0] | +287,5 [+151,0 – +31.141,5] |
| Thời gian chấm (ms) — **đối chứng** | 7.646,0 [7.439,5–7.740,6] | 7.771,0 [7.454,5–7.850,0] | +132,0 [+15,0 – +196,0] |

### 8.2 Từng lượt (p95, ms)

| Vòng | Nhóm | `POST /submissions` | Chờ hàng đợi | End-to-end | Thời gian chấm |
|---|---|---|---|---|---|
| 1 | off | 87,1 | 6.577,0 | 8.570,5 | 7.718,0 |
| 1 | vault | 675,2 | 37.753,5 | 39.712,0 | 7.850,0 |
| 2 | off | 163,4 | 6.319,8 | 8.283,4 | 7.740,7 |
| 2 | vault | 151,8 | 6.487,5 | 8.449,0 | 7.771,0 |
| 3 | off | 86,2 | 6.682,5 | 8.620,5 | 7.646,0 |
| 3 | vault | 262,2 | 22.033,5 | 27.629,0 | 7.842,0 |
| 4 | off | 119,9 | 5.870,5 | 7.819,5 | 7.443,0 |
| 4 | vault | 246,2 | 6.107,5 | 8.107,0 | 7.629,0 |
| 5 (`r5b`) | off | 62,8 | 5.500,0 | 7.463,0 | 7.439,5 |
| 5 (`r5b`) | vault | 120,0 | 5.649,5 | 7.614,0 | 7.454,5 |

Thứ tự chạy: vòng 1, 3 chạy `off` trước; vòng 2, 4 chạy `vault` trước; vòng 5 xem mục 8.4. Mọi lượt hợp lệ đều có `k6_exit=0`, `drain_exit=0`,
và cờ `source_encrypted` trong CSDL đúng chế độ (`off`: chỉ `false`; `vault`: chỉ `true`).

### 8.3 Có thể nói gì, và không thể nói gì

- **`POST /submissions` p95 của nhóm `vault` cao hơn:** trung vị 87,1 → 246,2 ms, và cao hơn ở 4/5 cặp (một cặp thấp hơn 11,6 ms). Chiều này khớp thiết kế
  (mã hóa Transit chạy đồng bộ trong request), nhưng 5 lượt không đủ để nêu một con số chi phí chính xác: khoảng min–max của hai nhóm chồng lên nhau ở vùng 120–163 ms.
- **Chờ hàng đợi và end-to-end:** 3/5 lượt `vault` chỉ chênh 0,15–0,24 s so với lượt `off` cùng vòng; 2/5 lượt (vòng 1 và 3) chờ hàng đợi p95 lên 37,8 s và 22,0 s.
  **Chưa rõ nguyên nhân** và chưa điều tra (không có số liệu về độ trễ relay/giải mã Vault trong các lượt này), nên không gán cho Vault. Cũng không loại được nhiễu từ máy dùng chung.
- **Dòng đối chứng:** thời gian chấm (Worker nhận mã rõ nên không liên quan Vault) lệch trung vị 132 ms giữa hai nhóm, cả 5 cặp đều dương (15–196 ms).
  Độ lệch đó cùng bậc với chênh lệch trung vị của chờ hàng đợi (237 ms), nên với hai chỉ số này **chưa tách được tác động của Vault khỏi nhiễu/trôi của máy**.
- Không suy ra cho nhiều node, nhiều Worker, tải cao hơn 0,5 bài/s, hay mã nguồn lớn hơn. Ma trận 30 lượt vẫn chưa đo với Vault.

### 8.4 Lượt hỏng và lượt đo bù

- `off-r5` (`20261209T144542Z-submit-off-r5`) và `vault-r5` (`20261209T145318Z-submit-vault-r5`): mỗi lượt có đúng 1/150 lần `POST /submissions` không trả 202,
  `k6_exit=99` (ngưỡng `cj_submit_failed` bị vượt), 149 bài. **Chưa rõ nguyên nhân**; log của Pod Backend lúc đó không còn vì Pod đã bị thay khi dọn cụm. `compare_vault.py` từ chối các lượt này nên **không đưa vào so sánh**; thư mục kết quả được giữ.
- Đo bù: `off-r5b` (`20261209T150107Z-submit-off-r5b`, 15:01 UTC) và `vault-r5b` (`20261209T151608Z-submit-vault-r5b`, 15:16 UTC), cùng tham số, `exit=0`, 151 bài.
  Hai lượt bù chạy sau khi các lượt `r5` kết thúc và cụm đã được dọn rồi đặt lại, nên không xen kẽ đúng như vòng 1–4.
- `off-r2` có 150 bài (các lượt khác 151) nhưng `k6_exit=0`; đó là độ lệch số lần bắn của k6, không phải lỗi.
- Lượt thử cơ chế `vault-smoke` (6 bài / 30 s) không nằm trong so sánh.
- Lỗi khác: không có. Không còn sự kiện outbox chưa gửi trước mỗi lần chuyển sang `off`.
- Trạng thái sau phép đo: script dọn cụm về ScaledObject min 0 / max 5 và gỡ ghi đè, nên Backend quay về `SOURCE_ENCRYPTION=off` (giá trị của ConfigMap, cũng là trạng thái trước phép đo).
  Các bài của tài khoản `k6-*@loadtest.invalid` đo ở chế độ `vault` vẫn là bản mã và **không xem được khi Backend chạy `off`** (xem mục 3); đó là dữ liệu đo, không cần mở.
  Muốn demo với Vault thì đặt lại `kubectl -n cloudjudge set env deploy/backend SOURCE_ENCRYPTION=vault` (cần Vault đã unseal).

### 8.5 Minh chứng và tái lập

Thư mục kết quả `load-tests/results/20261209T*-submit-{off,vault}-r*` (12 thư mục, gồm hai lượt hỏng), nhật ký `vault-ab.log`, chỉ mục lượt chạy,
đầu ra `compare_vault.py` và các script đã dùng nằm ở `load-tests/results/vault-ab-20261209/`.
Lượt bù chạy bằng bản sao của `vault-ab.sh` đã bỏ vòng lặp chính và thay bằng một lệnh `run_one <chế độ> r5b` (xem `vault-ab-extra*.sh` trong thư mục trên).

Tái lập: cài Vault (`setup-vault.sh`), rồi `ROUNDS=5 bash load-tests/vault-ab.sh` ở gốc repo (script ghi nhật ký tại `/tmp/vault-ab.log`),
sau đó chạy `compare_vault.py` theo mục 5. Thời gian thật: khoảng 8 phút mỗi lượt (chuyển chế độ khoảng 35 giây, `sleep 60`, 5 phút tải, chờ chấm xong);
10 lượt hợp lệ kèm 2 lượt hỏng và 2 lượt bù mất khoảng 1,6 giờ (13:42–15:22 UTC).
