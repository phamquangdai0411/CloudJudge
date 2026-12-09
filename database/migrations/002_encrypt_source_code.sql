-- Mã hoá mã nguồn bài nộp bằng Vault Transit (ADR: Backend là bên duy nhất mã hoá/giải mã).
--
-- Bản mã của Vault Transit có dạng 'vault:v<N>:<base64>' và dài hơn bản rõ ~1,34 lần (bài 64 KiB -> ~87,4 KB),
-- nên CHECK 64 KiB của 001_init.sql không còn chứa nổi. Không sửa 001: bỏ ràng buộc cũ, thêm ràng buộc mới theo
-- cờ `source_encrypted`:
--   * bản rõ  : tối đa 64 KiB (giữ nguyên ngữ nghĩa cũ);
--   * bản mã  : phải có dạng Transit và tối đa 128 KiB.
-- Dòng cũ (bản rõ) vẫn hợp lệ với cờ mặc định false; không tự động mã hoá lại dữ liệu cũ.
--
-- outbox_events cũng mang mã nguồn trong payload (job gửi Worker) nên có cờ tương ứng: relay giải mã ngay trước khi
-- đẩy vào Redis, còn trong CSDL mã nguồn luôn là bản mã khi bật SOURCE_ENCRYPTION=vault.
BEGIN;

ALTER TABLE submissions DROP CONSTRAINT IF EXISTS submissions_source_code_check;

ALTER TABLE submissions
  ADD COLUMN source_encrypted boolean NOT NULL DEFAULT false;

ALTER TABLE submissions
  ADD CONSTRAINT submissions_source_code_size_check
    CHECK (octet_length(source_code) BETWEEN 1 AND 131072),
  ADD CONSTRAINT submissions_plain_source_size_check
    CHECK (source_encrypted OR octet_length(source_code) <= 65536),
  ADD CONSTRAINT submissions_encrypted_source_format_check
    CHECK (NOT source_encrypted OR source_code ~ '^vault:v[0-9]+:[A-Za-z0-9+/=]+$');

ALTER TABLE outbox_events
  ADD COLUMN source_encrypted boolean NOT NULL DEFAULT false;

COMMIT;
