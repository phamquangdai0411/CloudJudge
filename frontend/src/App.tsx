import { useEffect, useRef, useState } from 'react'
import {
  JudgeError,
  LOGIN_PATH,
  request as apiRequest,
  terminal,
} from './lib/judge-api'
import type { Language, Page, Problem, Submission } from './lib/judge-api'
const languageNames: Record<string, string> = {
  c: 'C',
  cpp: 'C++',
  python: 'Python',
}
const difficultyNames: Record<string, string> = {
  easy: 'Dễ',
  medium: 'Trung bình',
  hard: 'Khó',
}
// Newly opened content (problem detail, result) renders below long lists; bring it on screen.
function reveal(element: HTMLElement | null) {
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
  element?.scrollIntoView?.({ block: 'start', behavior: reduced ? 'auto' : 'smooth' })
}
const names: Record<string, string> = {
  queued: 'Đang chờ',
  running: 'Đang chấm',
  accepted: 'Đúng',
  wrong_answer: 'Sai đáp án',
  compile_error: 'Lỗi biên dịch',
  runtime_error: 'Lỗi chạy',
  time_limit_exceeded: 'Quá thời gian',
  memory_limit_exceeded: 'Quá bộ nhớ',
  output_limit_exceeded: 'Quá đầu ra',
  system_error: 'Lỗi hệ thống',
}
export default function App() {
  const [token, setToken] = useState(''),
    [tab, setTab] = useState<'problems' | 'history'>('problems'),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [page, setPage] = useState(1),
    [total, setTotal] = useState(0)
  const [problems, setProblems] = useState<Problem[]>([]),
    [history, setHistory] = useState<Submission[]>([]),
    [problem, setProblem] = useState<Problem | null>(null),
    [submission, setSubmission] = useState<Submission | null>(null)
  const [email, setEmail] = useState(''),
    [password, setPassword] = useState(''),
    [source, setSource] = useState(''),
    [language, setLanguage] = useState<Language>('python'),
    [cooldown, setCooldown] = useState(0),
    [refresh, setRefresh] = useState(0)
  const lock = useRef(false),
    epoch = useRef(0),
    detailHeading = useRef<HTMLHeadingElement>(null),
    resultPanel = useRef<HTMLElement>(null)
  async function request<T>(path:string,session:string,signal?:AbortSignal,body?:unknown):Promise<T> {
    const generation=epoch.current
    const result=await apiRequest<T>(path,session,signal,body)
    if(generation!==epoch.current) throw new DOMException('Session changed','AbortError')
    return result
  }
  function logout() {
    epoch.current++
    setToken('')
    setPassword('')
    // The next person to sign in starts on the problem list, not the previous user's view.
    setTab('problems')
    setPage(1)
    setProblems([])
    setHistory([])
    setProblem(null)
    setSubmission(null)
    setSource('')
  }
  function failure(e: unknown) {
    if (e instanceof DOMException && e.name === 'AbortError') return
    setError(e instanceof DOMException && e.name === 'TimeoutError' ? 'Kết nối quá thời gian. Vui lòng thử lại.' : e instanceof Error ? e.message : 'Không thể kết nối.')
    if (e instanceof JudgeError) {
      if (e.status === 401) logout()
      if (e.status === 429)
        setCooldown(Date.now() + Math.max(1, e.retryAfter) * 1000)
    }
  }
  async function action(work: () => Promise<void>) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      await work()
    } catch (e) {
      failure(e)
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  useEffect(() => {
    if (!cooldown) return
    const timer = setInterval(() => {
      if (Date.now() >= cooldown) setCooldown(0)
    }, 1000)
    return () => clearInterval(timer)
  }, [cooldown])
  useEffect(() => {
    if (!token) return
    const controller = new AbortController()
    setBusy(true)
    setError('')
    setProblem(null)
    setSubmission(null)
    const query = tab === 'problems' ? '/problems' : '/submissions'
    request<Page<Problem> | Page<Submission>>(
      query + '?page=' + page,
      token,
      controller.signal,
    )
      .then((data) => {
        if (controller.signal.aborted) return
        setTotal(data.meta.total)
        if (tab === 'problems') setProblems(data.data as Problem[])
        else setHistory(data.data as Submission[])
      })
      .catch(failure)
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false)
      })
    return () => controller.abort()
    // failure only uses state setters; request lifetime is tied to this view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, tab, page, refresh])
  // Incremented by user actions only (open problem / submit / open history item), never by polling.
  const [shown, setShown] = useState<{ target: 'problem' | 'result'; n: number }>({ target: 'problem', n: 0 })
  const show = (target: 'problem' | 'result') => setShown((s) => ({ target, n: s.n + 1 }))
  useEffect(() => {
    if (!shown.n) return
    if (shown.target === 'problem') {
      detailHeading.current?.focus({ preventScroll: true })
      reveal(detailHeading.current)
    } else reveal(resultPanel.current)
  }, [shown])
  const watched = submission?.id,
    done = submission ? terminal(submission.status) : true
  useEffect(() => {
    if (!token || !watched || done) return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    let attempts = 0
    async function poll() {
      let retryDelay = 0
      try {
        const value = await request<Submission>(
          '/submissions/' + watched,
          token,
          controller.signal,
        )
        if (controller.signal.aborted) return
        setSubmission(value)
        if (terminal(value.status)) return
      } catch (e) {
        if (controller.signal.aborted) return
        failure(e)
        if (e instanceof JudgeError) retryDelay = e.retryAfter * 1000
        if (e instanceof JudgeError && [401, 403, 404].includes(e.status))
          return
      }
      if (++attempts >= 120) {
        setError('Đã dừng tự cập nhật. Bấm tải lại kết quả để kiểm tra tiếp.')
        return
      }
      if (!controller.signal.aborted)
        timer = setTimeout(
          poll,
          Math.max(retryDelay, Math.min(10000, 1000 * 1.3 ** attempts)),
        )
    }
    timer = setTimeout(poll, 1000)
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, watched, done])
  async function detail(p: Problem) {
    const current = epoch.current
    await action(async () => {
      const value = await request<Problem>(
        '/problems/' + encodeURIComponent(p.slug),
        token,
      )
      if (current !== epoch.current) return
      setProblem(value)
      setSubmission(null)
      show('problem')
      setLanguage(
        value.allowedLanguages.includes('python')
          ? 'python'
          : value.allowedLanguages[0],
      )
    })
  }
  return (
    <div className="min-h-screen bg-slate-50 text-slate-800">
      <header className="border-b bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 p-4">
          <a
            href="#"
            className="text-xl font-bold text-slate-900"
            onClick={() => {
              setTab('problems')
              setPage(1)
              setRefresh((x) => x + 1)
            }}
          >
            CloudJudge
          </a>
          {token && (
            <nav className="flex gap-3">
              <button
                disabled={busy}
                onClick={() => {
                  setTab('problems')
                  setPage(1)
                  setRefresh((x) => x + 1)
                }}
              >
                Bài tập
              </button>
              <button
                disabled={busy}
                onClick={() => {
                  setTab('history')
                  setPage(1)
                  setRefresh((x) => x + 1)
                }}
              >
                Lịch sử
              </button>
              <button disabled={busy} onClick={logout}>
                Đăng xuất
              </button>
            </nav>
          )}
        </div>
      </header>
      <main className="mx-auto max-w-6xl space-y-5 p-4">
        {error && (
          <p
            role="alert"
            className="rounded border border-red-300 bg-red-50 p-3"
          >
            {error}
          </p>
        )}
        {!token ? (
          <section className="mx-auto max-w-md rounded-xl border bg-white p-6">
            <h1 className="mb-4 text-2xl font-bold">Đăng nhập</h1>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                void action(async () => {
                  const result = await request<{ accessToken: string }>(
                    LOGIN_PATH,
                    '',
                    undefined,
                    { email, password },
                  )
                  setToken(result.accessToken)
                  setPassword('')
                  setPage(1)
                })
              }}
            >
              <label>
                Email
                <input
                  type="email"
                  autoComplete="username"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
              <label>
                Mật khẩu
                <input
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>
              <button className="primary" disabled={busy}>
                Đăng nhập
              </button>
            </form>
            <p className="mt-3 text-sm">
              Phiên chỉ lưu trong bộ nhớ trình duyệt; tải lại trang cần đăng
              nhập lại.
            </p>
          </section>
        ) : (
          <>
            <section className="rounded-xl border bg-white p-5">
              <h1 className="text-2xl font-bold">
                {tab === 'problems' ? 'Bài tập' : 'Bài nộp của tôi'}
              </h1>
              {busy && <p role="status">Đang tải…</p>}
              {!busy && !(tab === 'problems' ? problems : history).length && (
                <p>Chưa có dữ liệu.</p>
              )}
              {tab === 'problems'
                ? problems.map((p) => (
                    <button
                      disabled={busy}
                      className="my-2 block w-full rounded border p-3 text-left hover:bg-slate-50"
                      key={p.id}
                      onClick={() => void detail(p)}
                    >
                      {p.title} ·{' '}
                      {difficultyNames[p.difficulty] ?? p.difficulty}
                    </button>
                  ))
                : history.map((s) => (
                    <button
                      disabled={busy}
                      className="my-2 block w-full rounded border p-3 text-left"
                      key={s.id}
                      onClick={() =>
                        void action(async () => {
                          setSubmission(
                            await request<Submission>(
                              '/submissions/' + s.id,
                              token,
                            ),
                          )
                          show('result')
                        })
                      }
                    >
                      {s.problemSlug} ·{' '}
                      {languageNames[s.language] ?? s.language} ·{' '}
                      {names[s.status] ?? s.status}
                    </button>
                  ))}
              <div className="mt-3 flex items-center gap-4">
                <button
                  disabled={busy || page === 1}
                  onClick={() => setPage((x) => x - 1)}
                >
                  Trang trước
                </button>
                <span>Trang {page}</span>
                <button
                  disabled={busy || page * 20 >= total}
                  onClick={() => setPage((x) => x + 1)}
                >
                  Trang sau
                </button>
              </div>
            </section>
            {problem && (
              <section className="rounded-xl border bg-white p-5">
                <h2
                  ref={detailHeading}
                  tabIndex={-1}
                  className="scroll-mt-4 text-xl font-bold"
                >
                  {problem.title}
                </h2>
                <p>
                  {problem.timeLimitMs} ms · {problem.memoryLimitKb} KiB
                </p>
                <pre className="my-4 whitespace-pre-wrap font-sans">
                  {problem.statementMd}
                </pre>
                {problem.samples?.map((s) => (
                  <div className="my-3 rounded bg-slate-100 p-3" key={s.order}>
                    <h3>Ví dụ {s.order}</h3>
                    <p>Đầu vào</p>
                    <pre>{s.input}</pre>
                    <p>Đầu ra</p>
                    <pre>{s.expectedOutput}</pre>
                  </div>
                ))}
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    if (cooldown > Date.now()) return
                    void action(async () => {
                      const created = await request<{ id: string }>(
                        '/submissions',
                        token,
                        undefined,
                        { problemId: problem.id, language, sourceCode: source },
                      )
                      setSubmission({
                        id: created.id,
                        problemSlug: problem.slug,
                        language,
                        status: 'queued',
                        score: null,
                        maxTimeMs: null,
                        maxMemoryKb: null,
                      })
                      show('result')
                      setSubmission(
                        await request<Submission>(
                          '/submissions/' + created.id,
                          token,
                        ),
                      )
                    })
                  }}
                >
                  <label>
                    Ngôn ngữ
                    <select
                      value={language}
                      onChange={(e) => setLanguage(e.target.value as Language)}
                    >
                      {problem.allowedLanguages.map((l) => (
                        <option key={l} value={l}>
                          {languageNames[l] ?? l}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Mã nguồn
                    <textarea
                      className="min-h-64 font-mono"
                      spellCheck={false}
                      required
                      value={source}
                      onChange={(e) => setSource(e.target.value)}
                    />
                  </label>
                  <button
                    className="primary"
                    disabled={
                      busy ||
                      cooldown > Date.now() ||
                      (!!submission && !terminal(submission.status))
                    }
                  >
                    Nộp bài
                  </button>
                  {cooldown > Date.now() && (
                    <p>Vui lòng chờ trước khi nộp lại.</p>
                  )}
                </form>
              </section>
            )}
            {submission && (
              <section
                ref={resultPanel}
                aria-live="polite"
                className="scroll-mt-4 rounded-xl border bg-white p-5"
              >
                <h2 className="text-xl font-bold">
                  Kết quả: {names[submission.status] ?? submission.status}
                </h2>
                <p className="break-all">Mã bài: {submission.id}</p>
                <p>
                  Điểm: {submission.score ?? '—'} · Thời gian:{' '}
                  {submission.maxTimeMs ?? '—'} ms · Bộ nhớ:{' '}
                  {submission.maxMemoryKb ?? '—'} KiB
                </p>
                {submission.compileOutput && (
                  <pre className="overflow-auto whitespace-pre-wrap">
                    {submission.compileOutput}
                  </pre>
                )}
                {submission.systemMessage && <p>{submission.systemMessage}</p>}
                {submission.testResults?.map((t) => (
                  <p key={t.order}>
                    Test {t.order}: {names[t.verdict] ?? t.verdict} ·{' '}
                    {t.timeMs ?? '—'} ms · {t.memoryKb ?? '—'} KiB
                  </p>
                ))}
                <button
                  disabled={busy}
                  onClick={() =>
                    void action(async () =>
                      setSubmission(
                        await request<Submission>(
                          '/submissions/' + submission.id,
                          token,
                        ),
                      ),
                    )
                  }
                >
                  Tải lại kết quả
                </button>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  )
}
