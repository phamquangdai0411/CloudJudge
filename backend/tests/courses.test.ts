import { describe, expect, it } from 'vitest';
import { assignmentState } from '../src/routes/courses.js';

describe('assignmentState', () => {
  const now = Date.parse('2026-12-09T12:00:00Z');
  const at = (iso: string) => new Date(iso);

  it('không có giới hạn thời gian -> đang mở', () => {
    expect(assignmentState(null, null, now)).toBe('open');
  });

  it('chưa tới giờ mở -> upcoming; quá hạn -> closed; trong khoảng -> open', () => {
    expect(assignmentState(at('2026-12-10T00:00:00Z'), null, now)).toBe('upcoming');
    expect(assignmentState(null, at('2026-12-09T11:59:59Z'), now)).toBe('closed');
    expect(assignmentState(at('2026-12-09T00:00:00Z'), at('2026-12-10T00:00:00Z'), now)).toBe('open');
  });

  it('đúng thời điểm mở hoặc hạn nộp vẫn tính là đang mở (cùng quy tắc với POST /submissions)', () => {
    expect(assignmentState(at('2026-12-09T12:00:00Z'), at('2026-12-09T12:00:00Z'), now)).toBe('open');
  });
});
