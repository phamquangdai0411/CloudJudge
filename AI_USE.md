# Khai báo sử dụng AI

Cập nhật 12/12/2026. Tệp này trả lời bốn câu: dùng công cụ AI nào, cho phần việc nào, ai kiểm tra lại và kiểm tra bằng cách nào.
Kèm theo là phần khai báo việc nhóm đã viết lại lịch sử commit ngày 10/12/2026 (mục 4).

## 1. Công cụ

- **Claude Code** (Anthropic), chạy trong VS Code và terminal trên máy của thành viên. Model ghi trong dòng `Co-Authored-By`
  của commit: Claude Opus 5.5 và Claude Sonnet 5.5.
- Cách dùng: thành viên giao việc cụ thể (viết hoặc sửa mã, viết test, chạy lệnh kiểm tra, soạn tài liệu). Claude Code đọc mã,
  đề xuất thay đổi và chạy lệnh trên máy của thành viên đó. Thành viên đọc lại thay đổi, chạy test rồi mới commit.
- Quy tắc cho cả thành viên và AI nằm trong [CLAUDE.md](CLAUDE.md): không hardcode bí mật, không chạy mã người dùng ngoài sandbox,
  **không bịa số liệu** (số đo phải là số đo thật kèm điều kiện, chưa đo thì ghi "chưa đo"), không tuyên bố hoàn thành khi chưa
  kiểm thử, mỗi tính năng phải có test.

## 2. Số commit theo lịch sử gốc

Đếm trên lịch sử gốc, tag [`ban-nop-1`](https://github.com/phamquangdai0411/CloudJudge/tree/ban-nop-1) (108 commit, trong đó 5 commit merge):

| Tác giả commit | Commit thường | Có dòng `Co-Authored-By: Claude` | Không có dòng này |
|---|---:|---:|---:|
| Claude (tác giả là AI) | 27 | 27 | 0 |
| Lưu Lý Công (Kong-coder) | 48 | 22 | 26 |
| Phạm Quang Đại (tài khoản phamquangdai0411, gồm cả phần hạ tầng Hân làm, xem README) | 28 | 27 | 1 |

Dòng `Co-Authored-By` do Claude Code tự thêm khi nó tham gia viết commit; nhóm giữ nguyên các dòng này.

## 3. Dùng AI cho phần việc nào, ai kiểm tra, kiểm tra thế nào

| Phần việc | Commit | Vai trò của AI | Người kiểm tra | Cách kiểm tra |
|---|---|---|---|---|
| Tích hợp chức năng giảng viên/quản trị (09/12): Vault Transit ở Backend, refresh token xoay vòng, màn hình giảng viên/quản trị, endpoint `/metrics`, backoff khi chấm lại, form đăng ký, bộ test E2E Playwright, tài liệu roadmap, bản nháp báo cáo, phiếu khảo sát | 27 commit tác giả Claude (ví dụ `dbcb0ea`, `f50f1a8`, `b55ad80`, `c606df5`, `26cb021`) | Viết mã, test và tài liệu theo yêu cầu | Phạm Quang Đại (review và merge PR #3), Lưu Lý Công (gộp vào nhánh tích hợp) | CI 8/8 job xanh trên PR #3; E2E trên trình duyệt thật; Đại viết thêm test E2E với Worker thật (`939fb0b`); đo chi phí Vault A/B 5 vòng ([docs/vault-overhead-measurement.md](docs/vault-overhead-measurement.md)) |
| Hạ tầng, Worker và Backend trên tài khoản của Đại (05–09/12): Worker Isolate trong gVisor, Prometheus/Grafana, Gatekeeper, Ingress TLS, Vault, Trivy, luồng chấm bài, API giảng viên/quản trị, k6 | 27/28 commit có `Co-Authored-By` | Hỗ trợ viết mã, manifest và script | Phạm Quang Đại, Nguyễn Thị Hồng Hân | Dựng và chạy trên minikube; đo overhead gVisor so với runc (ADR-04); `test-policies.sh`, `test-vault.sh`; quét Trivy; k6 301/301 bài, 0 verdict sai ([load-tests/README.md](load-tests/README.md)) |
| Web và vận hành của Công (09–10/12): giao diện 3D, trang "Lớp của tôi", trang "Vận hành trực tiếp" (SSE), sửa lỗi đăng xuất, kịch bản Playwright quay video và chụp ảnh, báo cáo kiểm thử | 22 commit có `Co-Authored-By` | Viết mã, test, kịch bản kiểm tra và tài liệu | Lưu Lý Công | `npm run check` (Frontend 57/57, Backend 147/147); E2E 6/6 trên cụm; 11 kịch bản giao diện cho 3 vai trò; xoá Pod Worker khi đang chấm để kiểm tra phục hồi; xem lại ảnh chụp bằng mắt ([docs/kiem-thu-2026-12-10.md](docs/kiem-thu-2026-12-10.md)) |
| Chạy lại k6 trên commit cuối và xuất số liệu thô CSV (12/12): `submissions.csv`, `k6-metrics.csv.gz`, `summarize_run.py`, che token trong `summary.json`, dựng lại cụm và chạy browse/submit | `172c92e`, `cc68dfb`, `88c95b6` (tài khoản của Đại, **không có** dòng `Co-Authored-By` dù có dùng Claude Code) | Viết script và test, dựng cụm, chạy k6, soạn ghi chép kết quả | Phạm Quang Đại; Nguyễn Thị Hồng Hân review PR | Unit test `test_summarize_run.py`; bảng kết quả tính từ CSV khớp `db-stats.txt`; quét kết quả không còn JWT/mật khẩu/email ([load-tests/README.md](load-tests/README.md)) |
| Ngoài repo: slide thuyết trình, ảnh chụp giao diện cho báo cáo Word, bản nháp trả lời phiếu tự đánh giá và câu hỏi vấn đáp | không có commit | Soạn nháp, chụp ảnh tự động | Lưu Lý Công | Đối chiếu từng con số với tệp số liệu trong repo |

Số liệu thực nghiệm (ma trận 30 lượt, k6, Vault A/B) đều lấy từ tệp đo thật trong repo và được kiểm tra lại bằng script:
`tools/verify_research_evidence.py` xác nhận 296 checksum khớp; [docs/matrix-30-analysis.md](docs/matrix-30-analysis.md) tính lại cả 18 ô
của bảng kết quả từ `runs.csv` và đều khớp.

## 4. Lịch sử commit đã bị viết lại ngày 10/12/2026

Ngày 10/12/2026, Lưu Lý Công dùng Claude Code viết lại 85 commit trên `main` (từ sau `14c4bd3`) bằng `git filter-branch`:

- đổi tác giả của 28 commit từ "Claude" sang "Kong-coder";
- xoá dòng `Co-Authored-By: Claude` trong các commit;
- dịch tiêu đề commit sang tiếng Việt;

rồi đẩy lên `main` dạng fast-forward (không force push). **Nội dung mã không đổi**: cây tệp của từng commit mới trùng với commit gốc tương ứng.
Việc này trái với yêu cầu giữ nguyên lịch sử và dòng `Co-authored-by`, nên nhóm khai báo ở đây và giữ cả hai bản:

| Tag | Commit | Nội dung |
|---|---|---|
| [`ban-nop-1`](https://github.com/phamquangdai0411/CloudJudge/tree/ban-nop-1) | `f528871` | Lịch sử gốc, có tác giả Claude và dòng `Co-Authored-By`; đây là bản giảng viên đã nhận xét. Cũng là nhánh `cong/complete-cloudjudge`. |
| [`ban-viet-lai`](https://github.com/phamquangdai0411/CloudJudge/tree/ban-viet-lai) | `e612e50` | Bản đã viết lại, là `main` từ ngày 10/12/2026. |

Bảng đối chiếu từng commit gốc với commit trên `main` (kèm tác giả gốc và việc có dòng `Co-Authored-By` hay không):
[docs/lich-su-viet-lai.csv](docs/lich-su-viet-lai.csv).

Từ ngày 12/12/2026 nhóm không viết lại lịch sử nữa và mọi thay đổi vào `main` đi qua pull request có thành viên khác review.
Dòng `Co-Authored-By` do công cụ AI tự thêm thì được giữ nguyên; việc dùng AI cho các commit không có dòng này được khai báo trong tệp này.
