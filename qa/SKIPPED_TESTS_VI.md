# Phân loại 37 ca skip cần sandbox thật

Điều kiện skip trong cả hai file: `CJ_SANDBOX_TESTS != 1` **hoặc** không tìm thấy `isolate`. Các ca này cần runtime Isolate với quyền cần thiết; CI/smoke không có sandbox phải giữ skip. Không bỏ assertion hoặc gắn nhãn pass cho một lượt không chạy.

Đợt này đã chạy đủ **17 ca tích hợp + 20 ca security = 37 ca riêng biệt**, giữ nguyên assertion. Bằng chứng: [full-security.json](results/full-security.json), thời gian suite 86.45 giây. Một lần chạy lại preflight finite-process nằm ngoài tổng 37, không tính thành ca mới.

Công cụ [check_gvisor_suite.py](../tools/check_gvisor_suite.py) giới hạn cụm lab local 2 CPU/6 GiB; Pod dùng một lần có quota 1 CPU/1 GiB, deadline 300 giây, tmpfs hữu hạn, deny-all, không token ServiceAccount. Xác nhận kernel gVisor và finite-fork bị chặn trước nhóm nguy hiểm; Pod được xóa trong finally. Các payload này không được chạy trên host. Pod thực tế đã xóa trước khi lưu imageID; receipt chỉ có cached image của node ở cuối, chưa chứng minh digest riêng của Pod đã xóa.

Danh mục sau trích từ AST của test hiện tại, không import/chạy payload trên host. JSON máy đọc: [skipped-tests-inventory.json](skipped-tests-inventory.json). `case-N` là thứ tự tham số trong decorator, không đổi nội dung test.

| STT | Test / tham số | Yêu cầu | Bằng chứng code |
|---|---|---|---|
| 1 | `test_accepted / case-1` | AC, điểm và thời gian/RAM của C/C++/Python | [test_sandbox_integration.py:59](../grading-worker/tests/test_sandbox_integration.py#L59) |
| 2 | `test_accepted / case-2` | AC, điểm và thời gian/RAM của C/C++/Python | [test_sandbox_integration.py:59](../grading-worker/tests/test_sandbox_integration.py#L59) |
| 3 | `test_accepted / case-3` | AC, điểm và thời gian/RAM của C/C++/Python | [test_sandbox_integration.py:59](../grading-worker/tests/test_sandbox_integration.py#L59) |
| 4 | `test_wrong_answer_partial_score / single` | WA và điểm từng test | [test_sandbox_integration.py:66](../grading-worker/tests/test_sandbox_integration.py#L66) |
| 5 | `test_compile_error / case-1` | CE và compile_output, test không được chạy | [test_sandbox_integration.py:82](../grading-worker/tests/test_sandbox_integration.py#L82) |
| 6 | `test_compile_error / case-2` | CE và compile_output, test không được chạy | [test_sandbox_integration.py:82](../grading-worker/tests/test_sandbox_integration.py#L82) |
| 7 | `test_compile_error / case-3` | CE và compile_output, test không được chạy | [test_sandbox_integration.py:82](../grading-worker/tests/test_sandbox_integration.py#L82) |
| 8 | `test_time_limit_cpu / single` | Dừng vòng lặp theo CPU | [test_sandbox_integration.py:89](../grading-worker/tests/test_sandbox_integration.py#L89) |
| 9 | `test_time_limit_wall / single` | Dừng ngủ/chờ theo wall time | [test_sandbox_integration.py:94](../grading-worker/tests/test_sandbox_integration.py#L94) |
| 10 | `test_memory_limit / case-1` | MLE cho C/Python | [test_sandbox_integration.py:110](../grading-worker/tests/test_sandbox_integration.py#L110) |
| 11 | `test_memory_limit / case-2` | MLE cho C/Python | [test_sandbox_integration.py:110](../grading-worker/tests/test_sandbox_integration.py#L110) |
| 12 | `test_runtime_error / case-1` | RE cho tín hiệu/exit khác 0/ngoại lệ | [test_sandbox_integration.py:124](../grading-worker/tests/test_sandbox_integration.py#L124) |
| 13 | `test_runtime_error / case-2` | RE cho tín hiệu/exit khác 0/ngoại lệ | [test_sandbox_integration.py:124](../grading-worker/tests/test_sandbox_integration.py#L124) |
| 14 | `test_runtime_error / case-3` | RE cho tín hiệu/exit khác 0/ngoại lệ | [test_sandbox_integration.py:124](../grading-worker/tests/test_sandbox_integration.py#L124) |
| 15 | `test_runtime_error / case-4` | RE cho tín hiệu/exit khác 0/ngoại lệ | [test_sandbox_integration.py:124](../grading-worker/tests/test_sandbox_integration.py#L124) |
| 16 | `test_output_limit / single` | OLE cho output quá giới hạn | [test_sandbox_integration.py:129](../grading-worker/tests/test_sandbox_integration.py#L129) |
| 17 | `test_example_job_from_contract / single` | Job mẫu đúng hợp đồng | [test_sandbox_integration.py:135](../grading-worker/tests/test_sandbox_integration.py#L135) |
| 18 | `test_attack_blocked / localhost worker metrics` | Cô lập mạng, file, IPC, tiến trình và môi trường | [test_security.py:116](../grading-worker/tests/test_security.py#L116) |
| 19 | `test_attack_blocked / runner IPC socket` | Cô lập mạng, file, IPC, tiến trình và môi trường | [test_security.py:116](../grading-worker/tests/test_security.py#L116) |
| 20 | `test_attack_blocked / đọc /etc/shadow` | Cô lập mạng, file, IPC, tiến trình và môi trường | [test_security.py:116](../grading-worker/tests/test_security.py#L116) |
| 21 | `test_attack_blocked / đọc /etc/passwd của Worker` | Cô lập mạng, file, IPC, tiến trình và môi trường | [test_security.py:116](../grading-worker/tests/test_security.py#L116) |
| 22 | `test_attack_blocked / ghi vào /usr/bin` | Cô lập mạng, file, IPC, tiến trình và môi trường | [test_security.py:116](../grading-worker/tests/test_security.py#L116) |
| 23 | `test_attack_blocked / kết nối Internet` | Cô lập mạng, file, IPC, tiến trình và môi trường | [test_security.py:116](../grading-worker/tests/test_security.py#L116) |
| 24 | `test_attack_blocked / kết nối Kubernetes API` | Cô lập mạng, file, IPC, tiến trình và môi trường | [test_security.py:116](../grading-worker/tests/test_security.py#L116) |
| 25 | `test_attack_blocked / phân giải DNS` | Cô lập mạng, file, IPC, tiến trình và môi trường | [test_security.py:116](../grading-worker/tests/test_security.py#L116) |
| 26 | `test_attack_blocked / đọc box khác` | Cô lập mạng, file, IPC, tiến trình và môi trường | [test_security.py:116](../grading-worker/tests/test_security.py#L116) |
| 27 | `test_attack_blocked / thấy tiến trình khác` | Cô lập mạng, file, IPC, tiến trình và môi trường | [test_security.py:116](../grading-worker/tests/test_security.py#L116) |
| 28 | `test_attack_blocked / mount hệ thống file` | Cô lập mạng, file, IPC, tiến trình và môi trường | [test_security.py:116](../grading-worker/tests/test_security.py#L116) |
| 29 | `test_attack_blocked / đọc biến môi trường của Worker` | Cô lập mạng, file, IPC, tiến trình và môi trường | [test_security.py:116](../grading-worker/tests/test_security.py#L116) |
| 30 | `test_private_tmp_does_not_reach_worker / single` | Tmp riêng, không ghi ra Worker | [test_security.py:124](../grading-worker/tests/test_security.py#L124) |
| 31 | `test_fork_bomb_contained / single` | Giới hạn tạo tiến trình và cleanup | [test_security.py:132](../grading-worker/tests/test_security.py#L132) |
| 32 | `test_infinite_loop_and_sleep_are_stopped / case-1` | Dừng CPU loop/sleep vô hạn | [test_security.py:142](../grading-worker/tests/test_security.py#L142) |
| 33 | `test_infinite_loop_and_sleep_are_stopped / case-2` | Dừng CPU loop/sleep vô hạn | [test_security.py:142](../grading-worker/tests/test_security.py#L142) |
| 34 | `test_huge_file_write_is_limited / single` | Giới hạn file/output | [test_security.py:147](../grading-worker/tests/test_security.py#L147) |
| 35 | `test_memory_bomb_contained / single` | Giới hạn bộ nhớ trước payload cấp phát vô hạn | [test_security.py:152](../grading-worker/tests/test_security.py#L152) |
| 36 | `test_kill_all_processes_does_not_hurt_worker / single` | Mã nộp không giết được Worker | [test_security.py:157](../grading-worker/tests/test_security.py#L157) |
| 37 | `test_finite_process_creation_is_denied / single` | Tạo tiến trình hữu hạn bị chặn; preflight trước fork bomb | [test_security.py:165](../grading-worker/tests/test_security.py#L165) |
