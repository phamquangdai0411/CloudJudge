# Thiết kế cơ sở dữ liệu

- Hệ quản trị: **PostgreSQL 17** (tương thích ≥ 15).
- Migration: `database/migrations/001_init.sql` (Giai đoạn 2 sẽ đưa vào công cụ migration có bảng theo dõi phiên bản).
- Kiểm thử lược đồ: `database/tests/schema_smoke.sql` (chạy trong transaction rồi `ROLLBACK`).
- Khoá chính dùng `uuid` (`gen_random_uuid()`) để không lộ số lượng bản ghi và dễ sinh ở nhiều dịch vụ.

## 1. Sơ đồ ERD

```mermaid
erDiagram
    users ||--o{ courses : "giảng dạy"
    users ||--o{ course_members : "tham gia"
    courses ||--o{ course_members : "gồm"
    courses ||--o{ course_problems : "giao"
    problems ||--o{ course_problems : "được giao"
    users ||--o{ problems : "tạo"
    problems ||--o{ test_cases : "có"
    users ||--o{ submissions : "nộp"
    problems ||--o{ submissions : "nhận"
    courses |o--o{ submissions : "thuộc lớp"
    submissions ||--o{ submission_test_results : "gồm"
    test_cases |o--o{ submission_test_results : "đối chiếu"

    users {
        uuid id PK
        citext email UK
        text password_hash
        text full_name
        text student_code UK
        user_role role
        boolean is_active
        timestamptz last_login_at
    }
    courses {
        uuid id PK
        text code UK
        text name
        uuid lecturer_id FK
        boolean is_archived
    }
    course_members {
        uuid course_id PK
        uuid user_id PK
        timestamptz joined_at
    }
    course_problems {
        uuid course_id PK
        uuid problem_id PK
        timestamptz opens_at
        timestamptz due_at
    }
    problems {
        uuid id PK
        text slug UK
        text title
        text statement_md
        problem_difficulty difficulty
        text_array tags
        language_array allowed_languages
        int time_limit_ms
        int memory_limit_kb
        int output_limit_kb
        checker_type checker
        float float_tolerance
        int version
        boolean is_published
        uuid author_id FK
    }
    test_cases {
        uuid id PK
        uuid problem_id FK
        int ord
        text input
        text expected_output
        int weight
        boolean is_sample
    }
    submissions {
        uuid id PK
        uuid user_id FK
        uuid problem_id FK
        int problem_version
        uuid course_id FK
        programming_language language
        text source_code
        submission_status status
        numeric score
        int passed_count
        int total_count
        int max_time_ms
        int max_memory_kb
        int attempt
        text worker_id
        timestamptz created_at
        timestamptz finished_at
    }
    submission_test_results {
        uuid submission_id PK
        int ord PK
        uuid test_case_id FK
        test_verdict verdict
        int time_ms
        int memory_kb
        int exit_code
    }
    outbox_events {
        bigint id PK
        uuid aggregate_id
        text event_type
        jsonb payload
        timestamptz published_at
    }
```

## 2. Kiểu liệt kê

| Kiểu | Giá trị |
|---|---|
| `user_role` | `student`, `lecturer`, `admin` |
| `problem_difficulty` | `easy`, `medium`, `hard` |
| `programming_language` | `c`, `cpp`, `python` (mở rộng bằng `ALTER TYPE ... ADD VALUE`) |
| `checker_type` | `exact` (so khớp từng byte), `token` (bỏ qua khoảng trắng thừa), `float` (sai số `float_tolerance`) |
| `submission_status` | `queued`, `running`, `accepted`, `wrong_answer`, `time_limit_exceeded`, `memory_limit_exceeded`, `output_limit_exceeded`, `runtime_error`, `compile_error`, `system_error` |
| `test_verdict` | như trên trừ `queued/running/compile_error/system_error`, thêm `skipped` |

## 3. Quyết định thiết kế quan trọng

| Vấn đề | Quyết định |
|---|---|
| Email trùng khác hoa thường | Kiểu `citext` + `UNIQUE` |
| Đổi test case sau khi đã có bài nộp | `problems.version` tăng khi đổi test/giới hạn; `submissions.problem_version` lưu phiên bản đã chấm → thống kê không bị sai lệch |
| Xoá đề đã có bài nộp | `ON DELETE RESTRICT` — chỉ được ẩn (`is_published = false`) |
| Xoá test case cũ | `submission_test_results.test_case_id ON DELETE SET NULL`, giữ `ord` để lịch sử vẫn hiển thị |
| Kích thước dữ liệu | `CHECK` giới hạn mã nguồn ≤ 64 KiB, mỗi input/output test ≤ 1 MiB (khớp `contracts/grading-job.schema.json`) |
| Tìm kiếm & lọc bài tập | `pg_trgm` GIN trên `title` (ILIKE), GIN trên `tags`, B-tree `(is_published, difficulty, created_at)` |
| Lịch sử nộp bài | B-tree `(user_id, created_at DESC)` — đã kiểm chứng `Index Scan` bằng `EXPLAIN` |
| Giám sát bài đang chờ | Partial index `WHERE status IN ('queued','running')` — nhỏ, nhanh |
| Nhất quán DB ↔ hàng đợi Redis | Bảng `outbox_events` (Transactional Outbox) |

## 4. Truy vấn tham khảo cho các chức năng

```sql
-- Danh sách bài tập, lọc độ khó + tìm kiếm tiêu đề, phân trang keyset
SELECT id, slug, title, difficulty, tags
FROM problems
WHERE is_published AND difficulty = $1 AND title ILIKE '%' || $2 || '%'
ORDER BY created_at DESC, id
LIMIT 20;

-- Tiến độ học tập của lớp: số bài AC mỗi sinh viên trên các bài được giao
SELECT cm.user_id, count(DISTINCT s.problem_id) FILTER (WHERE s.status = 'accepted') AS solved
FROM course_members cm
JOIN course_problems cp ON cp.course_id = cm.course_id
LEFT JOIN submissions s ON s.user_id = cm.user_id AND s.problem_id = cp.problem_id
WHERE cm.course_id = $1
GROUP BY cm.user_id;
```

## 5. Kế hoạch tiếp theo

- GĐ2: bảng `refresh_tokens` (hoặc phiên đăng nhập), công cụ migration có version, seed tài khoản admin từ biến môi trường (không hardcode mật khẩu).
- GĐ5: view/materialized view thống kê điểm theo lớp nếu truy vấn trực tiếp chậm.

## Migration 002 — mã hoá mã nguồn bài nộp

`database/migrations/002_encrypt_source_code.sql` (không sửa `001`):

| Thay đổi | Lý do |
|---|---|
| `submissions.source_encrypted boolean NOT NULL DEFAULT false` | Dòng cũ (bản rõ) vẫn hợp lệ; dòng mới có thể là bản mã Vault Transit |
| Bỏ `submissions_source_code_check` (≤ 64 KiB), thay bằng 3 ràng buộc: tổng ≤ 128 KiB; bản rõ ≤ 64 KiB; bản mã phải khớp `^vault:v<N>:<base64>$` | Bản mã của bài 64 KiB dài ~87,4 KB |
| `outbox_events.source_encrypted boolean NOT NULL DEFAULT false` | Payload outbox là job gửi Worker nên cũng mang mã nguồn; khi bật mã hoá, CSDL chỉ chứa bản mã, relay giải mã ngay trước khi đẩy vào Redis |

Không tự động mã hoá lại dữ liệu cũ. Bật/tắt bằng `SOURCE_ENCRYPTION=vault|off`; chạy `off` khi CSDL còn bản mã thì relay từ chối (không đẩy bản mã cho Worker).
