# Kiểm tra giao diện Web trên trình duyệt (Playwright)

Script điều khiển **Google Chrome thật** qua Playwright, chạy trên **ứng dụng thật** trong lab
(Ingress → frontend nginx → backend → PostgreSQL/Redis → worker gVisor). Không mock phản hồi API.
Một số bước chèn lỗi có chủ đích (trễ 2,5s, chặn kết nối, thay token sai, sửa ID bài nộp) được
ghi rõ trên màn hình và trong `results/*.json`; quyết định chấp nhận/từ chối vẫn do backend thật.

Không nằm trong npm workspaces, không ảnh hưởng `npm run check`.

## Chuẩn bị (một lần)

```powershell
cd qa/ui-review
npm ci                          # playwright 1.65.2, chỉ dùng Chrome đã cài (channel chrome)
npx playwright install ffmpeg   # encoder video của Playwright
cd ../..
```

Mở Ingress của lab trên localhost (không public):

```powershell
$env:KUBECONFIG = "$PWD\audit\kubeconfig-remediation"
kubectl --context cloudjudge-remediation -n ingress-nginx port-forward --address 127.0.0.1 svc/ingress-nginx-controller 18443:443
```

Chứng chỉ lab do `CloudJudge Local CA` cấp. Thay vì bỏ qua mọi lỗi TLS, script chỉ chấp nhận đúng
khóa công khai của chứng chỉ này (`--ignore-certificate-errors-spki-list`). Tính SPKI:

```bash
echo | openssl s_client -connect 127.0.0.1:18443 -servername cloudjudge.local 2>/dev/null \
  | openssl x509 -pubkey -noout | openssl pkey -pubin -outform der \
  | openssl dgst -sha256 -binary | openssl enc -base64
```

Tài khoản test: tạo file JSON **ngoài repo** `{ "a": {"email","password"}, "b": {...} }`, đăng ký qua
`POST /api/v1/auth/register` với email miền `.invalid` và mật khẩu ngẫu nhiên. Tài khoản A cần có
sẵn ≥5 bài nộp cho kịch bản 06 (chạy 03–05 trước là đủ). Mỗi lượt chạy, script tự đăng ký một
tài khoản B mới (mật khẩu chỉ nằm trong bộ nhớ) để có lịch sử rỗng thật; tắt bằng `CJ_FRESH_B=0`.

## Chạy

```bash
export CJ_ACCOUNTS=/đường/dẫn/ngoài/repo/ui-accounts.json
export CJ_SPKI='<giá trị SPKI ở trên>'
export CJ_OUT=artifacts/ui-review            # thư mục kết quả
# export CJ_ONLY=03-submit-python-ac,07-mobile  # chạy một phần
node qa/ui-review/record.mjs
```

Biến khác: `CJ_BASE_URL` (mặc định `https://cloudjudge.local:18443`), `CJ_HOST_MAP`,
`CJ_PACE_MS` (nghỉ giữa bước, 1500), `CJ_TYPE_MS` (trễ mỗi phím, 30), `CJ_HEADED=1` (hiện cửa sổ).

Kết quả: `videos/<id>.webm`, `screenshots/<id>/NN-<bước>.png` (toàn trang, đã ẩn nhãn kịch bản),
`results/<id>.json` (kiểm tra pass/fail, giới hạn đã biết, chuỗi trạng thái, mã HTTP theo path,
console error). Không ghi mật khẩu, token, cookie, header hay body request.

Kiểm tra phiên hết hạn thật (JWT 1h, chờ 61 phút, chỉ chụp ảnh):

```bash
CJ_OUT=artifacts/ui-review/session-expiry node qa/ui-review/expiry-check.mjs
```

Giới hạn tốc độ nộp bài của lab là 10 bài/phút/người dùng; cả bộ kịch bản nộp 7 bài.
Không chạy cùng lúc với benchmark/ma trận đo.
