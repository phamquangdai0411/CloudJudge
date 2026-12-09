-- Refresh token (cookie HttpOnly) có xoay vòng và phát hiện dùng lại.
-- Chỉ lưu băm SHA-256 của token (không lưu token gốc). Mỗi lần đăng nhập mở một "họ" (family_id); xoay vòng giữ
-- nguyên họ, nếu token đã thu hồi bị dùng lại sau thời gian ân hạn thì thu hồi cả họ (nghi bị đánh cắp).
BEGIN;

CREATE TABLE refresh_tokens (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  family_id    uuid        NOT NULL,
  token_hash   text        NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at   timestamptz NOT NULL,
  revoked_at   timestamptz,
  replaced_by  uuid        REFERENCES refresh_tokens (id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX refresh_tokens_user_idx   ON refresh_tokens (user_id);
CREATE INDEX refresh_tokens_family_idx ON refresh_tokens (family_id);
CREATE INDEX refresh_tokens_expiry_idx ON refresh_tokens (expires_at);

COMMIT;
