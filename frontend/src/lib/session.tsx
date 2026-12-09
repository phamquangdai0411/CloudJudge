import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { JudgeError } from './judge-api'
import type { Language } from './judge-api'

export interface User {
  id: string
  email: string
  fullName: string
  role: string
}

export type Route =
  | { name: 'problems'; page: number; search: string; difficulty: string }
  | { name: 'problem'; slug: string }
  | { name: 'history'; page: number; id?: string }

export interface Draft {
  language: Language
  source: string
  lastSubmissionId?: string
}

export interface Session {
  user: User
  /** Authenticated API call; responses from an older session are discarded, 401 ends the session. */
  api: <T>(path: string, signal?: AbortSignal, body?: unknown) => Promise<T>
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
  if (parts[0] === 'problems' && parts[1]) return { name: 'problem', slug: parts[1] }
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
  if (route.name === 'problem') return '#/problems/' + encodeURIComponent(route.slug)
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
