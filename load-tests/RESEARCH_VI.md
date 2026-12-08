# Kịch bản nghiên cứu có seed

**Kết quả chốt 09/12/2026:** đủ 30 lượt chính thức, 5 lần cho mỗi tổ hợp; 9.000 bài đúng verdict dự kiến,
raw/window/DB đã phát lại độc lập. Xem [archive và giới hạn](../research/results/matrix-30-20261209/README_VI.md)
và [bàn giao](../docs/cong-handover.md). Các phần lỗi/pilot bên dưới giữ lịch sử cải tiến phép đo,
không phải trạng thái còn thiếu của ma trận đã hoàn tất. Không chạy lại ma trận chỉ để xem kết quả; dùng verifier offline.

Hai profile research-submit.js dùng cùng corpus theo SEED:
- PROFILE=steady:300 bài/600s, mỗi2s một bài ở giữa khoảng.
- PROFILE=late:60 bài/480s đầu,240 bài/120s cuối.

Plan shuffle tất định300 indices, shared-iterations300,300VU để mỗi iteration ngủ tới mốc tuyệt đối.
Đo schedule lag vì VU/client/API có thể trễ: 300 lịch dự kiến không bảo đảm 300 HTTP202.
Các counters cj_submissions_accepted/terminal phân biệt submission thành công với VU/HTTP requests;
threshold yêu cầu đúng300. PROFILE và SEED ghi vào conditions. Counter false TLE đối chiếu lời giải expected
accepted; chưa thay thế baseline corpus chấm tuần tự không tải.

Chỉ khi đã xác minh sandbox, giới hạn ngoài và cụm test riêng, chạy bằng Bash:

```bash
ISOLATED_TEST=1 PROFILE=steady SEED=42 MIN_WORKERS=1 load-tests/run.sh research-submit pilot-fixed
ISOLATED_TEST=1 PROFILE=late SEED=42 MIN_WORKERS=1 load-tests/run.sh research-submit pilot-keda
```

run.sh cần Ingress TLS/CA từ cert-manager, minikube, kubectl, k6; không tắt TLS để làm test qua.
Môi trường pilot chưa có CA thật thì dùng bước kiểm chứng riêng trước, không coi default TLS cert tương đương.
Chọn mode bằng tools/set_scaling_mode.py, ghi min/max/metrics/sampling/resources và seed.
Sau k6 vẫn lấy mẫu tới queue/inflight rỗng và worker trở về min, chờ thêm cửa sổ recovery50s; deadline drain
mặc định1800s. Ready pods=0 biểu diễn rỗng trong Kubernetes phải chuẩn hóa0. Sampler5s có sai số và đang
đọc trạng thái toàn queue test; không chia sẻ namespace/queue với tải khác. Job kẹt vẫn cần đối soát DB.

```text
node --test load-tests/research-plan.test.js
docker run --rm --network none -v <repo>/load-tests:/scripts:ro grafana/k6:2.4.0 inspect /scripts/research-submit.js
python tools/analyze_research.py load-tests/results/<run-id>
```

Hai plan tests và k6 inspect đã qua. Chưa chạy benchmark nghiên cứu300/10phút hoặc >=5 repeats trong thay đổi này.
Analyzer chỉ đọc dữ liệu có thật: p50/p95 từ k6, maxpending, Ready pod-phút tích phân hình thang, lần đầu Ready>=2
so với sample đầu; không định nghĩa ngầm thành thời điểm đủ năng lực xử lý. Gaps>15s loại khỏi pod-phút,
time-only CSV cũ bị loại (cần timestamp đầy đủ). Muốn nghiệm thu RQ cần baseline, >=5 lần/tổ hợp,
định nghĩa scaling time chính thức, kiểm soát host/noise, lỗi hệ thống/false TLE và ảnh đồ thị timeline.
Không tạo số đo, tự nhận30 đề hay khảo sát lớp từ scripts này.


## Điều phối trên lab Windows/Docker riêng

`tools/run_research_matrix.py` chạy k6 image2.4.0 có quota1CPU/1GiB/pids128 trên mạng Docker riêng của node,
xác minh CA/hostname Ingress thật (không skip TLS), không cần đổi hosts/global kubeconfig của máy.
20tài khoản test riêng/lượt, giữ rate limit hiện tại; seed áp dụng workload, không seed mật khẩu.
Ma trận chỉ được mở khi bank API124lượt,CPU parity,cleanup và37security tests đạt; có2pilot đủ2profile
cùng workload hashes. Code chính thức phải commit sạch; không xóa DB/Redis để làm lượt đo qua.

```powershell
python tools/run_research_matrix.py --pilot --mode fixed --profile steady --seed 42
python tools/run_research_matrix.py --pilot --mode keda --profile late --seed 42
python tools/run_research_matrix.py --matrix --repeats 5 --seed 42
```

Mỗi round xáo thứ tự6tổ hợp bằngseed; cùng seed workload cho6tổ hợp của round đó. Tối thiểu30lượt khi đủ điều kiện.
Nguồn corpus đo là6lời giải sample-sum đã version trong lib/common.js; bộ30đề là corpus QA độc lập.
Kết quả local ở `audit/logs/research-matrix/<run_id>`: conditions.json,summary.json,samples.csv,
submissions.csv (chỉ ID/timestamps/verdict/worker, không source hoặc credential),analysis.json,verdict.json.
`progress.json` chỉ báo tiến độ, không thay kiểm tra PID/container thực còn chạy.
Log k6 giữ local, không commit raw log nặng; chọn receipt/CSV số liệu cần thiết để bàn giao.
Sampler chạy tới pending/inflight0 và desired/Ready về1 ổn định50s; deadline có giới hạn.
Các lượt lỗi giữ nguyên, matrix dừng; không bỏ lượt xấu và không gọi pilot là NCKH chính thức.
Hiện pilot đang kiểm chứng công cụ; chưa có kết luận ma trận mới.

Đối soát độc lập bằng `python tools/enrich_research_run.py audit/logs/research-matrix/<run_id>`: truy xuất cùng tậpID từDB, chỉ xuất hash định danh6fixture (không source), tính p50/p95 nội suy tuyến tính tại(n-1)*p từtimestampDB; không đổi dòng lỗi thành0. Pilot yêu cầu max schedule lag≤1000ms, khai báo trước khi xem kết quả cuối; metric thiếu hoặc quá ngưỡng thì không mởma trận.

Giữa các lượt, chờ cả Backend và worker desired/Ready=1 và queue rỗng; Backend HPA giữ cùng policy, có thể tăng trong lượt và được ghi riêng. Thời gian chờ Backend nguội giữa lượt không cộng vào pod-phút worker trong cửa sổ đo. Ma trận dừng nếu HEAD/workload/tài nguyên/image/rate-limit đổi giữa các lượt.

Collector ghi lỗi quan sát riêng và thử lại; không coi timeoutkubectl là containerk6 đã chết. Chỉ xác nhận terminal qua trạng thái Docker thực. Đối soát chất lượng sampler yêu cầu không có gap>15s, timestamp tăng và phủ hết thời điểm các submission; thiếu dữ liệu không được biến thành pod-phút0 hợp lệ.


## Collector v2 sau lượt chính thức bị loại

Lượt đầu của protocol tại commit a06bef6 đã bị loại vì gap 38.50215s >15s; số liệu/lý do giữ ở `research/results/rejected-keda-late-20261208`. Không tính đây là lượt chính thức đủ điều kiện. Ma trận dừng sau lượt này.

`research_observation.py` chạy ba truy vấn chỉ đọc song song; mỗi subprocess có timeout3s. Chu kỳ5s tính từ đầu lần quan sát, không cộng thêm thời gian truy vấn. CSV có `observation_span_ms`: các giá trị đến từ cửa sổ truy vấn ngắn, không phải snapshot nguyên tử giữa Redis/Kubernetes. Có mẫu ngay trước khi client chạy để phủ thời điểm bài đầu tiên. Khi lệnh lỗi, không tạo sample0 giả. Lỗi quan sát giữ trong JSONL; gap>15s vẫn làm đối soát không đạt.

Conditions/receipt độc lập lưu `measurement_protocol` gồm tên phiên bản, hash observer, timeout và chu kỳ. Phải pilot lại cả steady/late với collector này trước ma trận. Giữ workload, quota và gate; không đổi ngưỡng 15s sau khi thấy dữ liệu không đạt.


## Collector v3 hiện tại

Collector v2 đã không đạt pilot do gap15.292256s >15s; bằng chứng ở `research/results/rejected-pilot-v2-keda-late-20261208`. Collector v3 dùng Pod quan sát riêng qua `research_cluster_observer.py` và `research_observer_agent.py`, quota10m/32Mi request,100m/64Mi limit. Đây là chi phí quan sát nằm trong quota node2CPU/6GiB và được giữ giống nhau giữa mọi mode, ghi vào conditions/signature. Không so số đo v1/v2 với v3 như thí nghiệm cùng điều kiện.

Agent chỉ GET đúng backend/grading-worker Deployments bằng SA giới hạn và LLEN hai queue bằng Redis readerACL. Non-root/read-only/dropALL, không đặc quyền, NetworkPolicy giới hạn DNS/Redis/APIcluster. Không chạy mã nộp. Host chậm lấy log không làm mất mẫu đã ghi trong agent. Log chỉ có timestamp/số liệu hoặc lớp lỗi+thành phần; không ghi exception text, token, password hoặc source.

`observer-raw.jsonl`: toàn bộ dữ liệu gốc, `observer-window.json`: cửa sổ đo định trước, `samples.csv`: tất cả mẫu agent trong cửa sổ đó. `host-observations.csv` chỉ phục vụ vận hành. Cửa sổ bắt đầu bằng mẫu ngay trước client launch; kết thúc sau khi queue/inflight0, worker desired/Ready1 ổn định50s và >=50s sau khi xác nhận client terminal. Startup/idle cooldown ngoài cửa sổ vẫn giữ trong raw để kiểm tra. `validate_export` phát lại raw/hash/window/CSV, kiểm >=50s post-terminal và stable minimum; gap15s không đổi.

`measurement_protocol` chứa hash agent/host observer/helper, controller và các analyzer; hai full-duration pilot phải đạt đúng các hash hiện tại trước ma trận. Mọi thay đổi công cụ đo cần kiểm lại gate pilot. Smoke nhàn rỗi đã đạt nhưng không đủ điều kiện thay pilot. Khi export lỗi, Pod có deadline4900s được giữ để lấy log; tênPod và quyền/quota có trong conditions. Sau khi thu hồi, dọn đúng label phiên quan sát trên hai namespace; không xóa dữ liệu đo để chạy lại.


## Chạy dài hạn tách khỏi terminal Windows

```powershell
python -X utf8 tools/research_background.py --start --pipeline all --seed 42 --repeats 5
```

Launcher tạo childDETACHED/BREAKAWAY, không cửa sổ, mutex theo workspace và execution-state chỉ giữ máy thức tạm thời, không đổi power plan. `all` = hai pilot đúng phiên bản rồi ma trận; phase lỗi dừng pipeline. Có `--pipeline pilots` hoặc `matrix`, toàn bộ guard gốc của controller vẫn áp dụng. Phải commit source sạch trên branchcong/complete-cloudjudge trước khi start. PID và thư mục log riêng được trả về; đối chiếu OSprocess/CreationDate/CommandLine vàcontainer thật để xác nhận đang chạy.

Lượt v3 đầu đã bị gián đoạn bởi node/controller dừng khi client hoàn tất; không tính pilot đạt và đã giữ rawDB/agent ở `research/results/interrupted-pilot-v3-fixed-steady-20261208`. Launcher không tự tiếp tục lượt dở hoặc đổi receipt thành pass. Loglauncher/pilot/matrix giữ local trongaudit/logs; chỉ đóng gói dữ liệu số cần thiết sau đối soát. Khởi động lại đúng profile/PVC bằngMinikube; Docker có thể đổi cổng API, chỉ cập nhật kubeconfig riêng của lab.


### Tiếp tục sau pilot steady đã đạt

Pilot v3 fixed/steady đã đạt và có archive `research/results/pilot-v3-fixed-steady-20261208`. Launcher bị interruption0xC000013A khi kiểmGitstatus giữa phase; pilot đã hoàn tất và không bị vô hiệu bởi lỗi launcher. Git guard mới dùng CREATE_NO_WINDOW, timeout20s, tối đa3thử với interruption/timeout; không đổi lỗi thành output rỗng, không bỏ kiểm tra source sạch.

`--pipeline late-matrix` chạy KEDA/late rồima trận, dùng steady đã đạt nếu exact measurement_protocol và workload hashes vẫn khớp. Chỉ thaylauncher không thay phép đo; gate sẽ từ chối pilot cũ nếu sửa driver/agent/analyzers. Không loại trial đã lỗi khỏi lịch sử.

## Thiếu bộ nhớ host và điều kiện chạy lại

Ma trận ở7df8209 có5lượt đạt, lượt6dừng vì WinError1455; sau drain235/235bài terminal nhưng1false wall-clock TLE.
Xem [archive chưa hoàn tất](../research/results/incomplete-matrix-20261208/README_VI.md), không coi đủ30lượt.
Windows Event2004 xác nhận host thiếu bộ nhớ ảo cùng giai đoạn. Công đã cho phép tăng pagefile F lên64GiB;
runtime xác nhận tăng commit limit ngay, không reboot, không đổi quota node2CPU/6GiB hoặc app image.

`research_host_resources.py` đọc commit headroom trực tiếp bằng GlobalMemoryStatusEx, không cần tạo subprocess.
Controller yêu cầu còn>=16GiB commit trước lượt tải và ngay trước client; lưu cấu hình pagefile/capacity
vào conditions và so cố định giữa các lượt. Đây là guard đầu vào, không bảo đảm host không bị app khác dùng hết
bộ nhớ giữa lượt hoặc tránh mọi paging latency. Không điều chỉnh CPU/wall limit của bài để che lỗi.

`tools/check_memory_recovery.py` dùng lại input194444444vòng/500ms, không recalibrate;
20lượt python-ac với đủ3test sample-sum và13lượt CPU gần giới hạn, tuần tự/đồng thời trên hai runner thật.
Kết quả33/33đạt ở `qa/results/memory-recovery.json`; đây chưa phải full-load pilot.
Gate mới yêu cầu receipt này cùng cấu hình bộ nhớ, rồi hai pilot đủ10phút với exact measurement_protocol mới.
Chạy `--pipeline all --seed 42 --repeats 5` sau commit sạch. Ma trận sau đổi bộ nhớ là cohort mới;
không ghép5lượt cũ với25lượt mới để đủ30. Thu thập đầy đủ cả các lần thất bại.

Export chỉ sau khi controller thực sự dừng; không thay source trong lúc đo:

```powershell
python -X utf8 tools/export_research_evidence.py audit/logs/research-matrix/protocol-<id>.json --head <sha> --output research/results/<new-archive>
python -X utf8 tools/verify_research_evidence.py research/results/<new-archive>
```

Nếu ma trận bị gián đoạn, `--allow-incomplete-report` chỉ cho xuất báo cáo ghi rõ incomplete;
không biến trial lỗi hoặc số lần lặp thiếu thành pass. Export từ chối receipt sai, drift hoặc replay không khớp.

### Quyền riêng tư của summary

Không dùng default `--summary-export`: k6 có thể ghi cả setup_data chứa JWT tài khoản thử.
`research-submit.js/handleSummary` chỉ lưu metrics tới/results/summary.json; đã smoke bằng chính image k6,
không mạng, có setup marker và xác nhận marker không xuất hiện trong output. Exporter có allowlist thứ hai.
Các summary đã bàn giao được bỏ trường ngoài metrics và cập nhật hash minh bạch, không sửa metrics.
120JWT từng push đều đã hết hạn, token hết hạn muộn nhất được API trả401; chi tiết ở
`qa/results/research-privacy-recovery.json`. Lịch sử Git chưa được rewrite; không nói rằng đã xóa token khỏi lịch sử.
