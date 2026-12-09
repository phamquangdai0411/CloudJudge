import { formatDateTime } from './format'

/** Student view of classes (GET /courses, GET /courses/:id). */
export interface MyCourse {
  id: string
  code: string
  name: string
  description: string | null
  lecturer: { fullName: string }
  problemCount: number
  openCount: number
  nextDueAt: string | null
}
export type AssignmentState = 'open' | 'upcoming' | 'closed'
export interface MyAssignment {
  problemId: string
  slug: string
  title: string
  difficulty: string
  opensAt: string | null
  dueAt: string | null
  state: AssignmentState
  bestScore: number | null
  solved: boolean
  submissions: number
}
export interface MyCourseDetail extends MyCourse {
  problems: MyAssignment[]
}

/** Due-date text shared by the class page and the problem page banner. */
export function dueText(a: { opensAt: string | null; dueAt: string | null; state: AssignmentState }) {
  if (a.state === 'upcoming') return `Mở lúc ${formatDateTime(a.opensAt)}`
  if (!a.dueAt) return 'Không giới hạn hạn nộp'
  return a.state === 'closed' ? `Đã hết hạn lúc ${formatDateTime(a.dueAt)}` : `Hạn nộp ${formatDateTime(a.dueAt)}`
}
