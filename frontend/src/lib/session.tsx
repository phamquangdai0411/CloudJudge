import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { JudgeError } from './judge-api'
import type { HttpMethod, Language } from './judge-api'

export interface User {
  id: string
  email: string
  fullName: string
  role: string
}

export type Route =
  | { name: 'problems'; page: number; search: string; difficulty: string }
  | { name: 'problem'; slug: string; courseId?: string }
  | { name: 'history'; page: number; id?: string }
  | { name: 'teach' }
  | { name: 'course'; id: string; tab: CourseTab }
  | { name: 'admin'; tab: AdminTab }
  | { name: 'myCourses' }
  | { name: 'myCourse'; id: string }

export const COURSE_TABS = ['students', 'problems', 'submissions', 'stats'] as const
export type CourseTab = (typeof COURSE_TABS)[number]
export const ADMIN_TABS = ['system', 'ops', 'queue', 'workers', 'jobs', 'users'] as const
export type AdminTab = (typeof ADMIN_TABS)[number]
const oneOf = <T extends string>(list: readonly T[], value: string | undefined, fallback: T): T =>
  list.includes(value as T) ? (value as T) : fallback

export interface Draft {
  language: Language
  source: string
  lastSubmissionId?: string
}

export interface Session {
  user: User
  /** Authenticated API call; responses from an older session are discarded, 401 ends the session. */
  api: <T>(path: string, signal?: AbortSignal, body?: unknown, method?: HttpMethod) => Promise<T>
  /** Authenticated long-lived GET (Server-Sent Events); refreshes the token once on 401 like `api`. */
  stream: (path: string, signal: AbortSignal) => Promise<Response>
  logout: () => void
  route: Route
  navigate: (route: Route, options?: { replace?: boolean }) => void
  drafts: Map<string, Draft>
  titles: Map<string, string>
}

export const SessionContext = createContext<Session | null>(null)
export function useSession(): Session {
  const session = useContext(SessionContext)
  if (!session) throw new Error('useSession outside SessionContext')
  return session
}

const positive = (value: string | null) => {
  const n = Number(value)
  return Number.isInteger(n) && n > 0 ? n : 1
}

export function parseHash(hash: string): Route {
  const [path, query = ''] = hash.replace(/^#\/?/, '').split('?')
  const params = new URLSearchParams(query)
  const parts = path.split('/').filter(Boolean).map(decodeURIComponent)
  if (parts[0] === 'problems' && parts[1]) {
    // `?course=<id>`: the problem was opened from a class, so the submission is counted for that class.
    const course = params.get('course')
    return course ? { name: 'problem', slug: parts[1], courseId: course } : { name: 'problem', slug: parts[1] }
  }
  if (parts[0] === 'courses') return parts[1] ? { name: 'myCourse', id: parts[1] } : { name: 'myCourses' }
  if (parts[0] === 'teach') {
    return parts[1] ? { name: 'course', id: parts[1], tab: oneOf(COURSE_TABS, parts[2], 'students') } : { name: 'teach' }
  }
  if (parts[0] === 'admin') return { name: 'admin', tab: oneOf(ADMIN_TABS, parts[1], 'system') }
  if (parts[0] === 'history') return { name: 'history', page: positive(params.get('page')), id: parts[1] }
  const difficulty = params.get('difficulty') ?? ''
  return {
    name: 'problems',
    page: positive(params.get('page')),
    search: (params.get('search') ?? '').slice(0, 100),
    difficulty: ['easy', 'medium', 'hard'].includes(difficulty) ? difficulty : '',
  }
}

export function routeHash(route: Route): string {
  if (route.name === 'problem') {
    const base = '#/problems/' + encodeURIComponent(route.slug)
    return route.courseId ? base + '?course=' + encodeURIComponent(route.courseId) : base
  }
  if (route.name === 'myCourses') return '#/courses'
  if (route.name === 'myCourse') return '#/courses/' + encodeURIComponent(route.id)
  if (route.name === 'teach') return '#/teach'
  if (route.name === 'course') return `#/teach/${encodeURIComponent(route.id)}` + (route.tab === 'students' ? '' : '/' + route.tab)
  if (route.name === 'admin') return '#/admin' + (route.tab === 'system' ? '' : '/' + route.tab)
  if (route.name === 'history') {
    const base = '#/history' + (route.id ? '/' + encodeURIComponent(route.id) : '')
    return route.page > 1 ? base + '?page=' + route.page : base
  }
  const params = new URLSearchParams()
  if (route.search) params.set('search', route.search)
  if (route.difficulty) params.set('difficulty', route.difficulty)
  if (route.page > 1) params.set('page', String(route.page))
  const query = params.toString()
  return '#/problems' + (query ? '?' + query : '')
}

export const HOME: Route = { name: 'problems', page: 1, search: '', difficulty: '' }

/** Hash-based routing keeps deep links and the Back button working without a server change. */
export function useHashRoute() {
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash))
  useEffect(() => {
    const onHash = () => setRoute(parseHash(window.location.hash))
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  const navigate = useCallback((next: Route, options?: { replace?: boolean }) => {
    const hash = routeHash(next)
    if (hash !== window.location.hash) {
      if (options?.replace) window.history.replaceState(null, '', hash)
      else window.history.pushState(null, '', hash)
    }
    setRoute(next)
  }, [])
  return { route, navigate }
}

/** User-facing text for a failed request, or null when the failure is a deliberate abort. */
export function errorMessage(error: unknown): string | null {
  if (error instanceof DOMException && error.name === 'AbortError') return null
  if (error instanceof DOMException && error.name === 'TimeoutError') return 'Kết nối quá thời gian. Vui lòng thử lại.'
  if (error instanceof JudgeError) return error.message
  return 'Không thể kết nối dịch vụ.'
}
