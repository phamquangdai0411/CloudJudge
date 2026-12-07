# Khắc phục CloudJudge

Bắt đầu 08/12/2026 (Asia/Saigon), nhánh cong/complete-cloudjudge, nền 14c4bd3.
Giữ nguyên REPORT_VI.md gốc, SHA256:
655dc338019c50bbb1e5990d1fa00a52c4edb1f36cde2f89697584b8e75be5b2.
Không stage audit cũ/log/cache/fixture vào commit mới.

## Mốc 1: checkout Windows

Nguyên nhân tái hiện: core.autocrlf=true chuyển LF trong Git blob thành CRLF trong shebang,
isolate.cf và Redis script. Audit ghi entrypoint exit255, Isolate parse config lỗi.
Sửa: .gitattributes có phạm vi, chuẩn hóa chỉ file Linux; loại audit/tools khỏi Docker context.
Không thay đổi logic ứng dụng. Giữ COPY --chmod=755 và cách gọi Redis script bằng sh.
Kiểm chứng: check_linux_files.py, verify_worker_runtime.py chạy ENTRYPOINT thật không override,
Redis ACL riêng, Isolate sum và graceful stop. CI thêm runtime smoke và checkout Windows.
Kết quả/commit/push: đang kiểm chứng. Giới hạn: lab runc không chứng minh gVisor/security.

## Các mốc tiếp theo

Queue recovery, logs/sandbox/độ đúng, Kubernetes ba mode/monitoring, Rust parity/benchmark và full E2E
chưa hoàn tất. Mỗi phần phải có bằng chứng và giới hạn riêng; không coi Mốc 1 là hoàn thành toàn yêu cầu.

Kết quả local: 25 file Linux LF/no-BOM/shebang đạt; build runtime/test đạt; entrypoint non-root chế độ
khung exit0; entrypoint thật bật chấm sum qua Redis trả started/completed, accepted100; graceful stop exit0.
Log local: audit/logs/remediation-m1-runtime.log (không đưa log vào Git).
Checkout sạch từ Git index với core.autocrlf=true cũng đạt: 25 file Linux LF; build runtime/test;
entrypoint disabled/enabled, Redis ACL sum accepted100 và graceful stop đều đạt. Không mount config LF
thay thế từ audit: build và runtime dùng chính file trong checkout export.
Log: audit/logs/remediation-m1-clean-checkout.log. Commit Mốc1 chứa mục này; trạng thái push ghi sau lệnh push.

## Trạng thái push và bước đầu Mốc 2

Mốc1 commit c8f74e4 đã push origin/cong/complete-cloudjudge thành công; không merge main.
Mốc2 sửa claim dirty trước BLMOVE và reaper Backend không phụ thuộc worker/inflight, giữ queue schema1.0.
Test Redis thật chèn lỗi LPUSH inflight xác nhận job phục hồi; runtime sum/stop đạt.
Worker:120 passed,34 skipped (không chạy suite security). Node24 npm run check với PostgreSQL17 và Redis8
riêng: lint/typecheck/test/build Backend + Frontend đạt; có test thu hồi job không inflight khi không có Worker.
Logs: audit/logs/remediation-m2-worker.log và remediation-m2-backend.log, không commit log.
Mốc2 mới hoàn thành phần claim/reaper; crash matrix, Redis durability/replay, retry infra vẫn còn.

## Mốc 3 — bảo vệ log (phần độc lập)

Mốc2 claim/reaper commit ea75633 đã push origin/cong/complete-cloudjudge.
Nguyên nhân rò: jsonschema error.message chứa repr giá trị, logger.exception chứa message/traceback
có thể mang source/token. Sửa: ContractViolation chỉ chứa path từ schema và validator keyword;
field không tin cậy bị che; consumer/reaper chỉ ghi loại exception, không nội dung exception/traceback.
Canary kiểm tra source quá dài, input/expected_output sai kiểu, key/credential lạ và grader exception.
Kiểm chứng: 120 passed,39 skipped trong container không mạng, read-only source,512Mi/1CPU/128pids;
ruff check/format. Log local remediation-m3-safe-logs.log không commit.
Đây mới là bảo vệ log worker, không chứng nhận toàn hệ thống không rò dữ liệu; runner riêng,
gVisor, giới hạn và độ đúng dưới tải còn chưa nghiệm thu.

## Mốc 4 — cấu hình ba mode (chỉ validation offline)

Bảo vệ log worker commit da0b70a đã push thành công.
Thêm fixed/HPA-worker/KEDA-pending-only, min1/max2 cùng resources; không đồng thời hai controller worker.
check_scaling_modes.py render cả ba và kiểm tra tài nguyên/controller đạt. set_scaling_mode.py chỉ nhận
context test cloudjudge-* tường minh, đợi controller cũ được bỏ trước apply. Chưa chạy công cụ chuyển mode
vì chưa dựng cụm; max2 chỉ là pilot, không chứng minh hết false TLE hay đã tối ưu.

## Mốc5/6 — pilot Rust và E2E (chưa toàn bộ parity/benchmark)

Rust executable result consumer build/test/fmt/clippy đạt, dùng schema chung; giữ Node làm chính.
Hai mode E2E riêng: 5 submissions C/C++/Python AC/WA/CE, auth/ownership, ID/attempt/outbox đều đạt;
100 duplicate started sau completed ACK/không đổi terminal. RESULT_CONSUMER_ENABLED mặc định true;
chỉ tắt để pilot Rust, Node reaper vẫn hoạt động. Raw pilot sanitized tại experiments/rust-results/pilot.
Có ngân sách tổng API/consumer bằng nhau nhưng một lượt còn nhiễu host, không kết luận Rust nhanh hơn.
Xem README_VI của Rust cho nguồn phiên bản, số đo, giới hạn và rollback; còn parity/fault matrix đầy đủ.

Cụm test riêng cloudjudge-remediation dựng được Kubernetes1.37/containerd2.3.4/Calico,
metrics-server/Ingress Running. gVisor release20261130.0 kiểm SHA512, kernel Pod báo gvisor;
11 ca sandbox AC/WA/CE/RE qua trong Pod gVisor,6 deselected. Namespace deny-all,1CPU/1GiB,
no service-account token, read-only root. Chưa có chứng cứ đủ TLE/MLE/OLE/security/correctness dưới tải.

## Chuẩn bị nghiên cứu và CI

Commit0965f97 (Rust result slice + E2E/pilot) đã push. Quyết định giữ Node chính; chưa parity đầy đủ.
Thêm research plan chính xác300 và60+240, seed/shuffle tái lập, schedule lag/accepted/terminal/falseTLE/errors.
Hai Node plan tests, k6v2.4 inspect và bash -n đạt; chưa chạy nghiên cứu>=5 lượt/tổ hợp.
Sampler sửa timestamp đầy đủ/pending/inflight, chờ drain+về min sau k6; analyzer không tạo dữ liệu giả.
CI thêm Rust build(fmt/test/clippy), scaling invariants và plan test. CI remote chưa được xác minh xanh.

## Mốc3 hoàn thiện runner và kiểm chứng lại trên cụm riêng

Phát hiện: worker cũ vừa giữ Redis credential vừa chạy Isolate privileged. Tách queue worker non-root
và runner không credential qua Unix socket trong cùng Pod gVisor; không SA token; tmp riêng.
Shared IPC cần containerd forward dev.gvisor.* và mount hint pod-scoped, đã tái hiện thiếu socket trước sửa.
Phát hiện thực tế khác: phép fork hữu hạn8 lượt không bị Isolate processes=1 chặn trên gVisor lab.
Thêm cj-run seccomp static fail-closed chặn fork/vfork/clone/clone3 (kể cả ABI x32 bypass), chỉ runtime;
compiler vẫn Isolate riêng có giới hạn. Bài đa luồng/multiprocessing không được hỗ trợ.
Không thay CPU/wall limit của đề; thêm histogram end-to-end tới publish completed.

Kiểm chứng bản build cuối: runtime/test Docker build; entrypoint thật disabled/enabled, sum Redis ACL,
stop exit0;130 passed,37 skipped (các ca cần sandbox riêng). Ruff check/format đạt29file.
Pod gVisor deny-all,1CPU/1GiB/deadline300s:17 verdict tests đạt57.48s;14 finite isolation tests đạt5.12s,
6 ca nguy hiểm không chạy. Qua runner socket thật:localhost metrics,IPC,tmp,secret env,fork hữu hạn đềuBLOCKED.
E2E Kubernetes C/C++/Python AC/WA/CE,401/404,ID/attempt/outbox đạt; nguồn log local final-cluster-e2e,
final-gvisor-suite,final-runner-isolation,final-runtime-check. Worker thật allowRedis/API,denyPG/Internet/APIK8s.
NetworkPolicy không tách container cùng Pod; không coi kiểm tra hữu hạn là chứng nhận bảo mật đầy đủ.
Runner vẫn root/privileged trong gVisor, không cho chạy production runc; compiler nhiều process,
RAM đề dùng maxRSS và address-space headroom, chưa kill cgroup ngay đúng RAMđề. Xem bàn giao mới.
Commit/push phần này được ghi sau khi thực hiện Git; báo cáo kiểm định gốc không sửa.

## Mốc2 bổ sung đối soát/replay và log Backend

Runner/guard commit dbfbf43 đã push thành công. Backend trước đây chưa có công cụ đối soát outbox
đã published nhưng bị mất đuôi Redis. Thêm CLI dry-run mặc định, batch100, tuổi>=7500s,
chỉ submission chưa terminal/cùng attempt; apply phải opt-in, relay phát lại cùng job_id/attempt.
Không auto-replay, không cam kết không mất dữ liệu; operator phải loại job còn chạy trước apply.
Sửa thêm invalid result submission_id có thể chứa source/token: chỉ UUID được phép vào log định danh.
Test canary xác minh giá trị riêng tư không xuất hiện trong log validation Backend.
Node24 npm run check với PostgreSQL17/Redis8 riêng:35Backend+4Frontend đạt; lint/typecheck/build đạt.
Runtime API image build đạt, rollout test thành công; CLI dry-run trên cụm trả outboxIds rỗng đúng trạng thái idle.
Restart graceful Redis/Postgres trên PVC đã giữ marker/count:6.05s/5.11s tới Ready, không thử crash storage.
Cập nhật docs/queue-recovery.md và worker-contract: reaper Backend độc lập, retry RPC, ACK/attempt/RPO/replay.
Log local remediation-replay-safeid-check,remediation-api-final-build,remediation-persistence; không commit log.
