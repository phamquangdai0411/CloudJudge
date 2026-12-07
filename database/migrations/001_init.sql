-- =====================================================================
-- CloudJudge — Migration 001: lược đồ khởi tạo
-- PostgreSQL >= 15. Xem thiết kế chi tiết tại docs/database.md
-- =====================================================================
BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_trgm;   -- tìm kiếm tiêu đề bài tập (ILIKE nhanh)
CREATE EXTENSION IF NOT EXISTS citext;    -- email không phân biệt hoa thường

-- ---------------------------------------------------------------------
-- Kiểu liệt kê
-- ---------------------------------------------------------------------
CREATE TYPE user_role            AS ENUM ('student', 'lecturer', 'admin');
CREATE TYPE problem_difficulty   AS ENUM ('easy', 'medium', 'hard');
CREATE TYPE programming_language AS ENUM ('c', 'cpp', 'python');
CREATE TYPE checker_type         AS ENUM ('exact', 'token', 'float');
CREATE TYPE submission_status    AS ENUM (
  'queued', 'running',
  'accepted', 'wrong_answer', 'time_limit_exceeded', 'memory_limit_exceeded',
  'output_limit_exceeded', 'runtime_error', 'compile_error', 'system_error'
);
CREATE TYPE test_verdict AS ENUM (
  'accepted', 'wrong_answer', 'time_limit_exceeded', 'memory_limit_exceeded',
  'output_limit_exceeded', 'runtime_error', 'skipped'
);

-- Tự cập nhật cột updated_at
CREATE FUNCTION set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------
-- Người dùng
-- ---------------------------------------------------------------------
CREATE TABLE users (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  email          citext      NOT NULL UNIQUE CHECK (length(email) <= 254),
  password_hash  text        NOT NULL,                       -- argon2id / bcrypt, không lưu mật khẩu gốc
  full_name      text        NOT NULL CHECK (length(full_name) BETWEEN 1 AND 120),
  student_code   text        UNIQUE CHECK (student_code ~ '^[A-Za-z0-9]{3,20}$'),
  role           user_role   NOT NULL DEFAULT 'student',
  is_active      boolean     NOT NULL DEFAULT true,
  last_login_at  timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX users_role_idx ON users (role);
CREATE TRIGGER users_updated_at BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------------
-- Lớp học (giảng viên quản lý sinh viên theo lớp)
-- ---------------------------------------------------------------------
CREATE TABLE courses (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  code         text        NOT NULL UNIQUE CHECK (code ~ '^[A-Za-z0-9._-]{2,32}$'),
  name         text        NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  description  text,
  lecturer_id  uuid        NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  is_archived  boolean     NOT NULL DEFAULT false,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX courses_lecturer_idx ON courses (lecturer_id);
CREATE TRIGGER courses_updated_at BEFORE UPDATE ON courses
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE course_members (
  course_id  uuid        NOT NULL REFERENCES courses (id) ON DELETE CASCADE,
  user_id    uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  joined_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (course_id, user_id)
);
CREATE INDEX course_members_user_idx ON course_members (user_id);

-- ---------------------------------------------------------------------
-- Đề bài & test case
-- ---------------------------------------------------------------------
CREATE TABLE problems (
  id                 uuid                   PRIMARY KEY DEFAULT gen_random_uuid(),
  slug               text                   NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(slug) <= 100),
  title              text                   NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  statement_md       text                   NOT NULL,
  difficulty         problem_difficulty     NOT NULL,
  tags               text[]                 NOT NULL DEFAULT '{}',
  allowed_languages  programming_language[] NOT NULL DEFAULT '{c,cpp,python}',
  time_limit_ms      integer                NOT NULL DEFAULT 1000   CHECK (time_limit_ms BETWEEN 100 AND 10000),
  memory_limit_kb    integer                NOT NULL DEFAULT 262144 CHECK (memory_limit_kb BETWEEN 16384 AND 524288),
  output_limit_kb    integer                NOT NULL DEFAULT 64     CHECK (output_limit_kb BETWEEN 1 AND 65536),
  checker            checker_type           NOT NULL DEFAULT 'token',
  float_tolerance    double precision       CHECK (float_tolerance IS NULL OR (float_tolerance > 0 AND float_tolerance <= 1)),
  version            integer                NOT NULL DEFAULT 1 CHECK (version >= 1), -- tăng khi đổi test/giới hạn
  is_published       boolean                NOT NULL DEFAULT false,
  author_id          uuid                   REFERENCES users (id) ON DELETE SET NULL,
  created_at         timestamptz            NOT NULL DEFAULT now(),
  updated_at         timestamptz            NOT NULL DEFAULT now(),
  CONSTRAINT problems_float_tolerance_required
    CHECK (checker <> 'float' OR float_tolerance IS NOT NULL)
);
CREATE INDEX problems_listing_idx  ON problems (is_published, difficulty, created_at DESC);
CREATE INDEX problems_title_trgm   ON problems USING gin (title gin_trgm_ops);
CREATE INDEX problems_tags_idx     ON problems USING gin (tags);
CREATE TRIGGER problems_updated_at BEFORE UPDATE ON problems
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE test_cases (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  problem_id       uuid        NOT NULL REFERENCES problems (id) ON DELETE CASCADE,
  ord              integer     NOT NULL CHECK (ord >= 1),
  input            text        NOT NULL CHECK (octet_length(input) <= 1048576),
  expected_output  text        NOT NULL CHECK (octet_length(expected_output) <= 1048576),
  weight           integer     NOT NULL DEFAULT 1 CHECK (weight BETWEEN 0 AND 1000),
  is_sample        boolean     NOT NULL DEFAULT false,  -- test mẫu được hiển thị cho sinh viên
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (problem_id, ord)
);

-- Bài tập được giao cho lớp (phục vụ thống kê tiến độ)
CREATE TABLE course_problems (
  course_id   uuid        NOT NULL REFERENCES courses (id) ON DELETE CASCADE,
  problem_id  uuid        NOT NULL REFERENCES problems (id) ON DELETE CASCADE,
  opens_at    timestamptz,
  due_at      timestamptz,
  PRIMARY KEY (course_id, problem_id),
  CHECK (opens_at IS NULL OR due_at IS NULL OR opens_at < due_at)
);
CREATE INDEX course_problems_problem_idx ON course_problems (problem_id);

-- ---------------------------------------------------------------------
-- Bài nộp & kết quả
-- ---------------------------------------------------------------------
CREATE TABLE submissions (
  id               uuid                 PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid                 NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  problem_id       uuid                 NOT NULL REFERENCES problems (id) ON DELETE RESTRICT,
  problem_version  integer              NOT NULL,
  course_id        uuid                 REFERENCES courses (id) ON DELETE SET NULL,
  language         programming_language NOT NULL,
  source_code      text                 NOT NULL CHECK (octet_length(source_code) BETWEEN 1 AND 65536),
  status           submission_status    NOT NULL DEFAULT 'queued',
  score            numeric(5,2)         CHECK (score BETWEEN 0 AND 100),
  passed_count     integer              CHECK (passed_count >= 0),
  total_count      integer              CHECK (total_count >= 0),
  max_time_ms      integer              CHECK (max_time_ms >= 0),
  max_memory_kb    integer              CHECK (max_memory_kb >= 0),
  compile_output   text,
  system_message   text,
  attempt          integer              NOT NULL DEFAULT 1 CHECK (attempt >= 1),
  worker_id        text,
  created_at       timestamptz          NOT NULL DEFAULT now(),
  started_at       timestamptz,
  finished_at      timestamptz
);
CREATE INDEX submissions_user_history_idx    ON submissions (user_id, created_at DESC);
CREATE INDEX submissions_problem_idx         ON submissions (problem_id, created_at DESC);
CREATE INDEX submissions_course_idx          ON submissions (course_id, created_at DESC) WHERE course_id IS NOT NULL;
CREATE INDEX submissions_pending_idx         ON submissions (created_at) WHERE status IN ('queued', 'running');

CREATE TABLE submission_test_results (
  submission_id  uuid         NOT NULL REFERENCES submissions (id) ON DELETE CASCADE,
  ord            integer      NOT NULL CHECK (ord >= 1),
  test_case_id   uuid         REFERENCES test_cases (id) ON DELETE SET NULL,
  verdict        test_verdict NOT NULL,
  time_ms        integer      CHECK (time_ms >= 0),
  memory_kb      integer      CHECK (memory_kb >= 0),
  exit_code      integer,
  signal         integer,
  message        text         CHECK (length(message) <= 1024),
  PRIMARY KEY (submission_id, ord)
);

-- ---------------------------------------------------------------------
-- Transactional Outbox: đảm bảo "ghi DB" và "publish RabbitMQ" nhất quán.
-- Backend ghi submission + outbox trong cùng transaction; relay publish rồi đánh dấu published_at.
-- ---------------------------------------------------------------------
CREATE TABLE outbox_events (
  id            bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  aggregate_id  uuid        NOT NULL,
  event_type    text        NOT NULL,
  payload       jsonb       NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  published_at  timestamptz,
  attempts      integer     NOT NULL DEFAULT 0
);
CREATE INDEX outbox_unpublished_idx ON outbox_events (id) WHERE published_at IS NULL;

COMMIT;
