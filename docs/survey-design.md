# Thiết kế khảo sát dùng thử CloudJudge trên lớp

> **Trạng thái: đã có phiếu hỏi sẵn dùng ([`survey/questionnaire-vi.md`](../survey/questionnaire-vi.md)) và công cụ tổng hợp (`tools/analyze_survey.py`, có test bằng dữ liệu tổng hợp). Chưa khảo sát ai, chưa có dữ liệu thật.** Không được điền, ước lượng hay trích số liệu khảo sát
> vào báo cáo cho đến khi có phản hồi thật (CLAUDE.md, quy tắc 4). Người phụ trách thực hiện: Công (theo bảng phân công).

## 1. Mục tiêu và câu hỏi

Đánh giá trải nghiệm của sinh viên và giảng viên khi dùng CloudJudge trong một buổi thực hành thật. Hai câu hỏi:

1. Sinh viên có thấy hệ thống **dễ dùng** và **kết quả chấm dễ hiểu** không?
2. Thời gian chờ kết quả (đặc biệt lúc nhiều người nộp cùng lúc) có làm gián đoạn buổi thực hành không?

Không dùng khảo sát để kết luận về hiệu năng hệ thống; hiệu năng lấy từ số đo máy (`docs/matrix-30-analysis.md`). Khảo sát chỉ ghi nhận cảm nhận.

## 2. Đối tượng và mẫu

- Một hoặc hai lớp thực hành do giảng viên đồng ý; sinh viên tham gia tự nguyện. Mẫu thuận tiện, **không đại diện** cho sinh viên nói chung.
- Cỡ mẫu ghi theo thực tế (số phản hồi / số sinh viên có mặt). Với cỡ mẫu nhỏ chỉ báo cáo số đếm, trung vị, khoảng tứ phân vị và trích ý kiến mở; không kiểm định thống kê.
- Giảng viên (nếu có) trả lời riêng một bảng ngắn ở mục 4.

## 3. Quy trình

1. Trước buổi học: kiểm tra hệ thống (`docs/demo-script.md`, mục chuẩn bị); tạo lớp, thêm sinh viên (hoặc cho sinh viên tự đăng ký), giao 2–3 bài.
2. Trong buổi học: sinh viên làm bài 30–45 phút bằng giao diện CloudJudge. Người quan sát ghi lại **số đo thật** của buổi đó nếu có thể: số bài nộp,
   thời gian chờ từ trang Quản trị → Hệ thống (chờ trung bình/p95 trong 1 giờ), ngày giờ, số Worker. Chỉ ghi những gì đọc được, không bổ sung.
3. Cuối buổi: phát bảng hỏi (mục 4), 5–10 phút, **ẩn danh**.
4. Sau buổi: nhập câu trả lời nguyên văn vào một bảng tính; lưu bản gốc; phân tích theo mục 5.

## 4. Bảng hỏi

Thang Likert 5 mức: 1 = Hoàn toàn không đồng ý … 5 = Hoàn toàn đồng ý.

**A. Mức độ dễ dùng.** Mười câu theo thang System Usability Scale (SUS, Brooke 1996), bản dịch tiếng Việt do nhóm tự dịch, **chưa được kiểm định** về độ tin cậy.
Câu lẻ phát biểu tích cực, câu chẵn phát biểu tiêu cực (đúng cấu trúc của SUS gốc):

1. Tôi nghĩ mình sẽ muốn dùng hệ thống này thường xuyên.
2. Tôi thấy hệ thống phức tạp không cần thiết.
3. Tôi thấy hệ thống dễ sử dụng.
4. Tôi nghĩ mình cần người kỹ thuật hỗ trợ để dùng được hệ thống này.
5. Tôi thấy các chức năng của hệ thống được tích hợp tốt với nhau.
6. Tôi thấy hệ thống có quá nhiều điểm thiếu nhất quán.
7. Tôi nghĩ hầu hết mọi người sẽ học cách dùng hệ thống này rất nhanh.
8. Tôi thấy hệ thống rất rườm rà khi sử dụng.
9. Tôi cảm thấy tự tin khi sử dụng hệ thống.
10. Tôi cần học nhiều thứ trước khi có thể bắt đầu dùng hệ thống này.

**B. Kết quả chấm và thời gian chờ** (Likert 5 mức):

11. Tôi hiểu vì sao bài nộp của mình được chấm đúng hoặc sai.
12. Thông báo lỗi biên dịch giúp tôi sửa được mã.
13. Thời gian chờ kết quả chấm phù hợp với buổi thực hành.
14. Có lúc tôi phải chờ lâu đến mức bị gián đoạn việc làm bài.

**C. Câu hỏi mở** (không bắt buộc): "Điều bạn thích nhất?", "Điều làm bạn khó chịu nhất?", "Bạn muốn thêm chức năng nào?".

**D. Thông tin bối cảnh** (chọn một, không bắt buộc): đã từng dùng hệ thống chấm bài tự động (có / chưa); thiết bị làm bài (máy tính / điện thoại / khác).

Bảng hỏi giảng viên (3 câu Likert + 1 câu mở): quản lý lớp và giao bài dễ thực hiện; thống kê của lớp đủ dùng; trang Quản trị/hàng đợi dễ hiểu; điều cần cải thiện.

## 5. Phân tích

Công cụ: `python tools/analyze_survey.py survey/raw/phan-hoi.csv` (thêm `--lecturer` cho phiếu giảng viên). Cột CSV theo `survey/responses-template.csv`. Công cụ chỉ đếm, tính trung vị và tứ phân vị theo các quy tắc bên dưới; phiếu thiếu câu SUS bị loại và được báo số lượng; giá trị ngoài 1–5 là lỗi, không tự sửa.

- **SUS**: với mỗi người, điểm câu lẻ = (đáp án − 1), điểm câu chẵn = (5 − đáp án), cộng 10 câu rồi nhân 2,5 (0–100). Câu bỏ trống: loại phiếu đó khỏi điểm SUS (ghi số phiếu bị loại).
  Báo cáo n, trung vị, khoảng tứ phân vị, min–max. Không gán nhãn "tốt/xấu" theo ngưỡng của tài liệu khác nếu không nêu rõ nguồn và giới hạn của bản dịch.
- **Câu 11–14**: bảng đếm theo từng mức trả lời, báo cáo trung vị. Không tính trung bình thập phân như thể thang đo là khoảng cách đều.
- **Câu mở**: đọc toàn bộ, nhóm chủ đề thủ công, nêu số phản hồi mỗi nhóm và trích nguyên văn ngắn (không sửa lời).
- **Đối chiếu**: đặt cạnh số đo của chính buổi đó (mục 3, bước 2). Nếu sinh viên than chờ lâu mà số đo chờ p95 thấp (hoặc ngược lại), nêu cả hai, không giải thích nhân quả khi chưa có bằng chứng.

## 6. Đạo đức và dữ liệu cá nhân

- Giảng viên đồng ý trước; nói rõ tham gia tự nguyện và không ảnh hưởng điểm.
- Không thu họ tên, email, mã sinh viên trong bảng hỏi; không liên kết phiếu với tài khoản CloudJudge. Mục D chỉ thu thông tin chung.
- Không đưa bảng hỏi lên dịch vụ trả phí. Nếu dùng công cụ biểu mẫu trực tuyến miễn phí phải được giảng viên chấp thuận, tắt thu email, và xoá dữ liệu gốc theo thỏa thuận; phương án dự phòng là phiếu giấy.
- Dữ liệu gốc không commit vào repo nếu có thể nhận diện được; chỉ commit bảng tổng hợp ẩn danh.

## 7. Giới hạn đã biết

Mẫu thuận tiện, cỡ nhỏ, một thời điểm; hiệu ứng "người mới thấy lạ"; sinh viên biết đây là đồ án nên có thể trả lời dễ dãi; bản dịch SUS chưa kiểm định.
Kết quả chỉ nói về nhóm đã trả lời, không khái quát hóa.
