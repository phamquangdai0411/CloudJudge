import { useEffect, useRef, useState } from 'react'
import type { CSSProperties, FormEvent, ReactNode } from 'react'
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
import { Breadcrumb } from '../components/PageHero'
import { ClassroomScene, SearchFolderScene } from '../components/scene/illustrations'
import { CloudPiece, Piece, Scene } from '../components/scene/Art'
import { buttonClass } from '../lib/styles'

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
    <span className="chip">
      <Icon name={icon} className="h-4 w-4 text-brand" />
      {children}
    </span>
  )
}

/** Empty result area: a small cloud with a bolt. */
function NoResultArt() {
  return (
    <Scene ratio="200 / 120" className="w-36">
      <CloudPiece variant={1} className="left-0 top-[26%] w-full" />
      <Piece art="bolt" className="left-[40%] top-[6%] w-[22%]" depth={8} timing={{ duration: '5s', tilt: ['8deg', '14deg'] }} />
    </Scene>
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
      <Card className="mx-auto max-w-4xl px-4 py-6 sm:px-10">
        <EmptyState
          size="lg"
          art={<SearchFolderScene className="w-[min(24rem,80vw)]" />}
          title="Không tìm thấy bài tập"
          action={
            <a href={routeHash(HOME)} className={buttonClass('primary', 'lg')}>
              <Icon name="arrowRight" className="h-5 w-5 rotate-180" />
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
      <Breadcrumb
        items={
          courseId
            ? [
                { label: (<><Icon name="users" />Lớp của tôi</>), href: routeHash({ name: 'myCourses' }) },
                { label: course.data?.code ?? 'Lớp', href: routeHash({ name: 'myCourse', id: courseId }) },
                { label: title },
              ]
            : [{ label: (<><Icon name="home" />Bài tập</>), href: routeHash(HOME) }, { label: title }]
        }
      />

      {courseId &&
        (course.error ? (
          <ErrorBanner message={`Không tải được thông tin lớp: ${course.error}`} onRetry={course.reload} />
        ) : course.data ? (
          <div className="reveal relative overflow-hidden rounded-[1.5rem] bg-gradient-to-r from-[#1d4ed8] via-[#2563eb] to-[#3b82f6] px-4 py-3 text-white shadow-[0_14px_34px_rgb(37_99_235/0.35)] sm:pl-44" role="status">
            <ClassroomScene className="absolute -bottom-3 left-2 hidden w-36 sm:block" />
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <span className="flex items-center gap-2 text-lg font-bold">
                <Icon name="cap" className="h-6 w-6" />
                <span>
                  Đang làm cho lớp <strong>{course.data.code}</strong> <span className="font-medium text-blue-100">— {course.data.name}</span>
                </span>
              </span>
              {assignment ? (
                <>
                  <AssignmentBadge state={assignment.state} />
                  <span className="flex items-center gap-1.5 text-blue-50">
                    <Icon name="calendar" />
                    {dueText(assignment)}
                  </span>
                </>
              ) : (
                <span className="rounded-xl bg-white px-3 py-1 font-semibold text-amber-900">
                  Bài này không được giao cho lớp.{' '}
                  <a href={routeHash({ name: 'problem', slug })} className="underline">
                    Luyện tập ngoài lớp
                  </a>
                </span>
              )}
            </div>
          </div>
        ) : (
          <Skeleton className="h-14 w-full rounded-[1.5rem]" />
        ))}

      <div role="tablist" aria-label="Khu vực làm bài" className="glass pill-nav grid grid-cols-3 lg:hidden">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            className="pill justify-center"
            onClick={() => setTab(t.id)}
          >
            {t.label}
            {t.id === 'result' && pending && <span className="sr-only"> (đang chấm)</span>}
          </button>
        ))}
      </div>

      <div className="grid gap-5 lg:grid-cols-[45fr_55fr]">
        <Card as="article" className={`workspace-pane reveal p-5 sm:p-7 ${tabClass('statement')}`} aria-labelledby="problem-title">
          <div id="panel-statement" role="tabpanel" aria-labelledby="tab-statement">
            <h1 id="problem-title" className="text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">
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
                  <section className="mt-7" aria-labelledby="samples-title">
                    <h2 id="samples-title" className="flex items-center gap-2 text-lg font-bold text-[#1e3a8a]">
                      <Icon name="clipboard" className="h-5 w-5 text-brand" />
                      Test mẫu
                    </h2>
                    {problem.samples.map((s) => (
                      <div key={s.order} className="mt-3 grid overflow-hidden rounded-2xl border border-line sm:grid-cols-2">
                        {[
                          { label: 'Dữ liệu vào', value: s.input },
                          { label: 'Kết quả', value: s.expectedOutput },
                        ].map((part, i) => (
                          <div key={part.label} className={`min-w-0 ${i === 1 ? 'border-line max-sm:border-t sm:border-l' : ''}`}>
                            <div className="flex items-center justify-between bg-[#e6f0fd] px-3 py-1.5">
                              <h3 className="text-sm font-bold text-ink">
                                {part.label} {problem.samples!.length > 1 ? s.order : ''}
                              </h3>
                              <CopyButton text={part.value} label={`Chép ${part.label.toLowerCase()} của test mẫu ${s.order}`} />
                            </div>
                            <pre className="overflow-x-auto bg-white px-4 py-3 font-mono text-sm text-ink">{part.value}</pre>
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
          <div className={`reveal rounded-[1.5rem] bg-[#13233b] p-2.5 shadow-[0_18px_44px_rgb(15_27_45/0.35)] ${tabClass('code')}`} style={{ '--i': 1 } as CSSProperties}>
            <form id="panel-code" role="tabpanel" aria-labelledby="tab-code" onSubmit={submit}>
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-t-[1rem] bg-[#1a2d4a] px-3 py-2.5">
                <h2 className="flex items-center gap-2 font-bold text-white">
                  <Icon name="code" className="h-5 w-5 text-blue-300" />
                  Mã nguồn
                </h2>
                <label className="flex items-center gap-2 text-sm font-semibold text-blue-100">
                  Ngôn ngữ
                  <select className="field min-h-10 w-auto rounded-xl border-[#36507a] bg-[#0f1b2d] py-1.5 font-semibold text-white [&_option]:bg-white [&_option]:text-ink" value={language} onChange={(e) => setLanguage(e.target.value as Language)} disabled={!problem}>
                    {(problem?.allowedLanguages ?? [language]).map((l) => (
                      <option key={l} value={l}>
                        {languageNames[l] ?? l}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <CodeEditor value={source} onChange={setSource} language={language} />
              {submitError && (
                <div className="mt-2.5">
                  <ErrorBanner message={submitError} />
                </div>
              )}
              <div className="flex flex-wrap items-center justify-end gap-3 px-1 pb-0.5 pt-2.5">
                {pending && <p className="mr-auto text-sm text-blue-100">Đang chấm bài trước; có thể nộp lại khi có kết quả.</p>}
                {courseClosed && <p className="mr-auto text-sm font-semibold text-amber-200">Bài này hiện không nhận bài nộp cho lớp.</p>}
                {cooling && <p className="mr-auto text-sm font-semibold text-amber-200">Vui lòng chờ {Math.ceil((cooldownUntil - now) / 1000)} giây trước khi nộp lại.</p>}
                <Button type="submit" size="lg" className="w-full sm:w-auto sm:min-w-44" busy={submitting} disabled={!problem || pending || cooling || courseClosed}>
                  {!submitting && <BoltIcon className="h-5 w-5" />}
                  {submitting ? 'Đang gửi…' : 'Nộp bài'}
                </Button>
              </div>
            </form>
          </div>

          <div ref={resultCard} className={`scroll-mt-28 ${tabClass('result')}`}>
            <Card className="reveal p-4 sm:p-6" aria-live="polite" style={{ '--i': 2 } as CSSProperties}>
              <div id="panel-result" role="tabpanel" aria-labelledby="tab-result">
                {submission ? (
                  <SubmissionResult submission={submission} error={pollError} stopped={stopped} onReload={() => void reload()} />
                ) : (
                  <div>
                    <h2 className="flex items-center gap-2 text-lg font-bold text-ink">
                      <Icon name="clipboard" className="h-5 w-5 text-brand" />
                      Kết quả chấm
                    </h2>
                    <div className="mt-3 flex flex-col items-center gap-1 rounded-2xl bg-[#eef5ff] px-4 py-6 text-center">
                      <NoResultArt />
                      <p className="font-semibold text-ink">Chưa có bài nộp</p>
                      <p className="text-sm text-muted">Chưa có bài nộp cho bài này trong phiên hiện tại.</p>
                    </div>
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
