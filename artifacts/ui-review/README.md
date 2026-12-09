# Video và ảnh kiểm tra giao diện CloudJudge

Báo cáo đầy đủ: [docs/ui-review.md](../../docs/ui-review.md). Cách quay lại: [qa/ui-review/README.md](../../qa/ui-review/README.md).

**Video không nằm trong Git** (repo chưa có Git LFS hay nơi lưu artifact được cấu hình). Chúng chỉ có
trên máy đã quay, trong các thư mục dưới đây; chưa được upload hay chia sẻ ở đâu. Git chỉ giữ
`results/*.json` và README này.

## Xem video

File `.webm` (VP8) mở được bằng Chrome/Edge/Firefox (kéo thả vào trình duyệt), VLC hoặc
VS Code. Không có âm thanh. Video là bản ghi gốc của Playwright, không cắt ghép, không tăng tốc.

Nhãn tối màu ở góc dưới trái (`Kịch bản: ...`) do script chèn để mô tả **thao tác** đang làm,
không phải giao diện CloudJudge và không khẳng định kết quả. Kết quả được kiểm bằng các check
trong `results/<id>.json`. Ảnh chụp đã ẩn nhãn này.

| Thư mục | Nội dung |
|---|---|
| `videos/` | Bộ cuối, quay trên frontend đã sửa (commit `beac6ef`) |
| `screenshots/<kịch bản>/` | Ảnh toàn trang từng bước chính (desktop, mobile emulation, tablet emulation) |
| `results/` | Kết quả máy đọc của bộ cuối |
| `before-fix/videos/`, `before-fix/results/` | Bằng chứng lỗi, quay trên frontend cũ (`2d3591b`) trước khi sửa |
| `session-expiry/` | Kiểm tra phiên hết hạn thật (ảnh + JSON, không video) |
| `redesign-3d/` | Giao diện 3D "bầu trời mây" (2026-12-10): 72 ảnh có chú thích, video 68 giây, `results/*.json`. Xem [docs/ui-redesign-3d.md](../../docs/ui-redesign-3d.md) |

Video bộ cuối: `01-login-logout`, `02-problems`, `03-submit-python-ac`, `04-submit-c-cpp`,
`05-wa-and-compile-error`, `06-history-and-access` (1280×800), `07-mobile` (390×844, mobile emulation).
`08-tablet-layout` chỉ có ảnh.

Ảnh/video chứa email tài khoản test (miền `.invalid`), không chứa mật khẩu (ô mật khẩu luôn bị che),
token hay cookie. Nếu chia sẻ, chỉ chia sẻ trong nhóm; không đăng công khai.
