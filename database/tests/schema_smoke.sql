-- Kiểm thử nhanh lược đồ: chạy trong transaction và ROLLBACK, không để lại dữ liệu.
-- Chạy: psql -v ON_ERROR_STOP=1 -f database/tests/schema_smoke.sql
\set ON_ERROR_STOP 1
BEGIN;

INSERT INTO users (email, password_hash, full_name, role)
VALUES ('lecturer@test.local', 'x', 'GV Kiểm thử', 'lecturer'),
       ('student@test.local',  'x', 'SV Kiểm thử', 'student');

-- citext: email trùng khác hoa thường phải bị từ chối
DO $$ BEGIN
  INSERT INTO users (email, password_hash, full_name) VALUES ('STUDENT@test.local', 'x', 'Dup');
  RAISE EXCEPTION 'FAIL: email trùng (khác hoa thường) không bị chặn';
EXCEPTION WHEN unique_violation THEN RAISE NOTICE 'OK: chặn email trùng không phân biệt hoa thường';
END $$;

INSERT INTO problems (slug, title, statement_md, difficulty, author_id)
SELECT 'schema-test', 'Bài kiểm thử', '# test', 'easy', id FROM users WHERE role = 'lecturer';

-- checker float bắt buộc có float_tolerance
DO $$ BEGIN
  INSERT INTO problems (slug, title, statement_md, difficulty, checker)
  VALUES ('float-x', 'F', '#', 'easy', 'float');
  RAISE EXCEPTION 'FAIL: checker float thiếu tolerance không bị chặn';
EXCEPTION WHEN check_violation THEN RAISE NOTICE 'OK: checker float yêu cầu float_tolerance';
END $$;

INSERT INTO test_cases (problem_id, ord, input, expected_output)
SELECT id, 1, '1 2', '3' FROM problems WHERE slug = 'schema-test';

DO $$ BEGIN
  INSERT INTO test_cases (problem_id, ord, input, expected_output)
  SELECT id, 1, '', '' FROM problems WHERE slug = 'schema-test';
  RAISE EXCEPTION 'FAIL: trùng thứ tự test case không bị chặn';
EXCEPTION WHEN unique_violation THEN RAISE NOTICE 'OK: chặn trùng thứ tự test case';
END $$;

INSERT INTO submissions (user_id, problem_id, problem_version, language, source_code)
SELECT u.id, p.id, p.version, 'python', 'print(3)'
FROM users u, problems p WHERE u.role = 'student' AND p.slug = 'schema-test';

DO $$ BEGIN
  INSERT INTO submissions (user_id, problem_id, problem_version, language, source_code)
  SELECT u.id, p.id, 1, 'python', '' FROM users u, problems p WHERE u.role = 'student' LIMIT 1;
  RAISE EXCEPTION 'FAIL: mã nguồn rỗng không bị chặn';
EXCEPTION WHEN check_violation THEN RAISE NOTICE 'OK: chặn mã nguồn rỗng';
END $$;

INSERT INTO submission_test_results (submission_id, ord, test_case_id, verdict, time_ms, memory_kb)
SELECT s.id, 1, t.id, 'accepted', 5, 1024
FROM submissions s JOIN test_cases t ON t.problem_id = s.problem_id;

-- Không xoá được đề bài đã có bài nộp
DO $$ BEGIN
  DELETE FROM problems WHERE slug = 'schema-test';
  RAISE EXCEPTION 'FAIL: xoá đề bài có bài nộp không bị chặn';
EXCEPTION WHEN foreign_key_violation THEN RAISE NOTICE 'OK: bảo vệ đề bài đã có bài nộp';
END $$;

-- Migration 002: mã hoá mã nguồn (cờ source_encrypted + ràng buộc theo cờ)
DO $$ BEGIN
  INSERT INTO submissions (user_id, problem_id, problem_version, language, source_code, source_encrypted)
  SELECT u.id, p.id, 1, 'python', 'print(1)', true FROM users u, problems p WHERE u.role = 'student' LIMIT 1;
  RAISE EXCEPTION 'FAIL: cờ mã hoá với chuỗi không phải bản mã Transit không bị chặn';
EXCEPTION WHEN check_violation THEN RAISE NOTICE 'OK: cờ mã hoá yêu cầu dạng vault:vN:...';
END $$;

DO $$ BEGIN
  INSERT INTO submissions (user_id, problem_id, problem_version, language, source_code)
  SELECT u.id, p.id, 1, 'python', repeat('a', 65537) FROM users u, problems p WHERE u.role = 'student' LIMIT 1;
  RAISE EXCEPTION 'FAIL: bản rõ > 64 KiB không bị chặn';
EXCEPTION WHEN check_violation THEN RAISE NOTICE 'OK: bản rõ vẫn giới hạn 64 KiB';
END $$;

-- Bản mã của bài 64 KiB (~87,4 KB) phải lưu được
INSERT INTO submissions (user_id, problem_id, problem_version, language, source_code, source_encrypted)
SELECT u.id, p.id, 1, 'python', 'vault:v1:' || repeat('A', 87400), true
FROM users u, problems p WHERE u.role = 'student' AND p.slug = 'schema-test';

-- Trigger updated_at
UPDATE users SET full_name = 'SV Đổi tên' WHERE role = 'student';

-- Truy vấn lịch sử nộp bài phải có thể dùng index (tắt seqscan vì bảng kiểm thử quá nhỏ)
SET LOCAL enable_seqscan = off;
EXPLAIN (COSTS OFF)
SELECT id, status, created_at FROM submissions
WHERE user_id = '00000000-0000-4000-8000-000000000000' ORDER BY created_at DESC LIMIT 20;

SELECT 'Tất cả kiểm thử lược đồ PASS' AS result;
ROLLBACK;
