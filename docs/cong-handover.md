# Bàn giao Web/API, bộ đề và QA — đợt triển khai tiếp theo

Nhánh cong/complete-cloudjudge, điểm xuất phát0861145. Báo cáo này theo dõi bằng chứng từng mốc;
không coi danh sách tính năng hay dữ liệu mẫu là kết quả nghiệm thu.

## Web/API

Frontend đang triển khai trên API Node hiện có: đăng nhập, logout cục bộ (JWT hiện chưa có revoke server),
phiên chỉ trong bộ nhớ; danh sách/chi tiết đề, ví dụ công khai; submit C/C++/Python theo allowedLanguages;
poll bounded/backoff và lịch sử/chi tiết kết quả. Statement hiển thị text an toàn, không chèn HTML.
Có lỗi/loading/empty, Retry-After, chống double submit. Thêm deadline15s mỗi request và bỏ phản hồi thuộc phiên cũ.
React integration kiểm chuỗi login/problem/submit/result/history/logout và401;9frontend tests đạt, lint/typecheck/build đạt.
Đây là test với response hợp đồng mô phỏng, không thay nghiệm thu trình duyệt/two-account UI.
Backend quyền sở hữu vẫn là nguồn kiểm soát, không thay bằng ẩn nút. Rust không mở rộng.

## Bộ đề

Đã tạo30bài mới ngoài sample-sum, tại problems/<slug>; qa/reference và qa/wrong giữ lời giải ngoài frontend.
Bộ test nhỏ đầu tiên qua runner thật:60/60 lượt đúng dự kiến (30AC/30WA). Bộ bổ sung biên10000phần tử/ký tự cũng60/60đúng dự kiến; xem qa/results/bank-sequential.json.
Golden output khai báo riêng, không sinh bằng cách chạy lời giải chuẩn; kết quả runner đối chiếu golden này.
Lần đầu sinh nguồn bị lỗi escape nên CE, đã giữ bank-initial-generator-syntax.json và sửa; không coi đó là lỗi sandbox.
Importer trên DB test riêng đã kiểm tra31slug (gồm sample-sum), import lại unchanged/không tăng số bản ghi; đổi một bộ test chỉ tăng version bài đó.
Đã seed lab cloudjudge-remediation và kiểm qua API→queue→worker→DB:62/62tuần tự fixed1 và62/62khi8client/KEDA2worker đều đúng verdict, gồm C/C++ đại diện; đối chiếu đúng test count từng đề.
Mỗi submission đã kiểm tài khoản khác trả404; API chỉ trả1sample công khai, không testCases/sourceCode.
Dữ liệu ở qa/results/bank-api.json; đây là parity chức năng, không phải benchmark kiểm soát nhiễu.
Output limit128KiB cho phép in10000số có dấu (tối đa120000byte); limitCPU1000ms/RAM256MiB cho bài cơ bản, còn cần QA dưới tải.

## QA và thử nghiệm

37skip ở runtime smoke trước:17sandbox integration +20security cases; trong20security đã chạy riêng14ca hữu hạn,
6ca còn lại gồm fork bomb, hai loop/sleep, huge-file, memory bomb, kill-all.
Đợt này đã chạy đủ37/37ca trên Pod gVisor dùng một lần,1CPU/1GiB,deny-all,noSA,deadline300s;86.45s, không bỏ assertion.
Có preflight xác nhận kernelgVisor và fork hữu hạn bị chặn trước nhóm nguy hiểm; không chạy mã này trên host/runc.
Danh mục đủ 37 ca, điều kiện và yêu cầu: [qa/SKIPPED_TESTS_VI.md](../qa/SKIPPED_TESTS_VI.md).
Kết quả qa/results/full-security.json;37skip ở smoke thường vẫn đúng điều kiện, không đổi chúng thành pass trong môi trường thiếu sandbox.
Bằng chứng37ca không thay thế kiểm tra bài sát giới hạn/cleanup và thử nghiệm nghiên cứu. Corpus30bài qua API đã so tuần tự/đồng thời, không mismatch trong124lượt đó.
Research schedules/3mode có ở load-tests/RESEARCH_VI.md và docs/scaling-modes.md; trạng thái các pilot/lượt chính thức được ghi ở cuối tài liệu này.
Chỉ chạy pilot/ma trận sau corpus/mismatch và phép đo đạt. Không gọi pilot là NCKH chính thức.

## Trạng thái Git và bằng chứng

Nhóm nối Web với API đã qua npm run check trong Node24 với PostgreSQL17/Redis8 test riêng:
lint/typecheck/test/build đạt. Commit nhóm này ghi trong git log; browser/two-account UI chưa nghiệm thu.
Log local audit/logs/cong-web-build.log và cong-web-check.log, không commit log.
Web commit4cac7e4 đã push. Image frontend mới build/load/rollout thành công.
Browser inventory hiện rỗng, createBrowserTab(iab) trả Browser is not available: iab; chưa có kiểm chứng UI bằng trình duyệt.
Không đổi hạn chế bảo mật/certificate để vượt bước này; vẫn tiếp tục kiểm tra độc lập bộ đề/worker.
Vault/OPA/mã hóa/khảo sát/bài báo chưa được coi là hoàn thành trong đợt này.

## Danh sách30bài mới đã kiểm qua runner thật

|Slug|Bài|Số test|Chuẩn|Sai tiêu biểu|
|---|---|---|---|---|
|difference|Hiệu hai số|4|AC|WA|
|product|Tích hai số|4|AC|WA|
|max-two|Số lớn hơn|4|AC|WA|
|parity|Chẵn hay lẻ|4|AC|WA|
|sign|Dấu của số|4|AC|WA|
|leap-year|Năm nhuận|4|AC|WA|
|triangle|Kiểm tra tam giác|4|AC|WA|
|min-three|Nhỏ nhất trong ba số|4|AC|WA|
|sum-n|Tổng từ một đến n|4|AC|WA|
|factorial|Giai thừa|4|AC|WA|
|digit-sum|Tổng chữ số|4|AC|WA|
|reverse-number|Đảo số nguyên|4|AC|WA|
|gcd|Ước chung lớn nhất|5|AC|WA|
|lcm|Bội chung nhỏ nhất|5|AC|WA|
|prime|Kiểm tra số nguyên tố|6|AC|WA|
|divisor-count|Đếm ước dương|4|AC|WA|
|fibonacci|Số Fibonacci|4|AC|WA|
|power-two|Lũy thừa của hai|4|AC|WA|
|array-max|Phần tử lớn nhất|5|AC|WA|
|array-sum|Tổng mảng|5|AC|WA|
|count-even|Đếm phần tử chẵn|5|AC|WA|
|reverse-array|Đảo mảng|5|AC|WA|
|sort-array|Sắp xếp tăng dần|5|AC|WA|
|first-index|Tìm vị trí đầu tiên|5|AC|WA|
|distinct-count|Đếm giá trị phân biệt|5|AC|WA|
|second-largest|Giá trị lớn thứ hai|5|AC|WA|
|palindrome|Chuỗi đối xứng|5|AC|WA|
|vowel-count|Đếm nguyên âm|5|AC|WA|
|word-count|Đếm từ|5|AC|WA|
|balanced-parentheses|Ngoặc đơn cân bằng|5|AC|WA|

## QA sát giới hạn và cleanup

qa/results/limits-cleanup.json:10lượt liên tiếp không tăng process (giữ3), không để lại file box; RAM12MiB/20MiB dưới/trên limit16MiB trả AC/MLE; wall1.8s/2.2s quanh wall2s trả AC/TLE; output65536/65537byte quanh64KiB trả AC/OLE. RAM phân loại maxRSS sau chạy, chưa hard cgroup kill đúng ngưỡng đề.
qa/results/cpu-parity.json:calibrate input rồi cố định194444444vòng lặp và limit500ms;3baseline +10chạy theo cặp trên2runner đềuAC. Không giảm input hoặc tăng limit sau khi thấy mismatch. Đây là kiểm chứng corpus hữu hạn trên lab, không bảo đảm mọi bài sát limit.

## Điều phối thử nghiệm mới

tools/run_research_matrix.py chuẩn bịpilot/ma trận fixed-HPA-KEDA×steady-late, guard QA/seed/context/CA thật; ma trận yêu cầu code sạch và2pilot đạt cùng workload.
Pilot fixed/steady đã đủ300/300terminal vàdrain; đối soát độc lập0mismatch/falseTLE/system_error, maxlag1ms, p50/p95DB1484.771/10931.608ms.
Giữreceiptlỗi ban đầu do đọc Ratekeyrate thay vìvalue, đã sửa parser vàtest2format; xem research/results/pilot-fixed-steady-20261208.
Pilot KEDA/late60+240 đạt300/300terminal,0mismatch/falseTLE/system_error,lag1ms,observedmaxqueue178,worker1→2→1; p95khoảng410giây.
Hai profile đã có pilot đạt cùngworkload hashes; không so sánh hai mode chỉ từ hai pilot khác profile. Ma trận đầu đã mở ở commit a06bef6 và dừng ở lượt đầu do chất lượng sampler, chi tiết bên dưới. Xem load-tests/RESEARCH_VI.md.

## Lượt chính thức đầu bị loại và sửa phép đo

Commit `a06bef6` đã push và CI đạt 8/8 job. Protocol 30 lượt đã chạy lượt đầu KEDA/late, seed 43, ngày 2026-12-07 UTC. Lượt này nhận đủ 300 bài và chấm xong 300 bài, không mismatch/false TLE/system error. p95 DB là 584239.514 ms; HTTP lỗi khoảng 0.07986% trên 65116 request, khác với số submission và lỗi hệ thống khi chấm.

Bộ đối soát đã dừng ma trận vì một gap sampler 38.50215 giây vượt ngưỡng 15 giây. Chưa có lượt chính thức đủ điều kiện, 29 lượt còn lại chưa chạy. Bằng chứng đầy đủ ở `research/results/rejected-keda-late-20261208`; giữ cả receipt độ đúng true và receipt chất lượng đo false.

Collector được sửa để ba truy vấn độc lập chạy song song, timeout 3 giây mỗi lệnh, chu kỳ khởi đầu mẫu 5 giây; ghi `observation_span_ms` và lấy một mẫu trước khi khởi động client. Nếu không đọc được, ghi lỗi và bỏ mẫu đó, không coi queue bằng 0. Gate gap 15 giây và phủ hết timeline vẫn giữ nguyên. Chưa định vị được lệnh nào gây gap trong phiên bản cũ vì không có log thời lượng từng lệnh.

Bản sửa qua 7 test công cụ. Điều kiện mở ma trận yêu cầu hai profile pilot đạt cùng workload và cùng `measurement_protocol` mới; hai pilot cũ không tự động được tái sử dụng để vượt gate này. Không đổi image, tài nguyên hoặc lịch tải nhằm che lỗi quan sát.

## Retry, job trùng, worker restart và sự kiện khác thứ tự

Phần queue/consumer không thay đổi trong đợt Web/bộ đề này; sử dụng lại bằng chứng kiểm định trước, không gọi đó là một lần fault-injection mới trong lúc benchmark.

| Tình huống | Bằng chứng | Phạm vi/giới hạn |
|---|---|---|
| Worker bị xóa khi có processing claim | [worker-crash.json](../audit/evidence/remediation-20261208/worker-crash.json) | Năm bài C/C++/Python sau phục hồi đúng AC/WA/CE; bài đầu E2E 37.424s, không phải thời gian reaper thuần |
| Worker chết/restart, heartbeat hết hạn | [test_consumer_redis.py:83](../grading-worker/tests/test_consumer_redis.py#L83), [122](../grading-worker/tests/test_consumer_redis.py#L122) | Redis ACL thật trong suite trước; không chứng minh mọi instruction crash window |
| Hai reaper và job trùng | [test_reaper.py:63](../grading-worker/tests/test_reaper.py#L63) | Reaper không phát trùng trong test; mô hình tổng thể vẫn at-least-once |
| Completed rồi started/duplicate | [api.test.ts:178](../backend/tests/integration/api.test.ts#L178) | DB thật giữ trạng thái terminal, không bị sự kiện cũ ghi đè; CI a06bef6 đạt |
| Retry vượt giới hạn | [test_consumer.py:159](../grading-worker/tests/test_consumer.py#L159) | Kết thúc system_error/dead thay vì retry vô hạn; chưa có delayed backoff riêng cho outage |
| Lỗi Redis trước ACK | [test_consumer.py:221](../grading-worker/tests/test_consumer.py#L221) | Test requeue_own; chấm lặp có thể xảy ra, không cam kết exactly-once |

Giới hạn vận hành đầy đủ ở [REMEDIATION_VI.md](../audit/REMEDIATION_VI.md) và [remediation-handover.md](remediation-handover.md). Những kiểm tra này không chứng minh RPO0 khi mất storage, không thay backup hoặc đối soát bài kẹt.

## Collector v3: dữ liệu gốc trong cluster

Pilot collector v2 seed43 cũng hoàn tất300/300 bài đúng verdict, nhưng gap15.292256s vượt gate15s; lưu tại `research/results/rejected-pilot-v2-keda-late-20261208`. Vẫn chưa có lượt chính thức đủ điều kiện. Không dùng pilot v1/v2 để mở ma trận v3.

Bộ thu mẫu mới chạy trong một Pod riêng, dùng image worker đã cache nhưng chỉ chạy mã quan sát tin cậy; không nhận job, không chạy mã nộp. Quota request10m/32Mi, limit100m/64Mi, non-root/read-only/drop ALL/no privilege escalation. ServiceAccount chỉ GET đúng hai Deployment backend/grading-worker; Redis dùng userkeda chỉ đọc độ dài queue; NetworkPolicy mở DNS, Redis và API cluster, không sửa quyền mạng của worker/sandbox.

Agent ghi timestamp và dữ liệu số vào stdout mỗi5s, timeout2s cho truy vấn. Host chỉ lấy log để theo dõi/drain; `host-observations.csv` là góc nhìn của host, `samples.csv` được xuất từ agent và là nguồn đo. `observer-raw.jsonl` giữ toàn bộ chuỗi gốc; `observer-window.json` khai báo từ mẫu trước client launch đến drain và >=50s sau xác nhận client kết thúc. Thời gian chờ baseline/backend nguội được loại theo cửa sổ đã định trước, không chọn mẫu sau khi thấy số xấu. Đối soát phát lại raw/hash/cửa sổ, yêu cầu CSV khớp toàn bộ mẫu trong cửa sổ và giữ gate gap15s.

Smoke runtime đã đạt: [observer-v3-smoke.json](../qa/results/observer-v3-smoke.json). API/Redis trả dữ liệu thật; auth can-i cho phép GET hai Deployment và từ chối GET Secret/GET frontend/PATCH backend; cửa sổ nguyên vẹn và dọn hết Pod/SA/Role/Binding/ConfigMap/Policy đã được kiểm trên cả hai namespace. Đây chỉ là smoke lúc nhàn rỗi; chưa thay pilot đủ300bài của hai profile. Công cụ có12test đạt.

Nếu lấy log cuối thất bại, observer được giữ trong deadline4900s để thu hồi log, tênPod ở conditions; cần lấy đủ bằng chứng rồi dọn đúng tài nguyên có label `cloudjudge.dev/research-observer=<tênPod>` trên lab. Không tự xóa Pod trước khi export thành công. Bình thường context manager dọn các tài nguyên của đúng phiên quan sát sau export.

## Gián đoạn lab và chạy nền dài hạn

Lượt v3 fixed/steady tại commit6533453 bị dừng sau khi client nộp và chấm xong300bài, trước receipt drain/export cuối. Không còn controller host; nodeDocker dừng137, OOMKilled=false, nguyên nhân cụ thể chưa chứng minh. Lượt KEDA/late nối sau không chạy. Đã thu hồi136mẫu agent và đủ300dòngDB, đối chiếu từngfixture cho0mismatch/falseTLE/system_error, nhưng thiếu completed measurement window nên không tính pilot đạt. Xem [bằng chứng gián đoạn](../research/results/interrupted-pilot-v3-fixed-steady-20261208/README_VI.md).

Lab đã phục hồi cùng node/PVC: Web/API/Redis/PostgreSQL/worker Ready, runner kernel4.19.0-gVisor; worker kết nốiRedis được nhưng TCPPostgreSQL/APIcluster bị timeout sau khi DNS phân giải thành công; DBkhông còn queued/running; đã dọn đúng tài nguyên observer/client cũ. Cấu hình containerd giữ hash và quota2CPU/6GiB. Đây là kiểm tra phục hồi mục tiêu, không gọi thành một lần full-suite37ca mới.

`tools/research_background.py --start --pipeline all --seed 42 --repeats 5` tạo tiến trình Windows tách khỏi terminal/job cha, dùng mutex chống hai launcher cùng workspace. Parent yêu cầu hệ thống giữ thức trong thời gian chạy, vẫn cho màn hình tắt; bỏ yêu cầu khi kết thúc, không đổi power plan. Primitive smoke đã xác nhận child sống sau khi parent thoát, mutex và execution-state hoạt động; xem [research-background-smoke.json](../qa/results/research-background-smoke.json). Chưa lấy đó làm bằng chứng cả pipeline đã hoàn tất.

```powershell
python -X utf8 tools/research_background.py --start --pipeline all --seed 42 --repeats 5
```

Pipeline `all` lần lượt fixed/steady pilot, KEDA/late pilot, rồi ma trận30lượt; một phase lỗi sẽ dừng các phase sau. `pilots` hoặc `matrix` chỉ chọn đoạn tương ứng; `matrix` vẫn phải qua gate hai full-duration pilot cùng phiên bản phép đo, không bypass được bằng launcher. Log vàstate ở thư mục local `audit/logs/research-background/<id>` bị ignore. Khi kiểm tiến độ phải đối chiếuPID/CreationDate/CommandLine thực vàcontainer/node; state/progress file không đủ chứng minh liveness. Nếu máy hoặc Docker dừng, giữ bằng chứng lượt dở, xác minh process thực đã dừng trước khi quyết định chạy lại. Không tự nhận đủ30lượt từ trạng thái launcher.

Khi resume node đã dừng, dùng đúng `MINIKUBE_HOME`, `KUBECONFIG` riêng và `minikube start -p cloudjudge-remediation` như helper bootstrap. Lần phục hồi này khởi động dịch vụ thủ công trước khi Minikube khôi phục aliascontrol-plane nên phải tạo lại Podkube-proxy; không đổi quy tắcNetworkPolicy hoặc cấu hình containerd để vượt kiểm tra.

## Pilot steady v3 đạt; tiếp tục từ late

Pilot `20261208t053332z-fixed-steady-0-53d6f9` đã hoàn tất bình thường:300/300 bài đúng verdict,0mismatch/falseTLE/system_error, p50/p95DB1341.676/10708.509ms. Có136mẫu, gapmax5.226958s, window/raw/hash/CSV khớp vàdrain/post-terminal50s đạt. Dữ liệu nén đã replay hợp lệ từ archive [pilot-v3-fixed-steady-20261208](../research/results/pilot-v3-fixed-steady-20261208/README_VI.md). Đây là pilot, không tính vào30lượt chính thức.

Sau khi pilot exit0, launcher dừng ởGitstatus giữa hai phase, mã0xC000013A; chưa cólate/matrix workload được khởi chạy. Giữ trạng thái launcher vàchi tiết lỗi trong cùng archive. Chưa xác định tác nhân gây interruption. Launcher được sửa để Git trênWindows không tạo console và retry tối đa3lần chỉ với interruption này/timeout; lỗi khác hoặc lỗi lặp vẫn dừng, dirty output vẫn không rỗng.14test công cụ đạt. Driver/agent/analyzers không thay đổi, đã so exact measurement_protocol với pilot đạt.

```powershell
python -X utf8 tools/research_background.py --start --pipeline late-matrix --seed 42 --repeats 5
```

`late-matrix` chỉ tiếp tục pilotKEDA/late (seed43) rồi gọima trận. Gate cũ vẫn yêu cầu cả hai profile pilot đạt đúng hash công cụ hiện tại; không bypass bằng trạng tháilauncher. Không chạy lại steady đã đủ bằng chứng chỉ để tạo receipt mới.

## Cập nhật sau lỗi bộ nhớ host

Pilot KEDA/late v3 tại7df8209 đã đạt300/300,0mismatch/falseTLE/system_error; raw/window đã replay.
Archive [pilot-v3-keda-late-20261208](../research/results/pilot-v3-keda-late-20261208/README_VI.md).
Sau hai pilot đạt, ma trận đã có5lượt đủ bằng chứng; lượt6bị Windows WinError1455 ở CreateProcess và dừng pipeline.
Lượt dở nhận235bài, sau drain235terminal; có1false wall-clock TLE của python-ac, CPU240ms ở test lỗi.
Không còn được phát biểu độ đúng luôn đạt dưới mọi điều kiện tải; không nâng time limit để bỏ lỗi.

Năm lượt đạt, lượt lỗi và24lượt chưa chạy được công bố ở
[incomplete-matrix-20261208](../research/results/incomplete-matrix-20261208/README_VI.md).
Archive ghi rõ complete=false; không phải ma trận30lượt hoàn chỉnh hay kết luận so sánh NCKH.
Windows Event2004 và259668KiBfree virtual sau lỗi xác nhận host thiếu bộ nhớ ảo cùng giai đoạn;
chưa chứng minh đây là nguyên nhân duy nhất của false TLE.

Công đã cho phép cấp thêm bộ nhớ. Pagefile F64GiB đã có hiệu lực runtime ngay, không khởi động lại;
giữ quota node2CPU/6GiB và image ứng dụng. [pagefile-recovery.json](../qa/results/pagefile-recovery.json)
phân biệt cấu hình với runtime. Kiểm mục tiêu sau sửa môi trường33/33đạt:
20Python AC và13CPU sát500ms, input194444444vòng giữ nguyên, có tuần tự/chạy theo cặp;
[memory-recovery.json](../qa/results/memory-recovery.json). Đây không thay full-profile pilot.

Controller bổ sung guard>=16GiBfree commit trước tải, lưu/so cấu hình host giữa các lượt và yêu cầu hai pilot mới
đúng measurement_protocol. Chạy lại cohort30lượt sau thay đổi môi trường; không ghép5lượt cũ vào cohort mới.
Kết quả cuối của cohort mới vẫn đang chờ thực hiện. Browser inventory kiểm lại vẫn apps[]/browsers[];
chưa có nghiệm thu browser/mobile visual, không gọi React contract tests là UI E2E thật.

Rà soát staged artifact phát hiện k6 summary mặc định chứa setup_data/users/JWT. Đã sửa:
chỉ giữ metrics trong các summary bàn giao, cập nhật SHA công khai, không đổi số liệu đo;
`handleSummary` mới chỉ ghi metrics và bỏ `--summary-export`. Export-only smoke bằng image k6 thật đạt,
không mạng/không nộp bài; bộ đóng gói có allowlist và từ chối mẫu credential trong metrics.
120JWT test từng push đều đã hết hạn, muộn nhất06:33:56Z; JWT muộn nhất được API từ chối401.
Không signing key nào bị xuất. Không rewrite lịch sử/force push nên token test hết hạn vẫn có trong Git history.
Đính chính nhận định trước đây rằng các summary không có token; xem
[research-privacy-recovery.json](../qa/results/research-privacy-recovery.json).
