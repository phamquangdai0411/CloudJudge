# Phiếu khảo sát dùng thử CloudJudge

Phiếu **ẩn danh**, mất 5–10 phút, không ảnh hưởng điểm. Không ghi họ tên, email hay mã sinh viên. Thiết kế và giới hạn: [`docs/survey-design.md`](../docs/survey-design.md).
Bản này để dán vào biểu mẫu hoặc in ra giấy. Biểu mẫu trực tuyến chỉ dùng khi giảng viên đồng ý, phải tắt thu email.

Thang 1–5: **1** Hoàn toàn không đồng ý · **2** Không đồng ý · **3** Trung lập · **4** Đồng ý · **5** Hoàn toàn đồng ý

## A. Mức độ dễ dùng (SUS, bản dịch của nhóm, chưa kiểm định)

| # | Phát biểu | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|---|
| 1 | Tôi nghĩ mình sẽ muốn dùng hệ thống này thường xuyên. | ☐ | ☐ | ☐ | ☐ | ☐ |
| 2 | Tôi thấy hệ thống phức tạp không cần thiết. | ☐ | ☐ | ☐ | ☐ | ☐ |
| 3 | Tôi thấy hệ thống dễ sử dụng. | ☐ | ☐ | ☐ | ☐ | ☐ |
| 4 | Tôi nghĩ mình cần người kỹ thuật hỗ trợ để dùng được hệ thống này. | ☐ | ☐ | ☐ | ☐ | ☐ |
| 5 | Tôi thấy các chức năng của hệ thống được tích hợp tốt với nhau. | ☐ | ☐ | ☐ | ☐ | ☐ |
| 6 | Tôi thấy hệ thống có quá nhiều điểm thiếu nhất quán. | ☐ | ☐ | ☐ | ☐ | ☐ |
| 7 | Tôi nghĩ hầu hết mọi người sẽ học cách dùng hệ thống này rất nhanh. | ☐ | ☐ | ☐ | ☐ | ☐ |
| 8 | Tôi thấy hệ thống rất rườm rà khi sử dụng. | ☐ | ☐ | ☐ | ☐ | ☐ |
| 9 | Tôi cảm thấy tự tin khi sử dụng hệ thống. | ☐ | ☐ | ☐ | ☐ | ☐ |
| 10 | Tôi cần học nhiều thứ trước khi có thể bắt đầu dùng hệ thống này. | ☐ | ☐ | ☐ | ☐ | ☐ |

## B. Kết quả chấm và thời gian chờ

| # | Phát biểu | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|---|
| 11 | Tôi hiểu vì sao bài nộp của mình được chấm đúng hoặc sai. | ☐ | ☐ | ☐ | ☐ | ☐ |
| 12 | Thông báo lỗi biên dịch giúp tôi sửa được mã. | ☐ | ☐ | ☐ | ☐ | ☐ |
| 13 | Thời gian chờ kết quả chấm phù hợp với buổi thực hành. | ☐ | ☐ | ☐ | ☐ | ☐ |
| 14 | Có lúc tôi phải chờ lâu đến mức bị gián đoạn việc làm bài. | ☐ | ☐ | ☐ | ☐ | ☐ |

## C. Câu hỏi mở (không bắt buộc)

- Điều bạn thích nhất:
- Điều làm bạn khó chịu nhất:
- Bạn muốn thêm chức năng nào:

## D. Thông tin chung (không bắt buộc)

- Đã từng dùng hệ thống chấm bài tự động: ☐ Có ☐ Chưa
- Thiết bị làm bài: ☐ Máy tính ☐ Điện thoại ☐ Khác

---

## Phiếu giảng viên (riêng)

| # | Phát biểu | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|---|
| L1 | Quản lý lớp và giao bài dễ thực hiện. | ☐ | ☐ | ☐ | ☐ | ☐ |
| L2 | Thống kê của lớp đủ dùng. | ☐ | ☐ | ☐ | ☐ | ☐ |
| L3 | Trang Quản trị/hàng đợi dễ hiểu. | ☐ | ☐ | ☐ | ☐ | ☐ |

- Điều cần cải thiện:

## Nhập liệu

Mỗi phiếu một dòng trong `responses-template.csv` (đổi tên, lưu ngoài Git hoặc trong `survey/raw/`, thư mục này bị `.gitignore`). Ô bỏ trống để trống, không điền số đoán.
Phân tích: `python tools/analyze_survey.py survey/raw/phan-hoi.csv` (xem `--help`).
