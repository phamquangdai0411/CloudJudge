import { useCallback, useMemo, useRef, useState } from 'react'
import { JudgeError, request } from './lib/judge-api'
import { HOME, SessionContext, useHashRoute } from './lib/session'
import type { Draft, Session, User } from './lib/session'
import { AppShell } from './components/AppShell'
import { LoginPage } from './pages/LoginPage'
import { ProblemsPage } from './pages/ProblemsPage'
import { ProblemPage } from './pages/ProblemPage'
import { HistoryPage } from './pages/HistoryPage'

const EXPIRED = 'Phiên đã hết hạn. Vui lòng đăng nhập lại.'

export default function App() {
  // The JWT is kept in memory only (never localStorage/cookies); reloading the page signs out.
  const [auth, setAuth] = useState<{ token: string; user: User } | null>(null)
  const [notice, setNotice] = useState('')
  const { route, navigate } = useHashRoute()
  // Mutable bookkeeping read only in callbacks: generation of the current session (stale responses
  // from an older generation are discarded) and the owner of the in-memory drafts.
  const book = useRef({ epoch: 0, draftsOwner: null as string | null }).current
  // Unsent source code survives an expired session for the same user, and is dropped on logout.
  const [drafts] = useState(() => new Map<string, Draft>())
  const [titles] = useState(() => new Map<string, string>())

  const endSession = useCallback(
    (reason: 'logout' | 'expired') => {
      book.epoch++
      setAuth(null)
      if (reason === 'logout') {
        drafts.clear()
        book.draftsOwner = null
        setNotice('')
        navigate(HOME)
      } else setNotice(EXPIRED)
    },
    [navigate, drafts, book],
  )

  const token = auth?.token ?? ''
  const api = useCallback(
    async <T,>(path: string, signal?: AbortSignal, body?: unknown): Promise<T> => {
      const generation = book.epoch
      try {
        const result = await request<T>(path, token, signal, body)
        if (generation !== book.epoch) throw new DOMException('Session changed', 'AbortError')
        return result
      } catch (error) {
        if (generation !== book.epoch) throw new DOMException('Session changed', 'AbortError')
        if (error instanceof JudgeError && error.status === 401) endSession('expired')
        throw error
      }
    },
    [token, endSession, book],
  )

  const login = useCallback(
    (accessToken: string, user: User) => {
      book.epoch++
      // Another account signs in after an expiry: drop the previous user's drafts and view.
      if (book.draftsOwner !== user.id) {
        drafts.clear()
        if (book.draftsOwner !== null) navigate(HOME, { replace: true })
      }
      book.draftsOwner = user.id
      setNotice('')
      setAuth({ token: accessToken, user })
    },
    [drafts, navigate, book],
  )

  const logout = useCallback(() => endSession('logout'), [endSession])
  const session = useMemo<Session | null>(
    () =>
      auth && {
        user: auth.user,
        api,
        logout,
        route,
        navigate,
        drafts,
        titles,
      },
    [auth, api, route, navigate, logout, drafts, titles],
  )

  // The session object only exposes callbacks that read refs when called (event handlers/effects).
  // eslint-disable-next-line react/refs
  if (!auth || !session) return <LoginPage notice={notice} onLogin={login} />

  return (
    <SessionContext.Provider value={session}>
      <AppShell>
        {route.name === 'problems' && <ProblemsPage route={route} />}
        {route.name === 'problem' && <ProblemPage key={route.slug} slug={route.slug} />}
        {route.name === 'history' && <HistoryPage route={route} />}
      </AppShell>
    </SessionContext.Provider>
  )
}
