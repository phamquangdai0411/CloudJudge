# Đo chi phí của Vault Transit trên đường nộp bài

**Trạng thái (2026-12-09): quy trình chưa được chạy trên cụm, chưa có số đo nào.** Chỉ `load-tests/compare_vault.py`
đã có test (dữ liệu giả, `cd load-tests && python3 -m unittest test_compare_vault`). Khi chưa có kết quả, roadmap và
`docs/matrix-30-analysis.md` mục 7 giữ nguyên ghi chú "chưa đo".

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
