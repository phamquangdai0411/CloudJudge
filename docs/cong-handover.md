# Bàn giao Web/API, bộ đề và QA — đợt triển khai tiếp theo

Nhánh cong/complete-cloudjudge, điểm xuất phát0861145. Báo cáo này theo dõi bằng chứng từng mốc;
không coi danh sách tính năng hay dữ liệu mẫu là kết quả nghiệm thu.

## Web/API

Frontend đang triển khai trên API Node hiện có: đăng nhập, logout cục bộ (JWT hiện chưa có revoke server),
phiên chỉ trong bộ nhớ; danh sách/chi tiết đề, ví dụ công khai; submit C/C++/Python theo allowedLanguages;
poll bounded/backoff và lịch sử/chi tiết kết quả. Statement hiển thị text an toàn, không chèn HTML.
Có lỗi/loading/empty, Retry-After, chống double submit; chưa nghiệm thu trình duyệt/two-account UI.
Backend quyền sở hữu vẫn là nguồn kiểm soát, không thay bằng ẩn nút. Rust không mở rộng.

## Bộ đề

Chưa triển khai đủ30bài trong đợt này; hiện có sample-sum. Không ghi placeholder thành bài đã hoàn thiện.
Cần mỗi bài statement/tests, oracle độc lập, lời giải chuẩn và sai, kiểm qua worker gVisor thật,
seed test idempotent và kiểm tra không lọt hidden tests/reference vào API/frontend.

## QA và thử nghiệm

37skip ở runtime smoke trước:17sandbox integration +20security cases; trong20security đã chạy riêng14ca hữu hạn,
6ca còn lại gồm fork bomb, hai loop/sleep, huge-file, memory bomb, kill-all. Không tự bỏ skip/assertion.
Lần gVisor cũ17+14đạt không thay nghiệm thu corpus30bài mới hoặc baseline tuần tự/đồng thời.
Research schedules/3mode có ở load-tests/RESEARCH_VI.md và docs/scaling-modes.md; chưa chạy nghiên cứu mới.
Chỉ chạy pilot/ma trận sau corpus/mismatch và phép đo đạt. Không gọi pilot là NCKH chính thức.

## Trạng thái Git và bằng chứng

Nhóm nối Web với API đã qua npm run check trong Node24 với PostgreSQL17/Redis8 test riêng:
lint/typecheck/test/build đạt. Commit nhóm này ghi trong git log; browser/two-account UI chưa nghiệm thu.
Log local audit/logs/cong-web-build.log và cong-web-check.log, không commit log.
Lab cloudjudge-remediation vẫn Ready lúc bắt đầu; cần load image frontend mới trước browser E2E.
Vault/OPA/mã hóa/khảo sát/bài báo chưa được coi là hoàn thành trong đợt này.
