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
