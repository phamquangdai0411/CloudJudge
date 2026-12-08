# Rà soát thời gian ma trận đang chạy

> Bản chốt ngày 09/12: ma trận đã hoàn tất. Phần dưới giữ đánh giá tại thời điểm mới có 3 lượt.
> Tổng hợp 30 lượt ở cuối tài liệu; không dùng ước tính 81s cũ như thời gian tiết kiệm thực tế.

Ngày 08/12/2026, nhánh `cong/complete-cloudjudge`, HEAD `f951ff7`.
Đọc trực tiếp controller, launcher, chuyển mode và observer; phát lại ba receipt chính thức hiện có.
Không ngắt lượt, không tạo pipeline trùng, không sửa source ứng dụng hoặc source đo đang bị đóng băng.
Pipeline thực: wrapper PID19688, controller PID24212; kiểm lại CommandLine/CreationDate và Docker client.
Protocol: `audit/logs/research-matrix/protocol-20261208T081811Z.json`, đủ 30 tuple, 5 lần mỗi tổ hợp.

## Thời gian thực tế

Đơn vị giây; ba lượt đã qua kiểm tra verdict, raw/window và quantile DB độc lập.

| Lượt, repeat1 seed43 | Lịch tải giữ nguyên | Chuẩn bị + baseline trước tải¹ | Drain sau nhận bài cuối² | Chờ tới worker minimum³ | Xác nhận bắt buộc còn lại⁴ | Lượng tử hóa mẫu | Chờ thừa sau mẫu đủ điều kiện |
|---|---:|---:|---:|---:|---:|---:|---:|
| KEDA/late | 600 | 77,498 | 249,125 | 47,179 | 50,000 | 0,074 | **0** |
| KEDA/steady | 600 | 125,158 | 5,140 | 4,997 | 52,269 | 2,729 | **0** |
| CPU-HPA/late | 600 | 20,815 | 541,821 | 111,168 | 50,000 | 0,008 | **0** |

¹ Từ timestamp tạo run ID tới mẫu bắt đầu cửa sổ đo: gồm chuyển mode, rollout/readiness, baseline và kiểm metadata.
Không có trace thời lượng từng command nên không thể tách chính xác thành thời gian ngủ baseline thuần.
Agent cho thấy ba mẫu idle đầu đủ điều kiện ở mốc tương ứng 77,498 / 120,157 / 15,724 giây sau run ID;
phần từ đó tới cửa sổ đo là 0 / 5,002 / 5,091 giây, gồm metadata và polling, không đủ bằng chứng gọi toàn bộ là chờ thừa.
Hai lượt đầu phải chờ backend HPA tự giảm từ các replica còn lại của lượt trước về1; không ép scale thủ công.

² Từ `created_at` bài cuối tới `finished_at` DB cuối. Đây là thời gian xử lý phần tồn sau nhận bài cuối,
không phải riêng CPU worker; có thể giao với phần đuôi lịch600s. Span nhận bài đầu→cuối là
595,804 / 597,973 / 595,881 giây do lịch có offset đầu/cuối; không dùng span này để cắt lịch600s.
Từ mẫu bắt đầu tới bài đầu còn 13,058 / 6,856 / 14,552 giây, gồm client khởi động, setup user và offset đầu;
chưa có instrumentation để quy toàn bộ phần này thành setup thuần.

³ Từ DB terminal cuối tới đầu chuỗi mẫu cuối liên tục queue/inflight0 và worker desired/Ready1.
Gồm độ phân giải quan sát; không phải latency quyết định autoscaler thuần. CPU-HPA đã tăng/giảm nhiều lần
khi còn backlog; đây là hành vi thí nghiệm, không đổi chính sách để làm nhanh.

⁴ Giữ đúng hai điều kiện đang áp dụng: worker minimum liên tục50s và ít nhất50s từ xác nhận client terminal.
Hai cửa sổ có thể chồng nhau, không cộng thành100s. KEDA/steady còn52,269s vì xác nhận client sau
mẫu bắt đầu stable. Những giây này thuộc quy tắc đo đã xác định trước, không phải sleep tùy tiện.

Từ end-window tới receipt DB ban đầu thêm 5,542 / 2,123 / 3,992 giây (export/DB/trạng thái client).
Analyzer độc lập và cleanup tiếp tục sau receipt; run tiếp theo chỉ bắt đầu khi kiểm tra này qua.
Không có trace riêng để gán chính xác toàn bộ khoảng giữa hai run cho analyzer hoặc observer startup.

## Kiểm tra bộ điều phối

| Việc cần loại bỏ | Bằng chứng | Kết quả / hành động |
|---|---|---|
| Sleep cố định sau đủ điều kiện kết thúc | `tools/run_research_matrix.py:129`, `:130`; raw observer/window của3lượt | Cả3 end-window bằng đúng **mẫu đầu tiên** thỏa quy tắc. Không có sleep cố định sau mẫu đó để bỏ. |
| Ngủ cộng dồn sau mỗi truy vấn | `tools/research_observation.py`, `sampling_delay`; controller`:135` | Đã trừ thời gian truy vấn khỏi chu kỳ5s; không phải query-time+5s. Giữ cadence đo. |
| Build/pull/cài dependency lặp | controller`:42`, `:79`, `:91`; `tools/set_scaling_mode.py:43` | Chỉ inspect image/provenance; imagePullPolicy Never cho image lab. Không build, pull, npm/pip install trong từngrun. |
| Seed/import bộ đề lại | `set_scaling_mode.py`, controller | Không gọi importer hoặc tạo lại30bài trongrun.20user synthetic riêng mỗirun thuộc workload setup/rate-limit, không tái dùng token/user thay đổi điều kiện. |
| Chạy lại QA baseline/pilot mỗirun | controller`:28` tới`:39` | Chỉ đọc receiptQA/pilot và hash; không chạy lại full37suite, bank124 hoặc hai pilot trong từngrun. Đang tái sử dụng đúng corpus/phiên bản/cấu hìnhhost. |
| Chạy lại lượt hợp lệ | `tools/research_protocol.py`, controller`:160`, protocol và receipt hiện có | Mỗi tuple mode/profile/seed/repeat xuất hiện1lần;3lượt hợp lệ không bị chạy lại. Không restart matrix đang sống. |
| Cache trạng thái idle từ lượt trước | controller`:58` tới`:76` | Không an toàn: mỗi tải/chuyểnmode thay queue/replica và dữ liệu unfinished. Giữ xác nhận3mẫu idle mới và DB0unfinished. |
| HPA/KEDA cùng điều khiển | `tools/set_scaling_mode.py:25` tới`:31` | Đợi xóa controller cũ rồi chọnmode mới; timeout60s là giới hạn, không sleep60s cố định. Không bỏ guard. |

## Tiết kiệm có căn cứ và quyết định

* **Tiết kiệm chắc chắn có thể áp dụng ngay từ các mục trên: 0 giây** — chưa tìm thấy thao tác lặp hoặc
  khoảng ngủ thừa trong pipeline hiện tại. Không hứa rút vài giờ khi phần lớn thời gian là tải/drain thực.
* Poll baseline mỗi3s có jitter phát hiện dưới3s trong điều kiện lệnh trả ngay. Với27lượt chưa hoàn tất,
  lợi ích lý thuyết tối đa khoảng81s nếu loại hết jitter này; thực tế chưa chứng minh đạt81s và timeout có thể lớn hơn.
  Chuyển sang watch/agent event cần đổi controller và kiểm tương thích. Không hot-patch đang chạy để đổi
  hash/provenance, không đánh đổi một pipeline ổn định lấy lợi ích nhỏ chưa đo được.
* Cadence5s gây lượng tử hóa end-window quan sát được tổng2,811s trên3lượt. Giảm cadence hoặc cắt50s
  xác nhận sẽ thay quy tắc đo; không áp dụng.
* Phần drain và scale-down không được bỏ. Không chạy song song trên lab, không tăng CPU/RAM worker,
  không rút600s/300bài/5repeat, không bỏ raw hoặc kiểm verdict để tiết kiệm.

**Giữ pipeline tự động hiện tại chạy tiếp**, không sửa controller vì chưa có tối ưu an toàn có lợi ích đo được.
Nếu phát hiện chờ thừa mới, chỉ đề xuất thay đổi tại ranh giới, giữ corpus/resources/rules và công bố hash trước/sau;
không đổi code trên đĩa lúc controller hiện tại còn dùng guard source sạch.

Tái lập bảng từ dữ liệu local: `python -X utf8 audit/research_timing_review.py`.
JSON chi tiết: `audit/logs/research-timing-review.json`, gồm mốc thời gian, first-eligible sample và end-window.
Script chỉ đọc artifact, không khởi chạy hoặc thay workload. Báo cáo ởaudit để không làm dirty source của ma trận.
Sau khi pipeline terminal có thể đưa kết quả rà soát này vào tài liệu bàn giao có commit; không commit giữa cohort đang đo.

## Tổng hợp sau khi hoàn tất 30 lượt

Nguồn: [timing-review.json](../research/results/matrix-30-20261209/timing-review.json), tái dựng từ raw/window và DB.

| Thành phần | Tổng thời gian quan sát |
|---|---:|
| Lịch tải danh định giữ nguyên | 300 phút (5 giờ) |
| Chuẩn bị + chuyển mode + baseline + metadata | 23,175 phút |
| Drain từ bài nhận cuối tới DB terminal cuối | 51,804 phút |
| DB terminal cuối tới chuỗi worker minimum cuối | 24,419 phút |
| Phần xác nhận bắt buộc còn lại | 25,454 phút |
| End-window trễ hơn mẫu đầu đủ điều kiện | 4,998 giây, chỉ một lượt |

Các thành phần có ranh giới khác nhau, không cộng máy móc thành wall-clock chính xác: thời gian nhận bài
đầu/cuối lệch với lịch danh định và drain có thể giao với đuôi lịch. Chênh lệch 4,998s là một nhịp quan sát/host
lấy mẫu; chưa chứng minh là sleep cố định thừa có thể bỏ. Không sửa controller giữa ma trận để đổi quy tắc đo.
Không có build/install/import hoặc chạy lại 4 lượt đã đạt sau reboot. Khoảng máy tắt và phục hồi nằm ngoài
thử nghiệm, không tính vào latency bài.
