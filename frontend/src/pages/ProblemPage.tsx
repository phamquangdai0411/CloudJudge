import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { JudgeError, terminal } from '../lib/judge-api'
import type { Language, Problem } from '../lib/judge-api'
import { difficultyNames, formatKb, formatLimitMs, languageNames } from '../lib/format'
import { Markdown } from '../components/Markdown'
import { HOME, errorMessage, routeHash, useSession } from '../lib/session'
import { useSubmissionWatcher } from '../lib/useSubmission'
import { useLoad } from '../lib/useLoad'
import { AssignmentBadge } from './MyCoursesPage'
import { dueText } from '../lib/courses'
import type { MyCourseDetail } from '../lib/courses'
import { CodeEditor } from '../components/CodeEditor'
import { SubmissionResult } from '../components/SubmissionResult'
import { BoltIcon, Button, Card, DifficultyBadge, EmptyState, ErrorBanner, Icon, Skeleton } from '../components/ui'

type Tab = 'statement' | 'code' | 'result'
const TABS: { id: Tab; label: string }[] = [
  { id: 'statement', label: 'Đề bài' },
  { id: 'code', label: 'Mã nguồn' },
  { id: 'result', label: 'Kết quả' },
]

function reveal(element: HTMLElement | null) {
  if (!element) return
  const box = element.getBoundingClientRect?.()
  if (box && box.top >= 0 && box.top < window.innerHeight - 80) return
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
  element.scrollIntoView?.({ block: 'start', behavior: reduced ? 'auto' : 'smooth' })
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [state, setState] = useState<'idle' | 'ok' | 'fail'>('idle')
  useEffect(() => {
    if (state === 'idle') return
    const timer = setTimeout(() => setState('idle'), 2000)
    return () => clearTimeout(timer)
  }, [state])
  return (
    <button
      type="button"
      className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-sm font-semibold text-brand hover:bg-white"
      aria-label={label}
      onClick={() => {
        if (!navigator.clipboard) setState('fail')
        else navigator.clipboard.writeText(text).then(() => setState('ok'), () => setState('fail'))
      }}
    >
      <Icon name={state === 'ok' ? 'check' : 'copy'} />
      <span aria-live="polite">{state === 'ok' ? 'Đã chép' : state === 'fail' ? 'Không chép được' : 'Chép'}</span>
    </button>
  )
}

function Meta({ icon, children }: { icon: 'clock' | 'memory' | 'code'; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-cloud px-2.5 py-1 text-sm text-ink">
      <Icon name={icon} className="h-4 w-4 text-brand" />
      {children}
    </span>
  )
}

/** `courseId`: opened from "Lớp của tôi", so submissions carry the class id and count for that class. */
export function ProblemPage({ slug, courseId }: { slug: string; courseId?: string }) {
  const { api, drafts, titles } = useSession()
  const course = useLoad<MyCourseDetail>(courseId ? '/courses/' + encodeURIComponent(courseId) : null)
  const assignment = course.data?.problems.find((p) => p.slug === slug)
  // Known to be outside the open window (or not assigned): the server would refuse with 403 anyway.
  const courseClosed = !!courseId && !!course.data && assignment?.state !== 'open'
  const [problem, setProblem] = useState<Problem | null>(null)
  const [retry, setRetry] = useState(0)
  const [failure, setFailure] = useState<{ attempt: number; message: string; notFound: boolean } | null>(null)
  const loadError = failure?.attempt === retry ? failure : null
  const saved = drafts.get(slug)
  const [language, setLanguage] = useState<Language>(saved?.language ?? 'python')
  const [source, setSource] = useState(saved?.source ?? '')
  const [watchId, setWatchId] = useState<string | null>(saved?.lastSubmissionId ?? null)
  const { submission, setSubmission, error: pollError, stopped, reload } = useSubmissionWatcher(watchId)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [cooldownUntil, setCooldownUntil] = useState(0)
  const [now, setNow] = useState(() => Date.now())
  const [tab, setTab] = useState<Tab>('statement')
  const lock = useRef(false)
  const resultCard = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const controller = new AbortController()
    api<Problem>('/problems/' + encodeURIComponent(slug), controller.signal)
      .then((value) => {
        titles.set(value.slug, value.title)
        setProblem(value)
        if (!saved) setLanguage(value.allowedLanguages.includes('python') ? 'python' : value.allowedLanguages[0])
      })
      .catch((e) => {
        const message = errorMessage(e)
        if (message && !controller.signal.aborted) setFailure({ attempt: retry, message, notFound: e instanceof JudgeError && e.status === 404 })
      })
    return () => controller.abort()
    // The saved draft is only read when the problem is opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, slug, retry, titles])

  // Drafts live only in memory for this tab and are cleared on logout (never localStorage).
  useEffect(() => {
    drafts.set(slug, { language, source, lastSubmissionId: watchId ?? undefined })
  }, [drafts, slug, language, source, watchId])

  useEffect(() => {
    if (!cooldownUntil) return
    const timer = setInterval(() => {
      setNow(Date.now())
      if (Date.now() >= cooldownUntil) setCooldownUntil(0)
    }, 500)
    return () => clearInterval(timer)
  }, [cooldownUntil])

  const pending = !!submission && !terminal(submission.status)
  const cooling = cooldownUntil > now

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!problem || lock.current || pending || cooling || courseClosed) return
    lock.current = true
    setSubmitting(true)
    setSubmitError('')
    try {
      const created = await api<{ id: string }>('/submissions', undefined, { problemId: problem.id, language, sourceCode: source, ...(courseId ? { courseId } : {}) })
      setSubmission({ id: created.id, problemSlug: problem.slug, language, status: 'queued', score: null, maxTimeMs: null, maxMemoryKb: null })
      setWatchId(created.id)
      setTab('result')
      requestAnimationFrame(() => reveal(resultCard.current))
    } catch (e) {
      const message = errorMessage(e)
      if (message) setSubmitError(message)
      if (e instanceof JudgeError && e.status === 429) setCooldownUntil(Date.now() + Math.max(1, e.retryAfter) * 1000)
    } finally {
      lock.current = false
      setSubmitting(false)
    }
  }

  if (loadError)
    return loadError.notFound ? (
      <Card className="p-6">
        <EmptyState
          title="Không tìm thấy bài tập"
          action={
            <a href={routeHash(HOME)} className="btn-link">
              Về danh sách bài tập
            </a>
          }
        >
          Bài có thể chưa được công bố hoặc đường dẫn không đúng.
        </EmptyState>
      </Card>
    ) : (
      <ErrorBanner message={loadError.message} onRetry={() => setRetry((n) => n + 1)} />
    )

  const title = problem?.title ?? titles.get(slug) ?? slug
  const tabClass = (id: Tab) => (tab === id ? '' : 'max-lg:hidden')

  return (
    <div className="space-y-4">
      <nav aria-label="Vị trí" className="flex items-center gap-1.5 text-sm text-muted">
        {courseId ? (
          <>
            <a href={routeHash({ name: 'myCourses' })} className="inline-flex items-center gap-1 rounded hover:text-brand">
              <Icon name="users" />
              Lớp của tôi
            </a>
            <Icon name="chevronRight" className="h-3.5 w-3.5" />
            <a href={routeHash({ name: 'myCourse', id: courseId })} className="rounded hover:text-brand">
              {course.data?.code ?? 'Lớp'}
            </a>
          </>
        ) : (
          <a href={routeHash(HOME)} className="inline-flex items-center gap-1 rounded hover:text-brand">
            <Icon name="home" />
            Bài tập
          </a>
        )}
        <Icon name="chevronRight" className="h-3.5 w-3.5" />
        <span className="truncate font-semibold text-ink" aria-current="page">
          {title}
        </span>
      </nav>

      {courseId &&
        (course.error ? (
          <ErrorBanner message={`Không tải được thông tin lớp: ${course.error}`} onRetry={course.reload} />
        ) : course.data ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl border border-line bg-brand-soft/60 px-4 py-3 text-sm text-ink" role="status">
            <Icon name="users" className="h-4 w-4 text-brand" />
            <span>
              Đang làm cho lớp <strong>{course.data.code}</strong> — {course.data.name}
            </span>
            {assignment ? (
              <>
                <AssignmentBadge state={assignment.state} />
                <span className="text-muted">{dueText(assignment)}</span>
              </>
            ) : (
              <span className="font-semibold text-amber-900">
                Bài này không được giao cho lớp.{' '}
                <a href={routeHash({ name: 'problem', slug })} className="underline">
                  Luyện tập ngoài lớp
                </a>
              </span>
            )}
          </div>
        ) : (
          <Skeleton className="h-12 w-full" />
        ))}

      <div role="tablist" aria-label="Khu vực làm bài" className="grid grid-cols-3 gap-1 rounded-2xl border border-line bg-white p-1 lg:hidden">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            className={`min-h-11 rounded-xl text-sm font-semibold ${tab === t.id ? 'bg-brand text-white' : 'text-ink hover:bg-cloud'}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
            {t.id === 'result' && pending && <span className="sr-only"> (đang chấm)</span>}
          </button>
        ))}
      </div>

      <div className="grid gap-5 lg:grid-cols-[45fr_55fr]">
        <Card as="article" className={`workspace-pane p-5 sm:p-6 ${tabClass('statement')}`} aria-labelledby="problem-title">
          <div id="panel-statement" role="tabpanel" aria-labelledby="tab-statement">
            <h1 id="problem-title" className="text-2xl font-extrabold tracking-tight text-ink">
              {title}
            </h1>
            {problem ? (
              <>
                <div className="mt-3 flex flex-wrap gap-2">
                  <DifficultyBadge difficulty={problem.difficulty} label={difficultyNames[problem.difficulty] ?? problem.difficulty} />
                  <Meta icon="clock">Thời gian: {formatLimitMs(problem.timeLimitMs)}</Meta>
                  <Meta icon="memory">Bộ nhớ: {formatKb(problem.memoryLimitKb)}</Meta>
                  <Meta icon="code">{problem.allowedLanguages.map((l) => languageNames[l] ?? l).join(', ')}</Meta>
                </div>
                <div className="mt-5">
                  <Markdown source={problem.statementMd ?? ''} title={problem.title} />
                </div>
                {!!problem.samples?.length && (
                  <section className="mt-6" aria-labelledby="samples-title">
                    <h2 id="samples-title" className="text-lg font-bold text-ink">
                      Test mẫu
                    </h2>
                    {problem.samples.map((s) => (
                      <div key={s.order} className="mt-3 grid gap-3 sm:grid-cols-2">
                        {[
                          { label: 'Dữ liệu vào', value: s.input },
                          { label: 'Kết quả', value: s.expectedOutput },
                        ].map((part) => (
                          <div key={part.label} className="rounded-xl border border-line bg-cloud">
                            <div className="flex items-center justify-between px-3 pt-2">
                              <h3 className="text-sm font-semibold text-ink">
                                {part.label} {problem.samples!.length > 1 ? s.order : ''}
                              </h3>
                              <CopyButton text={part.value} label={`Chép ${part.label.toLowerCase()} của test mẫu ${s.order}`} />
                            </div>
                            <pre className="overflow-x-auto px-3 pb-3 pt-1 font-mono text-sm text-ink">{part.value}</pre>
                          </div>
                        ))}
                      </div>
                    ))}
                  </section>
                )}
              </>
            ) : (
              <div className="mt-4 space-y-3" role="status" aria-label="Đang tải đề bài">
                <Skeleton className="h-6 w-2/3" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-5/6" />
                <Skeleton className="h-24 w-full" />
              </div>
            )}
          </div>
        </Card>

        <div className="space-y-5 lg:min-w-0">
          <Card className={`p-4 sm:p-5 ${tabClass('code')}`}>
            <form id="panel-code" role="tabpanel" aria-labelledby="tab-code" onSubmit={submit} className="space-y-3">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <h2 className="text-lg font-bold text-ink">Mã nguồn</h2>
                <label className="flex items-center gap-2 text-sm font-semibold text-ink">
                  Ngôn ngữ
                  <select className="field w-auto py-2" value={language} onChange={(e) => setLanguage(e.target.value as Language)} disabled={!problem}>
                    {(problem?.allowedLanguages ?? [language]).map((l) => (
                      <option key={l} value={l}>
                        {languageNames[l] ?? l}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <CodeEditor value={source} onChange={setSource} language={language} />
              {submitError && <ErrorBanner message={submitError} />}
              <div className="flex flex-wrap items-center gap-3">
                <Button type="submit" size="lg" className="w-full sm:w-auto sm:min-w-44" busy={submitting} disabled={!problem || pending || cooling || courseClosed}>
                  {!submitting && <BoltIcon className="h-5 w-5" />}
                  {submitting ? 'Đang gửi…' : 'Nộp bài'}
                </Button>
                {pending && <p className="text-sm text-muted">Đang chấm bài trước; có thể nộp lại khi có kết quả.</p>}
                {courseClosed && <p className="text-sm text-amber-900">Bài này hiện không nhận bài nộp cho lớp.</p>}
                {cooling && <p className="text-sm text-amber-900">Vui lòng chờ {Math.ceil((cooldownUntil - now) / 1000)} giây trước khi nộp lại.</p>}
              </div>
            </form>
          </Card>

          <div ref={resultCard} className={`scroll-mt-20 ${tabClass('result')}`}>
            <Card className="p-4 sm:p-5" aria-live="polite">
              <div id="panel-result" role="tabpanel" aria-labelledby="tab-result">
                {submission ? (
                  <SubmissionResult submission={submission} error={pollError} stopped={stopped} onReload={() => void reload()} />
                ) : (
                  <div>
                    <h2 className="text-lg font-bold text-ink">Kết quả chấm</h2>
                    <p className="mt-1 text-muted">Chưa có bài nộp cho bài này trong phiên hiện tại.</p>
                  </div>
                )}
              </div>
            </Card>
          </div>
        </div>
      </div>
    </div>
  )
}
