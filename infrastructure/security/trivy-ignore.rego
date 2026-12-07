# Lỗ hổng được chấp nhận có lý do (tiêu chí 7.4) — lý do chi tiết: infrastructure/security/README.md.
# Chỉ bỏ qua theo GÓI, không theo CVE: lỗ hổng mới của gói khác vẫn làm scan-images.sh thất bại.
package trivy

import rego.v1

default ignore := false

# linux-libc-dev = header UAPI của kernel (/usr/include/linux, asm) để gcc biên dịch bài C/C++. Gói không chứa
# mã kernel nào chạy được; CVE của gói là CVE của kernel Linux. Pod Worker chạy trên kernel của gVisor (Sentry),
# kernel thật là kernel của node — vá bằng cách cập nhật node, không phải image.
ignore if input.PkgName == "linux-libc-dev"
