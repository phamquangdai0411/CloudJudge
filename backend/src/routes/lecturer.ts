import { Router } from 'express';
import { z } from 'zod';
import { currentUser, requireAuth, requireRole } from '../auth/middleware.js';
import type { AuthUser, TokenService } from '../auth/tokens.js';
import type { Pool } from '../db/pool.js';
import { HttpError } from '../middleware/error-handler.js';
import { parse } from '../middleware/validate.js';
import { isUniqueViolation } from './auth.js';
import { SUBMISSION_COLUMNS, submissionView, type SubmissionRow } from './submissions.js';

/**
 * Chức năng giảng viên (GĐ5, docs/api.md mục 6). Giảng viên chỉ thao tác trên lớp do mình phụ trách; admin thao tác
 * mọi lớp. Lớp của người khác trả 404 (không lộ lớp tồn tại) — tiêu chí 5.1.
 */

const uuid = z.uuid({ message: 'id phải là UUID' });

const courseCreateSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9._-]{2,32}$/, { message: 'Mã lớp gồm 2–32 ký tự chữ, số, . _ -' }),
  name: z.string().trim().min(1).max(200),
  description: z.string().max(5000).optional(),
});

const courseUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    description: z.string().max(5000).nullable(),
    isArchived: z.boolean(),
  })
  .partial()
  .refine((p) => Object.keys(p).length > 0, { message: 'Cần ít nhất một trường để sửa' });

const MAX_IMPORT = 500;
const addStudentsSchema = z
  .object({
    /** Email hoặc mã sinh viên. */
    identifiers: z.array(z.string().trim().min(1).max(254)).max(MAX_IMPORT).optional(),
    /** Nội dung CSV (mỗi dòng một sinh viên; cột nào là email hoặc mã SV đều nhận). */
    csv: z.string().max(200_000).optional(),
  })
  .refine((b) => b.identifiers !== undefined || b.csv !== undefined, {
    message: 'Cần identifiers hoặc csv',
  });

const assignSchema = z
  .object({
    opensAt: z.iso.datetime({ offset: true }).nullable().optional(),
    dueAt: z.iso.datetime({ offset: true }).nullable().optional(),
  })
  .refine((a) => !a.opensAt || !a.dueAt || Date.parse(a.opensAt) < Date.parse(a.dueAt), {
    message: 'opensAt phải trước dueAt',
    path: ['dueAt'],
  });

const submissionsQuery = z.object({
  problemId: uuid.optional(),
  userId: uuid.optional(),
  status: z.string().max(40).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;
const STUDENT_CODE = /^[A-Za-z0-9]{3,20}$/;

/** Tách email / mã SV từ CSV: bỏ dòng tiêu đề và ô không khớp định dạng. Mỗi dòng lấy ô hợp lệ đầu tiên. */
export function parseStudentCsv(csv: string): string[] {
  const result: string[] = [];
  for (const line of csv.split(/\r?\n/)) {
    const cells = line.split(/[,;\t]/).map((c) => c.trim().replace(/^"|"$/g, ''));
    const email = cells.find((c) => EMAIL.test(c));
    const code = cells.find((c) => STUDENT_CODE.test(c) && /\d/.test(c));
    const pick = email ?? code;
    if (pick) result.push(pick);
  }
  return result;
}

interface CourseRow {
  id: string;
  code: string;
  name: string;
  description: string | null;
  lecturer_id: string;
  lecturer_name: string;
  is_archived: boolean;
  created_at: Date;
  member_count: string;
  problem_count: string;
}

const COURSE_SELECT = `SELECT c.id, c.code, c.name, c.description, c.lecturer_id, u.full_name AS lecturer_name,
    c.is_archived, c.created_at,
    (SELECT count(*) FROM course_members m WHERE m.course_id = c.id) AS member_count,
    (SELECT count(*) FROM course_problems cp WHERE cp.course_id = c.id) AS problem_count
  FROM courses c JOIN users u ON u.id = c.lecturer_id`;

const courseView = (c: CourseRow) => ({
  id: c.id,
  code: c.code,
  name: c.name,
  description: c.description,
  lecturer: { id: c.lecturer_id, fullName: c.lecturer_name },
  isArchived: c.is_archived,
  memberCount: Number(c.member_count),
  problemCount: Number(c.problem_count),
  createdAt: c.created_at.toISOString(),
});

export function createLecturerRouter(deps: { pool: Pool; tokens: TokenService }): Router {
  const { pool } = deps;
  const router = Router();
  router.use('/lecturer', requireAuth(deps.tokens), requireRole('lecturer', 'admin'));

  /** Lớp mà người dùng được quản lý; không có quyền -> 404. */
  async function ownCourse(id: string, user: AuthUser): Promise<CourseRow> {
    const { rows } = await pool.query<CourseRow>(`${COURSE_SELECT} WHERE c.id = $1`, [id]);
    const course = rows[0];
    if (!course || (user.role !== 'admin' && course.lecturer_id !== user.id)) {
      throw new HttpError(404, 'NOT_FOUND', 'Không tìm thấy lớp');
    }
    return course;
  }

  router.get('/lecturer/courses', async (req, res) => {
    const user = currentUser(req);
    const { rows } =
      user.role === 'admin'
        ? await pool.query<CourseRow>(`${COURSE_SELECT} ORDER BY c.created_at DESC`)
        : await pool.query<CourseRow>(`${COURSE_SELECT} WHERE c.lecturer_id = $1 ORDER BY c.created_at DESC`, [
            user.id,
          ]);
    res.json({ data: rows.map(courseView) });
  });

  router.post('/lecturer/courses', async (req, res) => {
    const user = currentUser(req);
    const body = parse(courseCreateSchema, req.body);
    try {
      const { rows } = await pool.query<{ id: string }>(
        'INSERT INTO courses (code, name, description, lecturer_id) VALUES ($1, $2, $3, $4) RETURNING id',
        [body.code, body.name, body.description ?? null, user.id],
      );
      res.status(201).json(courseView(await ownCourse(rows[0]!.id, user)));
    } catch (error) {
      if (isUniqueViolation(error)) throw new HttpError(409, 'CONFLICT', 'Mã lớp đã tồn tại');
      throw error;
    }
  });

  router.get('/lecturer/courses/:id', async (req, res) => {
    res.json(courseView(await ownCourse(parse(uuid, req.params.id), currentUser(req))));
  });

  router.patch('/lecturer/courses/:id', async (req, res) => {
    const user = currentUser(req);
    const id = parse(uuid, req.params.id);
    const body = parse(courseUpdateSchema, req.body);
    await ownCourse(id, user);
    await pool.query(
      `UPDATE courses SET name = COALESCE($2, name),
         description = CASE WHEN $3::boolean THEN $4 ELSE description END,
         is_archived = COALESCE($5, is_archived)
       WHERE id = $1`,
      [id, body.name ?? null, body.description !== undefined, body.description ?? null, body.isArchived ?? null],
    );
    res.json(courseView(await ownCourse(id, user)));
  });

  // --- Sinh viên trong lớp ---------------------------------------------------------------------

  router.get('/lecturer/courses/:id/students', async (req, res) => {
    const id = parse(uuid, req.params.id);
    await ownCourse(id, currentUser(req));
    const { rows } = await pool.query<{
      id: string;
      email: string;
      full_name: string;
      student_code: string | null;
      joined_at: Date;
    }>(
      `SELECT u.id, u.email, u.full_name, u.student_code, m.joined_at
       FROM course_members m JOIN users u ON u.id = m.user_id
       WHERE m.course_id = $1 ORDER BY u.full_name, u.email`,
      [id],
    );
    res.json({
      data: rows.map((r) => ({
        id: r.id,
        email: r.email,
        fullName: r.full_name,
        studentCode: r.student_code,
        joinedAt: r.joined_at.toISOString(),
      })),
    });
  });

  /** Thêm sinh viên đã có tài khoản theo email hoặc mã SV (danh sách hoặc CSV). */
  router.post('/lecturer/courses/:id/students', async (req, res) => {
    const id = parse(uuid, req.params.id);
    await ownCourse(id, currentUser(req));
    const body = parse(addStudentsSchema, req.body);
    const wanted = [...new Set([...(body.identifiers ?? []), ...parseStudentCsv(body.csv ?? '')])];
    if (wanted.length > MAX_IMPORT) {
      throw new HttpError(400, 'VALIDATION_ERROR', `Tối đa ${MAX_IMPORT} sinh viên mỗi lần`);
    }
    const { rows: found } = await pool.query<{
      id: string;
      email: string;
      student_code: string | null;
      is_active: boolean;
    }>(
      `SELECT id, email::text AS email, student_code, is_active FROM users
       WHERE role = 'student'
         AND (email = ANY ($1::citext[]) OR student_code = ANY ($1::text[]))`,
      [wanted],
    );
    // Tài khoản bị khoá vẫn tồn tại: báo riêng (`inactive`) để giảng viên không tưởng là gõ sai, và không thêm vào lớp.
    const { rows: inserted } = await pool.query<{ user_id: string }>(
      `INSERT INTO course_members (course_id, user_id) SELECT $1, unnest($2::uuid[])
       ON CONFLICT DO NOTHING RETURNING user_id`,
      [id, found.filter((u) => u.is_active).map((u) => u.id)],
    );
    const addedIds = new Set(inserted.map((r) => r.user_id));
    const match = (key: string) =>
      found.find((u) => u.email.toLowerCase() === key.toLowerCase() || u.student_code === key);
    const result = {
      added: [] as string[],
      alreadyMember: [] as string[],
      inactive: [] as string[],
      notFound: [] as string[],
    };
    for (const key of wanted) {
      const user = match(key);
      if (!user) result.notFound.push(key);
      else if (!user.is_active) result.inactive.push(key);
      else if (addedIds.has(user.id)) result.added.push(key);
      else result.alreadyMember.push(key);
    }
    res.json(result);
  });

  router.delete('/lecturer/courses/:id/students/:userId', async (req, res) => {
    const id = parse(uuid, req.params.id);
    const userId = parse(uuid, req.params.userId);
    await ownCourse(id, currentUser(req));
    const { rowCount } = await pool.query(SQL_REMOVE_MEMBER, [id, userId]);
    if (!rowCount) throw new HttpError(404, 'NOT_FOUND', 'Sinh viên không thuộc lớp này');
    res.json({ courseId: id, userId, removed: true });
  });

  // --- Giao bài -------------------------------------------------------------------------------

  router.get('/lecturer/courses/:id/problems', async (req, res) => {
    const id = parse(uuid, req.params.id);
    await ownCourse(id, currentUser(req));
    const { rows } = await pool.query<{
      id: string;
      slug: string;
      title: string;
      difficulty: string;
      opens_at: Date | null;
      due_at: Date | null;
    }>(
      `SELECT p.id, p.slug, p.title, p.difficulty, cp.opens_at, cp.due_at
       FROM course_problems cp JOIN problems p ON p.id = cp.problem_id
       WHERE cp.course_id = $1 ORDER BY cp.due_at NULLS LAST, p.title`,
      [id],
    );
    res.json({
      data: rows.map((r) => ({
        problemId: r.id,
        slug: r.slug,
        title: r.title,
        difficulty: r.difficulty,
        opensAt: r.opens_at?.toISOString() ?? null,
        dueAt: r.due_at?.toISOString() ?? null,
      })),
    });
  });

  router.put('/lecturer/courses/:id/problems/:problemId', async (req, res) => {
    const user = currentUser(req);
    const id = parse(uuid, req.params.id);
    const problemId = parse(uuid, req.params.problemId);
    const body = parse(assignSchema, req.body ?? {});
    await ownCourse(id, user);
    // Giao được đề đã công bố, hoặc bản nháp của chính mình (admin: mọi đề)
    const problem = await pool.query<{ is_published: boolean; author_id: string | null }>(
      'SELECT is_published, author_id FROM problems WHERE id = $1',
      [problemId],
    );
    const p = problem.rows[0];
    if (!p || (!p.is_published && user.role !== 'admin' && p.author_id !== user.id)) {
      throw new HttpError(404, 'NOT_FOUND', 'Không tìm thấy bài tập');
    }
    await pool.query(
      `INSERT INTO course_problems (course_id, problem_id, opens_at, due_at) VALUES ($1, $2, $3, $4)
       ON CONFLICT (course_id, problem_id) DO UPDATE SET opens_at = EXCLUDED.opens_at, due_at = EXCLUDED.due_at`,
      [id, problemId, body.opensAt ?? null, body.dueAt ?? null],
    );
    res.json({ courseId: id, problemId, opensAt: body.opensAt ?? null, dueAt: body.dueAt ?? null });
  });

  router.delete('/lecturer/courses/:id/problems/:problemId', async (req, res) => {
    const id = parse(uuid, req.params.id);
    const problemId = parse(uuid, req.params.problemId);
    await ownCourse(id, currentUser(req));
    const { rowCount } = await pool.query(SQL_UNASSIGN, [id, problemId]);
    if (!rowCount) throw new HttpError(404, 'NOT_FOUND', 'Bài chưa được giao cho lớp này');
    res.json({ courseId: id, problemId, removed: true });
  });

  // --- Theo dõi kết quả & thống kê -----------------------------------------------------------

  router.get('/lecturer/courses/:id/submissions', async (req, res) => {
    const id = parse(uuid, req.params.id);
    await ownCourse(id, currentUser(req));
    const q = parse(submissionsQuery, req.query);
    const params: unknown[] = [id];
    const where = ['s.course_id = $1'];
    for (const [column, value] of [
      ['s.problem_id', q.problemId],
      ['s.user_id', q.userId],
      ['s.status::text', q.status],
    ] as const) {
      if (value === undefined) continue;
      params.push(value);
      where.push(`${column} = $${params.length}`);
    }
    const whereSql = where.join(' AND ');
    const total = await pool.query<{ count: string }>(
      `SELECT count(*) FROM submissions s WHERE ${whereSql}`,
      params,
    );
    params.push(q.pageSize, (q.page - 1) * q.pageSize);
    const { rows } = await pool.query<
      SubmissionRow & { email: string; full_name: string; student_code: string | null }
    >(
      `SELECT ${SUBMISSION_COLUMNS}, NULL AS course_lecturer_id, u.email, u.full_name, u.student_code
       FROM submissions s JOIN problems p ON p.id = s.problem_id JOIN users u ON u.id = s.user_id
       WHERE ${whereSql} ORDER BY s.created_at DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );
    res.json({
      data: rows.map((r) => ({
        ...submissionView(r),
        student: { id: r.user_id, email: r.email, fullName: r.full_name, studentCode: r.student_code },
      })),
      meta: { page: q.page, pageSize: q.pageSize, total: Number(total.rows[0]?.count ?? 0) },
    });
  });

  /**
   * Thống kê lớp (tiêu chí 5.2). Chỉ tính bài nộp gắn với lớp (course_id), của thành viên hiện tại, cho đề đang được
   * giao, đã có kết quả (score NOT NULL). Điểm của một sinh viên cho một đề = điểm cao nhất trong các lần nộp.
   */
  router.get('/lecturer/courses/:id/stats', async (req, res) => {
    const id = parse(uuid, req.params.id);
    const course = await ownCourse(id, currentUser(req));
    const best = `WITH best AS (
        SELECT s.user_id, s.problem_id, max(s.score) AS score, bool_or(s.status = 'accepted') AS solved,
               count(*) AS submissions
        FROM submissions s
        JOIN course_members m ON m.course_id = s.course_id AND m.user_id = s.user_id
        JOIN course_problems cp ON cp.course_id = s.course_id AND cp.problem_id = s.problem_id
        WHERE s.course_id = $1 AND s.score IS NOT NULL
        GROUP BY s.user_id, s.problem_id)`;
    const problems = await pool.query<{
      problem_id: string;
      slug: string;
      title: string;
      attempted: string;
      solved: string;
      submissions: string;
      avg_best_score: string | null;
    }>(
      `${best}
       SELECT p.id AS problem_id, p.slug, p.title, count(b.user_id) AS attempted,
              count(*) FILTER (WHERE b.solved) AS solved, COALESCE(sum(b.submissions), 0) AS submissions,
              round(avg(b.score), 2) AS avg_best_score
       FROM course_problems cp JOIN problems p ON p.id = cp.problem_id
       LEFT JOIN best b ON b.problem_id = cp.problem_id
       WHERE cp.course_id = $1 GROUP BY p.id, p.slug, p.title ORDER BY p.title`,
      [id],
    );
    const students = await pool.query<{
      user_id: string;
      email: string;
      full_name: string;
      student_code: string | null;
      attempted: string;
      solved: string;
      total_best_score: string;
    }>(
      `${best}
       SELECT u.id AS user_id, u.email, u.full_name, u.student_code, count(b.problem_id) AS attempted,
              count(*) FILTER (WHERE b.solved) AS solved, COALESCE(sum(b.score), 0) AS total_best_score
       FROM course_members m JOIN users u ON u.id = m.user_id
       LEFT JOIN best b ON b.user_id = m.user_id
       WHERE m.course_id = $1 GROUP BY u.id, u.email, u.full_name, u.student_code ORDER BY u.full_name, u.email`,
      [id],
    );
    // Phân bố điểm cao nhất theo (sinh viên, đề): 10 khoảng [0,10), ..., [90,100]
    const distribution = await pool.query<{ bucket: number; count: string }>(
      `${best}
       SELECT least(floor(score / 10), 9)::int AS bucket, count(*) FROM best GROUP BY 1 ORDER BY 1`,
      [id],
    );
    const buckets = Array.from({ length: 10 }, (_, i) => ({
      from: i * 10,
      to: i === 9 ? 100 : i * 10 + 10,
      count: 0,
    }));
    for (const row of distribution.rows) buckets[row.bucket]!.count = Number(row.count);
    const problemCount = Number(course.problem_count);
    res.json({
      courseId: id,
      memberCount: Number(course.member_count),
      problemCount,
      problems: problems.rows.map((r) => ({
        problemId: r.problem_id,
        slug: r.slug,
        title: r.title,
        attempted: Number(r.attempted),
        solved: Number(r.solved),
        submissions: Number(r.submissions),
        avgBestScore: r.avg_best_score === null ? null : Number(r.avg_best_score),
      })),
      students: students.rows.map((r) => ({
        userId: r.user_id,
        email: r.email,
        fullName: r.full_name,
        studentCode: r.student_code,
        attempted: Number(r.attempted),
        solved: Number(r.solved),
        // Tiến độ = số đề đã AC / số đề được giao
        progress: problemCount === 0 ? 0 : Math.round((Number(r.solved) / problemCount) * 10_000) / 100,
        averageScore:
          problemCount === 0 ? 0 : Math.round((Number(r.total_best_score) / problemCount) * 100) / 100,
      })),
      scoreDistribution: buckets,
    });
  });

  return router;
}

const SQL_REMOVE_MEMBER = 'DELETE FROM course_members WHERE course_id = $1 AND user_id = $2';
const SQL_UNASSIGN = 'DELETE FROM course_problems WHERE course_id = $1 AND problem_id = $2';
