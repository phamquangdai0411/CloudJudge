/**
 * Lọc bí mật khỏi văn bản lấy từ sự kiện Kubernetes, log dịch vụ và thông báo lỗi trước khi đẩy lên trang admin.
 * Danh sách mẫu cố ý rộng tay: thà che nhầm một chuỗi vô hại còn hơn lộ token/mật khẩu.
 */
const HIDDEN = '[đã ẩn]';

const PATTERNS: [RegExp, string][] = [
  // Chuỗi kết nối có mật khẩu: redis://user:pass@host, postgresql://user:pass@host
  [/([a-z][a-z0-9+.-]*:\/\/[^:/\s@]*:)[^@\s]+@/gi, `$1${HIDDEN}@`],
  // Header xác thực
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, `$1 ${HIDDEN}`],
  // JWT (ServiceAccount, access token)
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}/g, HIDDEN],
  // Token Vault (hvs./hvb./hvr. và dạng cũ s.<24+ ký tự>)
  [/\b(?:hv[sbr]|s)\.[A-Za-z0-9_-]{20,}/g, HIDDEN],
  // Giá trị đã HMAC trong audit log Vault: không có ích cho người đọc
  [/hmac-sha256:[A-Fa-f0-9]{16,}/g, 'hmac-sha256:…'],
  // khoá=giá trị / "khoá": "giá trị" với tên nhạy cảm
  [
    /\b(password|passwd|pwd|secret|token|client_token|accessor|api[_-]?key|private[_-]?key|unseal[_-]?key|jwt)(["']?\s*[:=]\s*["']?)[^\s"',;}]+/gi,
    `$1$2${HIDDEN}`,
  ],
  // Khối PEM
  [/-----BEGIN [A-Z ]+-----[\s\S]*?-----END [A-Z ]+-----/g, HIDDEN],
];

export function redact(text: string, max = 500): string {
  let out = text;
  for (const [pattern, replacement] of PATTERNS) out = out.replace(pattern, replacement);
  // Bỏ ký tự điều khiển (mã màu ANSI, NUL...) — giữ \t và \n
  out = Array.from(out, (ch) => {
    const code = ch.charCodeAt(0);
    return (code < 32 && code !== 9 && code !== 10) || code === 127 ? ' ' : ch;
  })
    .join('')
    .trim();
  return out.length > max ? `${out.slice(0, max - 1)}…` : out;
}
