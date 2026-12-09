# Kiểm tra giao diện Web trên trình duyệt — 09/12/2026

Người yêu cầu: Lưu Lý Công. Nhánh `cong/complete-cloudjudge`. Không chạy lại ma trận 30 lượt,
không sửa dữ liệu thực nghiệm đã lưu. Video Playwright chạy trên trình duyệt thật, ứng dụng thật.

## 1. Phiên bản và môi trường

| Mục | Giá trị |
|---|---|
| Commit đo ma trận (không đổi) | `f951ff7` (backend/worker); tài liệu bàn giao `2d3591b` |
| Frontend trước sửa | bundle `index-CY-eGWUi.js`, khớp build tại `2d3591b`; image ID trong Pod `sha256:05a52371…` (giữ tag dự phòng `cloudjudge-frontend:pre-ui-review-2d3591b` trong minikube) |
| Frontend sau sửa | commit `beac6ef`, bundle `index-DS8HpoJc.js`, image ID trong Pod `sha256:33c82328…` |
| Backend, worker, DB, Redis | **Không đổi**: backend image ID `sha256:302df944…` (Pod chạy từ trước đợt này) |
| Lab | cloudjudge-remediation (Windows/Docker/minikube), Ingress `cloudjudge.local` qua `kubectl port-forward` ingress-nginx → `127.0.0.1:18443`; không public |
| TLS | Chứng chỉ do `CloudJudge Local CA` cấp; Chrome chỉ chấp nhận đúng SPKI của chứng chỉ này |
| Trình duyệt | Google Chrome 150.0.7871.101 (bản cài trên máy, chế độ headless mới), Playwright 1.65.2, `recordVideo` |
| Viewport desktop | 1280×800, DPR 1 |
| Mobile emulation | 390×844, DPR 2, `isMobile`, `hasTouch` (giả lập trong Chrome) |
| Tablet emulation | 820×1180, `isMobile`, `hasTouch` (chỉ ảnh chụp) |
| Cấu hình backend liên quan | `JWT_EXPIRES_IN=1h`, `SUBMISSION_RATE_LIMIT_PER_MIN=10`, `ALLOW_REGISTRATION=true` |
| Tài khoản | Tài khoản test đăng ký qua API, email miền `.invalid`, mật khẩu ngẫu nhiên lưu ngoài repo |

**Chưa kiểm tra trên điện thoại thật.** Mọi kết quả "mobile" dưới đây là mobile emulation trong
Chrome desktop. Chưa thử Firefox/Safari.

## 2. Kết quả theo kịch bản (bản sau sửa)

Chi tiết từng check: `artifacts/ui-review/results/<id>.json`. Tổng 123 check đạt, 0 lỗi; 2 giới hạn đã biết.

| Kịch bản | Nội dung đã kiểm | Desktop | Mobile emulation |
|---|---|---|---|
| A. Đăng nhập đúng | Vào danh sách bài, thanh điều hướng hiện, banner lỗi được xoá | Đạt | Đạt |
| A. Sai mật khẩu / email không tồn tại | Thông báo "Email hoặc mật khẩu không đúng", vẫn ở form | Đạt (sau sửa lỗi #1) | — |
| A. Form trống | Ràng buộc `required` của trình duyệt, không gọi API | Đạt | — |
| A. Đăng xuất | Về form đăng nhập, ô mật khẩu trống, người tiếp theo vào danh sách bài | Đạt (sau sửa lỗi #4) | Đạt |
| A. Chưa có phiên | Tải lại trang → phải đăng nhập lại (JWT chỉ trong bộ nhớ); API không token → 401 | Đạt | — |
| A. Phiên không hợp lệ (chèn lỗi) | Thay token bằng chuỗi sai → backend 401 → về đăng nhập + "Phiên đã hết hạn" | Đạt | — |
| A. Phiên hết hạn thật | Xem mục 4 | xem mục 4 | — |
| B. Danh sách từ API | 20 + 11 = 31 bài qua `GET /api/v1/problems`, phân trang, nút "Trang sau" khoá ở trang cuối | Đạt | Đạt |
| B. Chi tiết bài | Tiêu đề, giới hạn 1000 ms · 262144 KiB, đề tiếng Việt, ví dụ vào/ra; tự cuộn tới và focus tiêu đề | Đạt (sau sửa lỗi #2) | Đạt |
| B. Không lộ test ẩn/lời giải | Response chi tiết chỉ có `samples` (1 mẫu), không có input test ẩn; bundle không chứa `qa/reference`, `qa/wrong`, `tests/02.in` | Đạt | — |
| B. Loading | "Đang tải…" khi phản hồi bị trễ 2,5s (chèn lỗi) | Đạt | — |
| B. Lỗi tải | Chặn kết nối (chèn lỗi) → thông báo tiếng Việt, bấm lại thì phục hồi | Đạt (sau sửa lỗi #3) | — |
| B. Danh sách rỗng | Lịch sử của tài khoản mới (rỗng thật) → "Chưa có dữ liệu." | Đạt | — |
| B. Tìm kiếm/lọc | API có `?search=&difficulty=`, **giao diện chưa có** | Chưa có | Chưa có |
| C. Python AC | sample-sum → Đang chờ → Đúng, điểm 100 | Đạt | Đạt |
| C. C AC, C++ AC | gcd → Đúng, 100; `language` c/cpp đúng | Đạt | — |
| C. WA | Python `a - b` → Sai đáp án, điểm 0 | Đạt | — |
| C. CE | C++ lỗi cú pháp chứa `<img onerror>` → Lỗi biên dịch, compiler output hiện dạng văn bản, không tạo thẻ `<img>`, không dialog | Đạt | — |
| C. Khớp API | Điểm, thời gian, bộ nhớ, từng test trên màn hình khớp response `GET /submissions/{id}` cuối | Đạt (7/7 lượt nộp) | Đạt |
| C. Chống gửi trùng | Bấm "Nộp bài" 3 lần liên tiếp → đúng 1 `POST /submissions` | Đạt (7/7) | Đạt |
| C. Dừng polling | 0 request `GET /submissions/{id}` trong 7s sau trạng thái cuối | Đạt (7/7) | Đạt |
| C. Kết quả trong màn hình | Khung kết quả tự cuộn vào vùng nhìn sau khi nộp | Đạt (sau sửa lỗi #2) | Đạt |
| D. Lịch sử và chi tiết | Liệt kê bài nộp của mình, mở chi tiết (tự cuộn tới) | Đạt | Đạt |
| D. Reload | Tải lại → đăng nhập lại → lịch sử vẫn đủ (dữ liệu từ server) | Đạt | — |
| D. Quyền truy cập chéo (UI) | B không thấy bài của A; B sửa request chi tiết sang ID bài của A → backend 404 → "Không tìm thấy dữ liệu hoặc bạn không có quyền truy cập.", không hiện dữ liệu A | Đạt | — |
| D. Không lộ source | Response chi tiết bài nộp (8 lượt) không có `sourceCode`; giao diện không hiển thị lại mã đã nộp. Response danh sách chưa được script kiểm riêng | Đạt | — |
| E. Tràn ngang | `scrollWidth ≤ innerWidth` ở đăng nhập, danh sách, chi tiết, kết quả, lịch sử | Đạt | Đạt (390px); tablet 820px đạt |
| E. Nút quan trọng | Nav "Đăng xuất" trong viewport 390px; nút "Tải lại kết quả" trong bề rộng | Đạt | Đạt |
| E. Bàn phím/focus | Tab tới ô Email, ô nhập có viền focus; tiêu đề đề bài nhận focus khi mở | Đạt | — |
| E. Nhãn form | Email, Mật khẩu, Ngôn ngữ, Mã nguồn đều có `<label>` (script tìm theo nhãn) | Đạt | Đạt |
| E. Console/network | Không có 5xx, không uncaught error; console chỉ có lỗi tải tài nguyên tương ứng 401/404 đã dự kiến và 1 lỗi kết nối do chèn lỗi | Đạt | Đạt |

Thời điểm trạng thái ghi trong `results/*.json` (`transitions[].tMs`) đo từ lúc script bắt đầu quan sát
khung kết quả, sau polling 1s của frontend; **không phải độ trễ chấm** và không dùng làm số liệu hiệu năng.

Ảnh tablet (820×1180): `screenshots/08-tablet-layout/` — đăng nhập, chi tiết đề, lịch sử + kết quả.

## 3. Lỗi phát hiện và đã sửa

Bằng chứng trước sửa: `artifacts/ui-review/before-fix/` (video + JSON, frontend `2d3591b`).
Bản sau sửa: `artifacts/ui-review/videos/`, `results/` (frontend `beac6ef`).

| # | Lỗi | Tái hiện | Mong đợi / Thực tế (trước sửa) | Mức | Sửa |
|---|---|---|---|---|---|
| 1 | Sai mật khẩu báo "phiên hết hạn" | Đăng nhập với mật khẩu sai hoặc email không tồn tại | Mong đợi: báo sai thông tin. Thực tế: "Phiên đã hết hạn. Vui lòng đăng nhập lại." (video `before-fix/videos/01-login-logout.webm`) | Trung bình — gây hiểu nhầm ở bước đầu tiên | 401 của `/auth/login` dùng lý do từ backend ("Email hoặc mật khẩu không đúng", hoặc "Tài khoản không còn hoạt động"); 401 nơi khác vẫn là hết phiên |
| 2 | Nội dung mới mở nằm ngoài màn hình | Bấm một bài trong danh sách 20 bài; nộp bài; mở một mục lịch sử | Mong đợi: thấy đề/kết quả. Thực tế: chi tiết hiện dưới 20 nút, màn hình không đổi (check "brought into view" FAIL trong `before-fix/results/02-problems.json`) | Trung bình — người dùng tưởng bấm không có tác dụng, nặng hơn trên điện thoại | Tự cuộn tới chi tiết/kết quả theo thao tác người dùng (không cuộn khi polling), tôn trọng `prefers-reduced-motion`; tiêu đề đề bài nhận focus |
| 3 | Mất kết nối hiện "Failed to fetch" | Chặn kết nối tới API rồi bấm "Bài tập" | Mong đợi: thông báo tiếng Việt. Thực tế: "Failed to fetch" | Thấp–trung bình | `TypeError` của `fetch` → `JudgeError` "Không thể kết nối tới máy chủ. Vui lòng kiểm tra mạng và thử lại."; abort/timeout giữ xử lý cũ |
| 4 | Đăng xuất giữ tab của người trước | A ở "Lịch sử" → Đăng xuất → B đăng nhập | Mong đợi: B vào danh sách bài. Thực tế: B vào "Bài nộp của tôi" (khung cuối `before-fix/videos/06-history-and-access.webm`) | Thấp | Đăng xuất đặt lại tab "Bài tập", trang 1 |
| 5 | Nhãn tiếng Anh | Danh sách bài, chọn ngôn ngữ, lịch sử | `easy`, `cpp`, `python` trong giao diện tiếng Việt | Thấp | Hiển thị Dễ/Trung bình/Khó và C/C++/Python; giá trị gửi API không đổi |

Kiểm tra đã chạy sau sửa (Node 24.23.0 trong container `node:24-alpine`, khớp `.nvmrc`):
oxlint 0 cảnh báo, `tsc -b` đạt, Vitest **14/14** (9 cũ + 5 mới cho lỗi #1–#5), `vite build` đạt.
Triển khai: build `frontend/Dockerfile`, `minikube image load`, `rollout restart deployment/frontend`;
xác nhận bundle đang phục vụ chứa mã mới; quay lại toàn bộ 7 video + ảnh tablet: 123/123 check đạt.
Chỉ thay frontend (nginx tĩnh); **không** sửa backend/worker, nên dữ liệu ma trận `f951ff7` không bị ảnh hưởng
về mặt mã chấm/hàng đợi. Ma trận vẫn chỉ xác minh phiên bản đã đo, không xác minh bundle frontend mới.

Lỗi trong chính script kiểm tra (không phải lỗi ứng dụng), đã sửa trong script: race khi chuyển trang,
gỡ route trước khi request trễ hoàn tất, B có sẵn bài nộp từ lượt trước (nay mỗi lượt tạo B mới).

## 4. Phiên hết hạn thật

Chạy `qa/ui-review/expiry-check.mjs` (Chrome 150 headless, 1440×900) trên bản `beac6ef`, không sửa token: đăng nhập lúc 23:59:09Z ngày 08/12, để trang yên 61 phút (lab dùng `JWT_EXPIRES_IN=1h`), rồi bấm "Lịch sử" lúc 01:00:10Z ngày 09/12.

| Kiểm tra | Kết quả |
|---|---|
| Server trả 401 cho JWT đã hết hạn (`GET /api/v1/submissions`) | Đạt |
| Giao diện quay về form đăng nhập | Đạt |
| Hiển thị "Phiên đã hết hạn. Vui lòng đăng nhập lại." | Đạt |

Kết quả: `artifacts/ui-review/session-expiry/results/session-expiry.json`. Ảnh lưu local tại `artifacts/ui-review/session-expiry/screenshots/` (không đưa vào Git). Script đã được cập nhật cho giao diện mới (thêm kiểm tra giữ bản nháp khi đăng nhập lại cùng tài khoản). Với giao diện mới, phép đợi 61 phút **chưa** chạy lại; luồng này hiện chỉ được kiểm bằng test tự động (Vitest).

## 5. Phát hiện chưa sửa và giới hạn

- **502 gián đoạn khi đăng nhập (chưa tái hiện được, chưa sửa).** Lượt quay đầu tiên, lần đăng nhập thứ 3
  nhận `502` từ Ingress. Log ingress-nginx: `recv() failed (104: Connection reset by peer) while reading
  response header from upstream … POST /api/v1/auth/login … 502 … upstream time 3.207`; backend không ghi
  nhận request, Pod không restart. Đây là lần 502 duy nhất trong log ingress ~10h. Thử lại 20 POST cách ~5s
  và 40 lần đăng nhập hợp lệ cách 3,5–5,1s: 60/60 không lỗi. Dữ liệu ma trận đã lưu (đọc, không sửa)
  gần như không có request lỗi. Giả thuyết (chưa chứng minh): Node đóng socket keep-alive rảnh sau 5s
  (mặc định) trong khi ingress-nginx giữ kết nối upstream 60s và không retry POST. Hướng xử lý nếu muốn:
  đặt `server.keepAliveTimeout` > timeout keep-alive upstream của ingress (hoặc ngược lại) rồi đo lặp
  dài hạn; đây là thay đổi backend/ingress sau commit đo `f951ff7`, cần kiểm chứng riêng. Giao diện khi gặp
  502 hiển thị "Không thể kết nối dịch vụ." và cho thử lại.
- **Đề hiển thị Markdown thô** (`##`, `` ` ``, bảng `|`): an toàn (văn bản thuần) nhưng khó đọc, rõ nhất
  trên điện thoại (`screenshots/07-mobile/03-chi-tiet-de.png`). Chưa sửa vì cần bộ render Markdown an toàn —
  thuộc đợt chỉnh giao diện.
- **Chưa có ô tìm kiếm/lọc** trên giao diện dù API hỗ trợ.
- **Đăng xuất chỉ cục bộ**: JWT không bị thu hồi phía server (đã biết từ bàn giao).
- **Giao diện mã nguồn** là `<textarea>` (không tô màu, không phím Tab thụt lề); chưa hiển thị lại mã đã nộp.
- **Bố cục**: chi tiết bài nằm dưới danh sách 20 bài (một cột); vùng chạm nav trên điện thoại cao 24px
  (đạt mức tối thiểu WCAG 2.2 AA 24px, thấp hơn khuyến nghị 44px). Độ tương phản: chữ slate-800 trên nền
  trắng/slate-50, nút chính trắng trên slate-900 — đạt theo quan sát; **chưa chạy công cụ đo tương phản/axe**.
- Chưa kiểm tra trình đọc màn hình, Firefox/Safari, điện thoại thật, mạng chậm thực tế (chỉ chèn trễ).
- 429 (giới hạn tốc độ, Retry-After) chỉ có test đơn vị frontend; 413 (mã nguồn quá lớn) chưa kiểm trên giao diện. Không quay video hai trường hợp này.

## 6. Video

Video **chỉ lưu local, chưa upload**, không có trong Git (repo chưa cấu hình Git LFS/nơi lưu artifact).
Đường dẫn trên máy quay: `F:\cloud\CloudJudge\artifacts\ui-review\`. Mọi video đã được ffprobe và giải mã
toàn bộ bằng ffmpeg không lỗi; đã xem khung hình để xác nhận có kết quả cuối.

| Video | Nội dung | Kích thước khung | Thời lượng |
|---|---|---|---|
| `videos/01-login-logout.webm` | Tab bàn phím, form trống, sai mật khẩu, email không tồn tại, đăng nhập, đăng xuất, reload, token không hợp lệ | 1280×800 | 27,2s |
| `videos/02-problems.webm` | Danh sách 2 trang, chi tiết GCD, loading, lỗi kết nối + phục hồi, lịch sử rỗng | 1280×800 | 24,3s |
| `videos/03-submit-python-ac.webm` | Python sample-sum → Đang chờ → Đúng 100 | 1280×800 | 20,4s |
| `videos/04-submit-c-cpp.webm` | C rồi C++ bài GCD → Đúng 100 | 1280×800 | 47,3s |
| `videos/05-wa-and-compile-error.webm` | Python WA → Sai đáp án; C++ CE chứa HTML → Lỗi biên dịch dạng văn bản | 1280×800 | 42,5s |
| `videos/06-history-and-access.webm` | Lịch sử A, chi tiết, reload, B rỗng, B nộp, B thử xem bài của A → 404 | 1280×800 | 36,0s |
| `videos/07-mobile.webm` | Mobile emulation: đăng nhập, danh sách, đề, nộp Python AC, lịch sử, đăng xuất | 390×844 | 26,7s |
| `before-fix/videos/01…07-*.webm` | Cùng kịch bản trên frontend cũ: lỗi #1, #2, #3, #4 (06/07 dừng giữa chừng: lỗi #4 và race của script) | như trên | 17–39s |

Video ngắn hơn 30s ở một số kịch bản vì thao tác tự động và hệ thống chấm nhanh (vài trăm ms–3s);
không cắt hay tăng tốc. Ảnh toàn trang từng bước: `screenshots/<kịch bản>/` (34 ảnh), dùng cho đợt chỉnh giao diện.

## 7. Quay lại

Xem [qa/ui-review/README.md](../qa/ui-review/README.md): port-forward Ingress, tính SPKI, file tài khoản
test ngoài repo, `node qa/ui-review/record.mjs`. Không chạy cùng benchmark.

Lưu ý: `record.mjs` vẫn dùng bộ chọn (selector) của giao diện cũ, chưa cập nhật cho giao diện mới. Ảnh giao diện mới chụp bằng `node qa/ui-review/snap.mjs`.

## 8. Giao diện thiết kế lại (`f46f7cc` và bản vá sau đó)

Ảnh được chụp từ ứng dụng thật trên lab (`https://cloudjudge.local:18443`, Chrome 150 headless, tài khoản test) bằng `qa/ui-review/snap.mjs`, ở 4 kích thước:
- 1440×900 và 768×1024;
- 390×844 và 360×780: đây là mô phỏng di động trong Chrome, **không phải** điện thoại thật.

Không kích thước nào bị tràn ngang. Kết quả Đúng, Sai đáp án và Lỗi biên dịch là bài nộp thật.

Ảnh lưu local tại `artifacts/ui-review/redesign/screenshots/` và không có trong Git (36 ảnh). Các màn hình gồm:
- đăng nhập và sai mật khẩu;
- danh sách bài và tìm kiếm không có kết quả;
- trang làm bài;
- kết quả Đúng / Sai đáp án / Lỗi biên dịch;
- lịch sử và chi tiết bài nộp;
- menu tài khoản.

Ảnh và video của giao diện cũ vẫn giữ nguyên ở `artifacts/ui-review/{screenshots,videos,before-fix}/`.

Giới hạn còn lại:
- Phần "Ví dụ" trong đề trùng với mục "Test mẫu" lấy từ API.
- Lịch sử chỉ tra được tên của 100 bài đầu; bài ngoài phạm vi này hiển thị slug.
- Không xem lại được mã đã nộp, vì API không trả mã nguồn.
- Đăng xuất chỉ xoá phiên trong trình duyệt, không thu hồi JWT.
- Giao diện mới chưa có video, chỉ có ảnh.

## 9. Video tổng thể sau khi gộp `integration/lecturer-admin` và trang "Lớp của tôi"

Quay trên lab thật (`https://cloudjudge.local:18443`, Chrome 150 headless, 1280×800) bằng tài khoản test. Mật khẩu chỉ
nhập vào ô bị che. Video **chỉ lưu local, chưa upload**, không có trong Git.

| Video | Script | Nội dung | Kết quả kiểm tra |
|---|---|---|---|
| `artifacts/ui-review/full-demo/videos/cloudjudge-full-demo.mp4` (3 phút 4 giây) | `qa/ui-review/full-demo.mjs` | Sinh viên: đăng ký, sai mật khẩu, tìm/lọc/phân trang, nộp AC/WA/CE (Python, C++, C), lịch sử, F5 giữ phiên, chặn trang quản trị và bài nộp người khác. Quản trị: hệ thống, hàng đợi, Worker, chấm lại, job lỗi (chỉ xem), đổi vai trò, khoá/mở khoá. Giảng viên: tạo lớp, thêm sinh viên, giao bài có hạn, bài nộp, thống kê, lưu trữ/mở lại | 21/21 đạt (`artifacts/ui-review/full-demo/results/full-demo.json`) |
| `artifacts/ui-review/course-flow/videos/lop-cua-toi.mp4` (54 giây) | `qa/ui-review/course-flow.mjs` | Giảng viên giao thêm bài mở từ ngày mai; sinh viên vào "Lớp của tôi", thấy bài đang mở/chưa mở, làm bài từ lớp (bài nộp kèm `courseId`), điểm cao nhất cập nhật; giảng viên thấy "Bài nộp của lớp (1)" và thống kê 1 đã thử / 1 đã đạt | 9/9 đạt (`artifacts/ui-review/course-flow/results/course-flow.json`) |

Phát hiện khi quay video tổng thể: tab "Bài nộp" và "Thống kê" của giảng viên luôn bằng 0 vì giao diện sinh viên không
gửi `courseId`. Đã sửa bằng API `GET /courses`, `GET /courses/{id}` (docs/api.md mục 6, "Lớp của tôi") và trang
"Lớp của tôi"; video thứ hai là bằng chứng sau khi sửa. Ảnh điện thoại (mô phỏng 390×844 và 360×780, **không phải**
điện thoại thật): `artifacts/ui-review/course-flow/screenshots/`, không tràn ngang.

Thay đổi trên lab để quay: bật lại cụm, sao lưu CSDL trước (`F:\cloud\CloudJudge-backups\`, ngoài repo), triển khai
backend/frontend bản gộp (migration 002, 003 chỉ thêm cột/bảng; dữ liệu cũ giữ nguyên: 964 sinh viên, 13.742 bài
nộp), thêm `ADMIN_EMAIL`/`ADMIN_PASSWORD` vào Secret backend. Worker không đổi; `SOURCE_ENCRYPTION=off` (lab không có
Vault). Không chạy lại ma trận 30 lượt.
