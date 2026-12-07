# database/ — Lược đồ PostgreSQL

| Thư mục | Nội dung |
|---|---|
| `migrations/` | Migration SQL đánh số tăng dần (`001_init.sql`). Không sửa file đã áp dụng — thêm file mới. |
| `tests/` | `schema_smoke.sql`: kiểm thử ràng buộc, chạy trong transaction rồi `ROLLBACK`. |
| `seeds/` | (GĐ2) Dữ liệu khởi tạo — tài khoản admin lấy mật khẩu từ biến môi trường. |

## Áp dụng với hạ tầng dev

```bash
npm run infra:up
docker exec cloudjudge-dev-postgres-1 sh -c \
  'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -f /cloudjudge/database/migrations/001_init.sql'
docker exec cloudjudge-dev-postgres-1 sh -c \
  'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f /cloudjudge/database/tests/schema_smoke.sql'
```

(Thư mục `database/` được mount read-only vào container tại `/cloudjudge/database`.)

Thiết kế chi tiết: [`docs/database.md`](../docs/database.md).
