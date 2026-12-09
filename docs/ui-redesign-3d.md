# Giao diện 3D "bầu trời mây" — thiết kế lại frontend theo 20 mẫu

Cập nhật: 2026-12-10 · Nhánh `cong/complete-cloudjudge` · Commit giao diện: `d9c77b0`, `b53bcc5`, `d3fd884`.

Frontend được viết lại theo bộ 20 ảnh mẫu tĩnh: bầu trời nhiều lớp mây, đám mây và khối code 3D, tia sét vàng,
thanh điều hướng kính mờ, thẻ trắng/kính, nút xanh coban, chữ xanh navy. Mọi trang và trạng thái đều theo cùng
phong cách, kể cả các màn hình không có mẫu. Backend, phiên đăng nhập và quyền sở hữu dữ liệu **không thay đổi**.

## 1. Cách dựng

- **Không dùng ảnh nền toàn màn hình kèm vùng bấm giả.** Bầu trời là gradient CSS cùng 3 lớp mây SVG
  (`components/scene/Sky.tsx`, `Cloud3D.tsx`). Mọi chữ, form, bảng, nút đều là HTML thật, đọc được bằng trình đọc màn hình.
- **Số liệu lấy từ API thật**, không gõ cứng cho giống mẫu; giá trị thiếu hiện "—". Ví dụ mẫu ghi "Thầy Nguyễn Văn Minh",
  "32 sinh viên" thì giao diện hiện đúng tên và số lượng mà API trả về.
- **Design token** trong `frontend/src/index.css` (`@theme` của Tailwind v4): màu chính `#2563EB`, hover `#1D4ED8`,
  chữ `#102A43`, nền `#F0F7FF`, tia sét `#FACC15`; bán kính, đổ bóng (soft/lifted/glass/button), easing, z-index, thời lượng chuyển động.
- **Component dùng chung** (không thêm thư viện mới): `.glass`, `.card`, `.btn-*`, `.pill`, `.chip`, `.verdict-panel`,
  `.data-table`; `PageHero`, `Breadcrumb`, `EmptyState`, `ConfirmDialog`, `ConfirmButton`, `LanguageBadge`, `Tabs`
  (`components/ui.tsx`, `components/PageHero.tsx`, `components/Tabs.tsx`); tranh minh hoạ ghép sẵn trong
  `components/scene/illustrations.tsx`.
- Bảo mật giữ nguyên: Markdown đề bài và output trình biên dịch vẫn render dạng văn bản đã escape; bảng kết quả từng test
  không có input/output của test ẩn (API không trả về); menu theo vai trò; bản nháp giữ khi đổi tab; polling, backoff,
  `Retry-After` và chống nộp trùng không đổi.

## 2. Đối chiếu 20 mẫu

Số ảnh là số trong `artifacts/ui-review/redesign-3d/screenshots/` (bản 1440×900).

| Mẫu | Nội dung mẫu | Ảnh thật | Khác biệt so với mẫu |
|---|---|---|---|
| 01 | Đăng nhập | 01 | — |
| 02 | Đăng nhập sai | 02 | — |
| 03 | Đăng ký sinh viên | 03, 04 | Thêm ảnh lỗi "email đã được sử dụng" (409 thật) |
| 04 | Danh sách bài tập | 05, 06 | Bảng có cột #, chip ngôn ngữ theo `allowedLanguages` của API |
| 05 | Tìm không có kết quả | 07 | — |
| 06 | Trang làm bài | 11 | Không có nút "Chạy" (hệ thống chưa có API chạy thử) |
| 07 | Kết quả Đúng | 13, 14 | Không có nút "Chạy" |
| 08 | Sai đáp án | 15 | Không hiện input/output từng test (test ẩn) |
| 09 | Lỗi biên dịch | 16 | Không có bảng input/output test; output trình biên dịch giữ dạng văn bản thuần |
| 10 | Lịch sử bài nộp | 22 | — |
| 11 | Chi tiết bài nộp | 23 | Không hiện mã nguồn đã nộp: API chi tiết bài nộp không trả `sourceCode` |
| 12 | Lịch sử + menu tài khoản | 24 | — |
| 13 | Lớp của tôi | 25 | — |
| 14 | Chi tiết lớp (sinh viên) | 26 | — |
| 15 | Làm bài trong lớp | 27 | — |
| 16 | Không có quyền truy cập | 28, 37 | — |
| 17 | Không tìm thấy bài nộp | 29 | — |
| 18 | Lớp học (giảng viên) | 31 | — |
| 19 | Lớp – Sinh viên | 32 | — |
| 20 | Lớp – Bài được giao | 34 | — |

## 3. Màn hình và trạng thái không có mẫu (thiết kế cùng phong cách)

Đang tải (skeleton, ảnh 08) · lỗi kết nối + "Thử lại" (09) · bài tập không tồn tại (10) · đang chấm (12) ·
Quá thời gian, Quá bộ nhớ, Lỗi chạy, Quá đầu ra, Lỗi hệ thống (17–21) · phiên hết hạn (30) · hộp thoại xác nhận lưu trữ lớp (33) ·
Lớp – Bài nộp (35) · Lớp – Thống kê (36) · giảng viên vào trang Quản trị (37) · Quản trị: Hệ thống, Hàng đợi, Worker,
Chấm lại & job lỗi, Người dùng (38–42) · thanh điều hướng dưới đáy trên điện thoại, menu chỉ còn biểu tượng 640–1023px (43–72).

TLE, MLE, RE, OLE đều là **bài nộp thật**, kết quả do Worker trả về. Riêng Lỗi hệ thống không tạo được nếu không làm hỏng
Worker, nên ảnh 21 dùng phản hồi thật nhưng Playwright đổi trường `status` thành `system_error` (ảnh có nhãn "Giả lập").

## 4. Tranh minh hoạ (asset)

- 17 ảnh WebP trong `frontend/src/assets/3d/` (~330 KB), **cắt từ chính 20 ảnh mẫu** bằng `frontend/scripts/extract_3d_assets.py`
  (tách nền trời bằng k-means trong không gian CIELAB, GrabCut, làm mịn mép, WebP q86). Chỉ lấy vật thể minh hoạ, không lấy
  chữ, form hay bảng. Ảnh mẫu gốc nằm ở `artifacts/ui-review/3d-reference/` (bỏ qua trong Git).
- Đám mây trắng **vẽ lại bằng SVG** (`Cloud3D.tsx`): mây trắng trên trời trắng xanh không tách được sạch bằng GrabCut.
- Hạn chế: asset có độ phân giải 1x của ảnh mẫu, nên trên màn hình mật độ cao trông hơi mềm. Cửa sổ code trắng và tranh
  "kính lúp + thư mục" (mẫu 05) không cắt được; thay bằng hình SVG đám mây buồn và cửa sổ code tự vẽ.

## 5. Chuyển động

Chỉ dùng `transform` và `opacity`, không nhấp nháy:

- mây trôi theo 3 lớp ở 3 tốc độ; khối code và tia sét lơ lửng
- thị sai theo chuột: chỉ với chuột thật, từ 1024px, gộp theo `requestAnimationFrame`
- thẻ hiện dần lần lượt; nhấc nhẹ khi hover; nút lún khi bấm
- skeleton lấp lánh khi tải; ba chấm khi đang chấm
- khi Đúng: huy chương bật lên kèm 4 tia lấp lánh ngắn, chạy một lần

Giảm hoặc tắt chuyển động:

| Điều kiện | Cách xử lý |
|---|---|
| Tab bị ẩn | `<html data-paused>`, mọi animation dừng |
| Điện thoại / màn hình ≤767px / con trỏ cảm ứng | Tắt animation trang trí, ẩn lớp mây xa |
| Máy yếu (≤4 nhân CPU, ≤4 GB RAM hoặc bật tiết kiệm dữ liệu) | `<html data-lite>`: bỏ animation và blur |
| `prefers-reduced-motion: reduce` | Dừng mọi animation, kể cả thị sai |

Video minh hoạ chuyển động: mục 7.

## 6. Kết quả kiểm tra

| Kiểm tra | Kết quả |
|---|---|
| TypeScript `tsc -b` | Không lỗi |
| oxlint | 0 lỗi, 1 cảnh báo có từ trước (`App.tsx`, quy tắc refs) |
| Vitest | 51/51 (thêm test mở trang mới thì cuộn lên đầu, test hộp thoại lưu trữ: Esc không gửi PATCH) |
| `vite build` | JS 359 KB (gzip 108 KB), CSS 64 KB (gzip 13,5 KB), 16 WebP (~328 KB) + 1 ảnh nhỏ nhúng thẳng |
| E2E `e2e/` (Chrome, Worker thật) | 6/6: đăng ký → nộp → tải lại vẫn đăng nhập → lịch sử → đăng xuất; Đang chờ → Đang chấm → Đúng; phân trang 21 bài; giảng viên tạo lớp, thêm SV, giao bài; sinh viên không vào được khu giảng viên. `artifacts/ui-review/redesign-3d/results/e2e.json` |
| Ảnh từng màn hình (`qa/ui-review/redesign-3d-shots.mjs`) | 72 ảnh: 42 ở 1440, 7 ở 1280, 7 ở 768, 8 ở 390, 8 ở 360; **không trang nào tràn ngang**. Nộp thật AC (Python và C), WA, CE (C++), TLE, MLE, RE, OLE; truy cập chéo vai trò; bài nộp của người khác trả 404; phiên hết hạn rút gọn giữ được bản nháp. `results/screenshots.json` |
| Bàn phím & chuyển động (`qa/ui-review/redesign-3d-a11y.mjs`) | 13/13: menu tài khoản mở bằng Enter, Esc đóng và trả focus; hộp thoại có `aria-modal`, giữ focus khi Tab/Shift+Tab, Esc huỷ không gửi yêu cầu, trả focus; tab ẩn thì dừng animation; reduced-motion thì không còn animation nào chạy; mô phỏng điện thoại thì ẩn lớp mây xa. `results/a11y-motion.json` |

Môi trường đo: Google Chrome headless qua Playwright trên Windows 11. Frontend là **bản build production** phục vụ bằng
`vite preview`, `/api` chuyển tới Ingress của cụm lab (Backend, PostgreSQL, Redis, Worker gVisor thật). Cụm lab vẫn chạy
image frontend cũ: giao diện mới chưa được deploy vào cụm. Không chạy lại ma trận 30 lượt và không sửa dữ liệu thực nghiệm.

**Phiên hết hạn (bản rút gọn):** không đổi TTL thật (`JWT_EXPIRES_IN`). Playwright cho mọi API, kể cả làm mới phiên, trả
401 giống như khi token và cookie refresh đã hết hạn. Giao diện quay về form đăng nhập với thông báo "Phiên đã hết hạn…";
đăng nhập lại cùng tài khoản thì bản nháp chưa nộp vẫn còn. Bản đo thật (chờ hết 1 giờ) là `qa/ui-review/expiry-check.mjs`.

**Responsive:**

| Chiều rộng | Điều hướng | Danh sách bài tập, lịch sử |
|---|---|---|
| ≥1024px | Menu đầu trang đủ chữ | Dạng bảng |
| 640–1023px | Menu đầu trang chỉ còn biểu tượng (tên vẫn có cho trình đọc màn hình, có tooltip) | Dạng thẻ |
| <640px | Thanh điều hướng dưới đáy màn hình | Dạng thẻ |

Bảng rộng của giảng viên và quản trị cuộn ngang bên trong thẻ, trang không bị tràn. 768, 390 và 360px là
**mô phỏng thiết bị của Chrome**, không phải kiểm thử trên điện thoại hay máy tính bảng thật.

Lỗi giao diện tìm được khi chụp ảnh và đã sửa (`d3fd884`):
- ở 768px menu 4 mục của quản trị đẩy nút tài khoản ra ngoài màn hình;
- bảng người dùng bị ép cột;
- tên bài xuống 3 dòng trong bảng lịch sử;
- chuyển trang giữ nguyên vị trí cuộn của trang trước;
- tranh kết quả chấm đè lên hàng số liệu.

## 7. Đường dẫn

| Nội dung | Đường dẫn |
|---|---|
| Ảnh từng màn hình (không nằm trong Git) | `artifacts/ui-review/redesign-3d/screenshots/NN-ten-man-hinh-<rộng>.png` |
| Kết quả máy đọc | `artifacts/ui-review/redesign-3d/results/{screenshots,a11y-motion,e2e}.json` |
| Video (không nằm trong Git) | `artifacts/ui-review/redesign-3d/videos/redesign-3d-2026-12-10.webm` (68 giây, 1280×800, ~17 MB) |
| Video từng chức năng (không nằm trong Git) | `artifacts/ui-review/redesign-3d/videos/features/01…11-*.webm` (11 video, 25–146 giây, tổng ~139 MB) |
| Script chụp ảnh / kiểm bàn phím / quay video | `qa/ui-review/redesign-3d-shots.mjs`, `redesign-3d-a11y.mjs`, `redesign-3d-video.mjs`, `redesign-3d-features.mjs` |
| Ảnh và video giao diện cũ (giữ làm bằng chứng) | `artifacts/ui-review/{annotated,redesign,videos,…}` — không bị ghi đè |

Nội dung video, theo thứ tự:
1. bầu trời trôi và thị sai theo chuột ở trang đăng nhập;
2. đăng nhập; hover các thẻ bài tập; lọc độ khó và tìm kiếm;
3. nộp Python đúng: đám mây chờ chấm, rồi huy chương "Đúng đáp án";
4. nộp C++ lỗi biên dịch;
5. lịch sử; lớp của tôi, chi tiết lớp, làm bài trong lớp;
6. đăng xuất.

Video từng chức năng (`redesign-3d-features.mjs`, 1280×800, mỗi video mở đầu bằng thẻ tiêu đề và có chú thích từng bước):

| # | Chức năng | Thời lượng |
|---|---|---|
| 01 | Đăng nhập, đăng nhập sai, hiện/ẩn mật khẩu, đăng xuất | 31 giây |
| 02 | Đăng ký sinh viên (tài khoản thật `@example.invalid`), đăng ký trùng email (409) | 35 giây |
| 03 | Danh sách bài tập: hover, lọc độ khó, phân trang, tìm kiếm, trạng thái rỗng | 37 giây |
| 04 | Trang làm bài, nút Chép test mẫu, nộp Python / C / C++ đúng | 98 giây |
| 05 | Kết quả chấm thật: WA, CE, TLE, MLE, RE, OLE | 146 giây |
| 06 | Lịch sử, chi tiết, phân trang, "Mở lại bài tập" | 36 giây |
| 07 | Lớp của tôi, chi tiết lớp, làm bài trong lớp, điểm cập nhật | 68 giây |
| 08 | Giảng viên: tạo lớp, thêm sinh viên, giao bài + hạn nộp, gỡ (huỷ), bài nộp, thống kê, lưu trữ có xác nhận, mở lại | 62 giây |
| 09 | Quản trị: hệ thống, hàng đợi, Worker, chấm lại, người dùng (đổi vai trò, khoá/mở khoá tài khoản test) | 47 giây |
| 10 | Phân quyền: sinh viên vào #/admin, #/teach, bài nộp người khác (404); giảng viên vào #/admin | 32 giây |
| 11 | Phiên hết hạn (**giả lập** 401, ghi rõ trên video), bản nháp còn sau khi đăng nhập lại | 25 giây |

Mỗi lần chạy tạo 1 tài khoản sinh viên test `video-<thời điểm>@example.invalid` và 1 lớp `DEMO-<thời điểm>`; video 08–09 chỉ
sửa tài khoản và lớp này (lớp được lưu trữ rồi mở lại, tài khoản đổi vai trò rồi đổi lại, khoá rồi mở khoá).

Ảnh và video có email tài khoản test, không có mật khẩu (ô mật khẩu luôn bị che), token hay cookie. Chưa được chia sẻ ở đâu.

Chạy lại (cần Ingress lab mở ở 127.0.0.1:18443 và `vite preview` có proxy `/api`; xem `qa/ui-review/README.md`):

```bash
cd qa/ui-review
CJ_ACCOUNTS=<file tài khoản test ngoài repo> CJ_COURSE_CODE=<mã lớp> node redesign-3d-shots.mjs
CJ_ACCOUNTS=... CJ_COURSE_CODE=... node redesign-3d-a11y.mjs
CJ_ACCOUNTS=... CJ_COURSE_CODE=... node redesign-3d-video.mjs
cd ../../e2e && E2E_BASE_URL=http://localhost:5173 E2E_CHANNEL=chrome E2E_WITH_WORKER=1 \
  E2E_ADMIN_EMAIL=... E2E_ADMIN_PASSWORD=... npx playwright test
```

## 8. Hạn chế và việc còn lại

1. **Đăng xuất rồi tải lại trang ngay có thể vẫn còn đăng nhập** (lỗi có từ `f7dac94`, không do giao diện mới). `logout()`
   gửi `POST /auth/logout` ở chế độ nền, không chờ. Nếu trang tải lại trước khi yêu cầu xong, cookie refresh vẫn hợp lệ và
   phiên được khôi phục. E2E gặp 1 lần trong 4 lần chạy. Đề xuất: chờ yêu cầu thu hồi (có giới hạn thời gian) trước khi về
   form đăng nhập. Chưa sửa vì yêu cầu lần này không đổi logic phiên.
2. Các nút "Chạy" trong mẫu 06–09 và phần mã nguồn đã nộp trong mẫu 11 chưa có vì không có API tương ứng.
3. Ở 360–390px, thanh tab của trang lớp (giảng viên) cuộn ngang nên tab đầu bị che một phần khi tab cuối đang chọn.
   Vẫn dùng được, nhưng chưa đẹp bằng mẫu.
4. Asset cắt từ ảnh mẫu là 1x (xem mục 4). Chưa thử trên điện thoại thật, Safari và Firefox; chỉ đo bằng Chrome.
5. Giao diện mới chưa build thành image và deploy vào cụm lab.
