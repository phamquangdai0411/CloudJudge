import { Router } from 'express';
import { z } from 'zod';
import { currentUser, requireAuth } from '../auth/middleware.js';
import type { TokenService } from '../auth/tokens.js';
import type { Pool } from '../db/pool.js';
import { HttpError } from '../middleware/error-handler.js';
import { parse } from '../middleware/validate.js';

/**
 * "Lớp của tôi" (docs/api.md mục 6): lớp mà người dùng là thành viên, bài được giao và kết quả của chính họ.
 * Chỉ lớp chưa lưu trữ; lớp không phải thành viên hoặc đã lưu trữ trả 404 (không lộ lớp tồn tại).
 * Bài nộp gắn lớp qua `courseId` của POST /submissions — kiểm tra thành viên/thời gian mở nằm ở đó.
 */

const uuid = z.uuid({ message: 'id phải là UUID' });

interface MyCourseRow {
  id: string;
  code: string;
  name: string;
  description: string | null;
  lecturer_name: string;
  problem_count: string;
  open_count: string;
  next_due_at: Date | null;
}

interface AssignedRow {
  problem_id: string;
  slug: string;
  title: string;
  difficulty: string;
  opens_at: Date | null;
  due_at: Date | null;
  best_score: string | null;
  solved: boolean | null;
  submissions: string;
}

/** Trạng thái theo giờ máy chủ: chưa mở / đang mở / đã hết hạn — cùng quy tắc với checkCourseSubmission. */
export function assignmentState(opensAt: Date | null, dueAt: Date | null, now = Date.now()) {
  if (opensAt && opensAt.getTime() > now) return 'upcoming' as const;
  if (dueAt && dueAt.getTime() < now) return 'closed' as const;
  return 'open' as const;
}

/** Đề được giao và đã công bố (sinh viên chỉ mở được đề đã công bố). */
const PUBLISHED = 'course_problems cp JOIN problems p ON p.id = cp.problem_id AND p.is_published';

const MY_COURSES = `SELECT c.id, c.code, c.name, c.description, u.full_name AS lecturer_name,
    (SELECT count(*) FROM ${PUBLISHED} WHERE cp.course_id = c.id) AS problem_count,
    (SELECT count(*) FROM ${PUBLISHED} WHERE cp.course_id = c.id
       AND (cp.opens_at IS NULL OR cp.opens_at <= now()) AND (cp.due_at IS NULL OR cp.due_at >= now())) AS open_count,
    (SELECT min(cp.due_at) FROM ${PUBLISHED} WHERE cp.course_id = c.id
       AND cp.due_at >= now() AND (cp.opens_at IS NULL OR cp.opens_at <= now())) AS next_due_at
  FROM course_members m
  JOIN courses c ON c.id = m.course_id
  JOIN users u ON u.id = c.lecturer_id
  WHERE m.user_id = $1 AND NOT c.is_archived`;

export function createCoursesRouter(deps: { pool: Pool; tokens: TokenService }): Router {
  const { pool } = deps;
  const router = Router();
  router.use('/courses', requireAuth(deps.tokens));

  const view = (c: MyCourseRow) => ({
    id: c.id,
    code: c.code,
    name: c.name,
    description: c.description,
    lecturer: { fullName: c.lecturer_name },
    problemCount: Number(c.problem_count),
    openCount: Number(c.open_count),
    nextDueAt: c.next_due_at?.toISOString() ?? null,
  });

  router.get('/courses', async (req, res) => {
    const { rows } = await pool.query<MyCourseRow>(`${MY_COURSES} ORDER BY c.created_at DESC`, [
      currentUser(req).id,
    ]);
    res.json({ data: rows.map(view) });
  });

  router.get('/courses/:id', async (req, res) => {
    const id = parse(uuid, req.params.id);
    const user = currentUser(req);
    const course = await pool.query<MyCourseRow>(`${MY_COURSES} AND c.id = $2`, [user.id, id]);
    const c = course.rows[0];
    if (!c) throw new HttpError(404, 'NOT_FOUND', 'Không tìm thấy lớp');
    // Chỉ đề đã công bố: đề nháp được giao vẫn chưa mở được ở GET /problems/:slug.
    const { rows } = await pool.query<AssignedRow>(
      `SELECT p.id AS problem_id, p.slug, p.title, p.difficulty, cp.opens_at, cp.due_at,
              max(s.score) AS best_score, bool_or(s.status = 'accepted') AS solved, count(s.id) AS submissions
       FROM course_problems cp
       JOIN problems p ON p.id = cp.problem_id AND p.is_published
       LEFT JOIN submissions s ON s.course_id = cp.course_id AND s.problem_id = cp.problem_id AND s.user_id = $2
       WHERE cp.course_id = $1
       GROUP BY p.id, p.slug, p.title, p.difficulty, cp.opens_at, cp.due_at
       ORDER BY cp.due_at NULLS LAST, p.title`,
      [id, user.id],
    );
    const now = Date.now();
    res.json({
      ...view(c),
      problems: rows.map((r) => ({
        problemId: r.problem_id,
        slug: r.slug,
        title: r.title,
        difficulty: r.difficulty,
        opensAt: r.opens_at?.toISOString() ?? null,
        dueAt: r.due_at?.toISOString() ?? null,
        state: assignmentState(r.opens_at, r.due_at, now),
        bestScore: r.best_score === null ? null : Number(r.best_score),
        solved: r.solved === true,
        submissions: Number(r.submissions),
      })),
    });
  });

  return router;
}
