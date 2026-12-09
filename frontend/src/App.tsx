import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { JudgeError, logoutRequest, refreshSession, request } from './lib/judge-api'
import { API_BASE_URL } from './lib/api'
import type { HttpMethod, SessionGrant } from './lib/judge-api'
import { HOME, SessionContext, routeHash, useHashRoute } from './lib/session'
import type { Draft, Session, User } from './lib/session'
import { AppShell } from './components/AppShell'
import { LoginPage } from './pages/LoginPage'
import { ProblemsPage } from './pages/ProblemsPage'
import { ProblemPage } from './pages/ProblemPage'
import { HistoryPage } from './pages/HistoryPage'
import { TeachPage } from './pages/TeachPage'
import { CoursePage } from './pages/CoursePage'
import { AdminPage } from './pages/AdminPage'
import { MyCoursePage, MyCoursesPage } from './pages/MyCoursesPage'
import { Card, EmptyState, Icon } from './components/ui'
import { buttonClass } from './lib/styles'
import { Sky } from './components/scene/Sky'
import { PedestalScene, ShieldScene } from './components/scene/illustrations'

function Forbidden({ who }: { who: string }) {
  return (
    <Card className="mx-auto max-w-4xl px-4 py-6 sm:px-10">
      <EmptyState
        size="lg"
        title="Bạn không có quyền truy cập"
        art={<ShieldScene className="w-[min(26rem,80vw)]" />}
        action={
          <a href={routeHash(HOME)} className={buttonClass('primary', 'lg')}>
            <Icon name="code" className="h-5 w-5" />
            Về trang bài tập
          </a>
        }
      >
        Chức năng này dành cho {who}.
      </EmptyState>
    </Card>
  )
}

const EXPIRED = 'Phiên đã hết hạn. Vui lòng đăng nhập lại.'

export default function App() {
  // The access token (short-lived JWT) is kept in memory only, never in localStorage. The long-lived refresh token is
  // an HttpOnly cookie the page cannot read: it is exchanged at startup and on a 401 to get a new access token.
  const [auth, setAuth] = useState<{ token: string; user: User } | null>(null)
  const [restoring, setRestoring] = useState(true)
  const [notice, setNotice] = useState('')
  const { route, navigate } = useHashRoute()
  // A new page starts at the top. Filters, pagination, tabs and the history detail keep the scroll
  // position (the history page scrolls to its own detail card).
  const pageKey = route.name === 'problem' ? `problem|${route.slug}` : route.name === 'course' || route.name === 'myCourse' ? `${route.name}|${route.id}` : route.name
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pageKey])
  // Mutable bookkeeping read only in callbacks: generation of the current session (stale responses
  // from an older generation are discarded) and the owner of the in-memory drafts.
  const book = useRef({
    epoch: 0,
    draftsOwner: null as string | null,
    restoreStarted: false,
    // One in-flight refresh shared by every request that hits a 401 at the same time (the cookie rotates on use).
    refreshing: null as Promise<SessionGrant | null> | null,
  }).current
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
    async <T,>(path: string, signal?: AbortSignal, body?: unknown, method?: HttpMethod): Promise<T> => {
      const generation = book.epoch
      try {
        let result: T
        try {
          result = await request<T>(path, token, signal, body, method)
        } catch (error) {
          if (!(error instanceof JudgeError && error.status === 401) || generation !== book.epoch) throw error
          // Access token expired: try the refresh cookie once, then repeat the request with the new token.
          book.refreshing ??= refreshSession().finally(() => {
            book.refreshing = null
          })
          const grant = await book.refreshing
          if (!grant || generation !== book.epoch) throw error
          setAuth((current) => (current ? { ...current, token: grant.accessToken } : current))
          result = await request<T>(path, grant.accessToken, signal, body, method)
        }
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

  // Long-lived authenticated GET (admin live operations stream). EventSource cannot send the Authorization header,
  // so the page reads the response body itself. Same refresh-once-on-401 rule as `api`.
  const stream = useCallback(
    async (path: string, signal: AbortSignal): Promise<Response> => {
      const generation = book.epoch
      const open = (accessToken: string) =>
        fetch(API_BASE_URL + path, { signal, headers: { Accept: 'text/event-stream', Authorization: 'Bearer ' + accessToken } })
      let response = await open(token)
      if (response.status === 401 && generation === book.epoch) {
        book.refreshing ??= refreshSession().finally(() => {
          book.refreshing = null
        })
        const grant = await book.refreshing
        if (grant && generation === book.epoch) {
          setAuth((current) => (current ? { ...current, token: grant.accessToken } : current))
          response = await open(grant.accessToken)
        }
      }
      if (generation !== book.epoch) throw new DOMException('Session changed', 'AbortError')
      if (response.status === 401) endSession('expired')
      return response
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

  const logout = useCallback(() => {
    void logoutRequest() // revoke the refresh token on the server; local sign-out does not wait for it
    endSession('logout')
  }, [endSession])

  // Restore the session after a page reload from the refresh cookie (once, even under StrictMode's double effect).
  useEffect(() => {
    if (book.restoreStarted) return
    book.restoreStarted = true
    void refreshSession().then((grant) => {
      if (grant) login(grant.accessToken, grant.user)
      setRestoring(false)
    })
  }, [book, login])
  const session = useMemo<Session | null>(
    () =>
      auth && {
        user: auth.user,
        api,
        stream,
        logout,
        route,
        navigate,
        drafts,
        titles,
      },
    [auth, api, stream, route, navigate, logout, drafts, titles],
  )

  if (restoring && !auth) {
    return (
      <>
        <Sky />
        <div className="grid min-h-screen place-items-center p-4">
          <div className="flex flex-col items-center gap-3 text-center" role="status">
            <PedestalScene className="w-56" />
            <p className="text-lg font-semibold text-ink">Đang khôi phục phiên đăng nhập…</p>
          </div>
        </div>
      </>
    )
  }

  // The session object only exposes callbacks that read refs when called (event handlers/effects).
  // eslint-disable-next-line react/refs
  if (!auth || !session)
    return (
      <>
        <Sky />
        <LoginPage notice={notice} onLogin={login} />
      </>
    )

  return (
    <SessionContext.Provider value={session}>
      <Sky />
      <AppShell>
        {route.name === 'problems' && <ProblemsPage route={route} />}
        {route.name === 'problem' && <ProblemPage key={`${route.slug}|${route.courseId ?? ''}`} slug={route.slug} courseId={route.courseId} />}
        {route.name === 'myCourses' && <MyCoursesPage />}
        {route.name === 'myCourse' && <MyCoursePage key={route.id} id={route.id} />}
        {route.name === 'history' && <HistoryPage route={route} />}
        {(route.name === 'teach' || route.name === 'course') &&
          (auth.user.role === 'lecturer' || auth.user.role === 'admin' ? (
            route.name === 'teach' ? <TeachPage /> : <CoursePage key={route.id} id={route.id} tab={route.tab} />
          ) : (
            <Forbidden who="giảng viên" />
          ))}
        {route.name === 'admin' &&
          (auth.user.role === 'admin' ? (
            <AdminPage tab={route.tab} />
          ) : (
            <Forbidden who="quản trị viên" />
          ))}
      </AppShell>
    </SessionContext.Provider>
  )
}
