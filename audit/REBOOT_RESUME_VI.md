# Nối tiếp sau khi máy bị tắt — 08/12/2026

Máy tắt tại khoảng09:29:31UTC, node exit137/OOMKilled=false. Không còn process controller sau khi bật lại;
state cũ ghi running không phải bằng chứng sống. Đã phát lại đủ4receipt chính thức ởHEADf951ff7,
1200bài terminal đúng fixture; giữ nguyên raw/window/verdict/DB, không chạy lại4lượt.
Lượt kế tiếp `20261208t092909z-hpa-steady-1-4cae13` bị ngắt ởidle preparation, chưa cóconditions/summary/client.
Giữ recovery-analysis và3frame observer thu hồi, dọn đúng9tài nguyên observer của run đó, không xóaDB/PVC/Redis.

## Phục hồi và điều kiện bộ nhớ

Minikube profile/PVC cũ đã phục hồi, nodequota thực vẫn2CPU/6GiB. Containerd configSHA
`2e84955487d58c7d8d2722abd632bd520c6292026ec956fc37ecd0e2f502b36e` không đổi.
HTTPS/API/Frontend trả200 vớiCA/hostname hợp lệ, HTTPredirect308; workerRedis/APIallow,
PostgreSQL/Internet/KubernetesAPIdeny đạt. Chưa gọi đây là full37suite mới.

Sauboot Windows kích hoạt thêm Cpagefile8287MiB, khác runtime trước. Công chọn **khôi phục điều kiện cũ
để nối26lượt**, có thể reboot thêm. F64GiB đang hoạt động và là entry duy nhất cho lầnboot tới;
đã đọcregistry xác minh. Một lầnRemove-CimInstance làm provider xóa cả hai setting, phát hiện ngay,
đã sửa bằng exactregistryassignmentF65536/65536, xác minh trước khi cho reboot. Không che sự cố này.

Task logon sẽ khôi phục đúng registrylist vốn được ghi nhận ởphiêncũ (`C0/0`, `F65536/65536`) **bằng ghi registry**,
không gọiCIM để cấp pagefileC ởruntime. Sauboot chỉF phải hoạt động; gateGlobalMemoryStatusEx vẫn buộc
commit_limit85586513920byte, physicalRAMvàpaging_files khớp receipt cũ. NếuC lại hoạt động hoặc điều kiện
khác, **không khởi chạy tải**, lưufailedstate để điều tra. Không làm giảsnapshot hoặc bỏgate để nối kết quả.

## Cơ chế tự nối tiếp đã chuẩn bị

ScheduledTask **CloudJudge Resume After Reboot**, AtLogOn của đúnguser, Interactive/Highest, không lưupassword.
Chạy `audit/bin/resume-on-logon.ps1`, tựdisable sau khi tạo detached recoverylauncher.
Launcher `audit/resume_background.py` dùng đúngworkspace mutex cũ chốngpipeline trùng, giữthức tạm,
chờDockerLinux/Minikube/readiness, đối chiếu memory/images/resources/backendHPA/metrics-server/runtime,
DB0unfinished, kernelgVisor, finiteTLS/networkcheck rồi mới chạy tải. Không build/install/import lại dữ liệu.

`audit/resume_matrix.py` đọcprotocol30gốc và phát lại từngreceipt hợp lệ bằng verifier hiện có;
lọc đúng4tuple đãhoànthành, giữ nguyên26tuple còn lại đúngorder/seed/repeat. Chỉ thaydispatchselection,
không sửa filecontroller/workload/observer/analyzer đãcommit. Dùngrunpy để chạy **nguyênfile**
`tools/run_research_matrix.py` với__file__gốc; toànbộhash/functional/pilot/idle/per-run/drain/qualityguard cònnguyên.
AdapterSHA vàfullplan được lưu trongexecution-plan.json. Controller cũ vẫn tạoexecutionprotocol26tuple;
đó là phần cònthiếu củaprotocol30gốc, không phải thiết kế26lượt thay30. Tổng hợp cuối dùngprotocol30gốc,
gồm4receipt trướcshutdown +26receipt saurestore; cần so lạifixedconditions trên cả30.

Dryplan đã kiểm4completed/26remaining và thứtựprotocol. Pythoncompile/PowerShellparser đạt;
testnegative chứng minh runtime trướcreboot bị từchối vì memorydrift trước khi tạo bất kỳ tải nào.
Chưa tuyên bố tựresume sauboot thànhcông trước khi cóPIDthực/receiptpreflight.

Log/state thật saurestart:

* `audit/logs/research-resume/logon-state.json`, `launch.json`, `state.json`.
* `audit/logs/research-resume/launcher.log`, `minikube-recovery.log`, `matrix.log`.
* `audit/logs/research-resume/execution-plan.json` chứa danh sách4skip/26run vàhashadapter.

Task chỉ phục vụrecoverynày, không chạytheogiờ hoặc điều khiểnproduction. Nếuđãdisablemàlauncherfail,
không tự tạo thêmprocess: kiểmPID/mutex/log rồi mới retry. SourceHEAD/phépđogiữnguyênf951ff7;
audithelperchưađưavàoGit để không dirtysource/cohort. Cần công bốadapter/codehash trongbàn giao cuối.

## Việc còn lại

ChờCông lưu việc và xác nhậnreboot (hoặcCông tựrestart). Sauđăngnhập, kiểmtask/PID/runtime memory,
26remainingload chạy tuần tự vàgiữmọireceipt. Nếuruntime memorykhôngkhớp, sửađúngcấuhình trước,
không nớiđiềukiệnso sánh. Cuối cùngđónggói30rawreceipts/gzip/manifest,phátlạioffline,finalhandoverVI,
stagedprivacy/hashreview,commit/push/CI vàlabdrained. Chưa đánh dấugoalcomplete.
