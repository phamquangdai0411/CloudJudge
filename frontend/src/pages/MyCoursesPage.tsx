import { useEffect } from 'react'
import { difficultyNames, formatDateTime, formatScore } from '../lib/format'
import { routeHash, useSession } from '../lib/session'
import { dueText } from '../lib/courses'
import type { AssignmentState, MyCourse, MyCourseDetail } from '../lib/courses'
import { useLoad } from '../lib/useLoad'
import { BoltIcon, Card, DifficultyBadge, EmptyState, ErrorBanner, Icon, Skeleton } from '../components/ui'

const stateStyle: Record<AssignmentState, { label: string; className: string; icon: 'check' | 'clock' | 'x' }> = {
  open: { label: 'Đang mở', className: 'bg-emerald-50 text-emerald-800 ring-emerald-200', icon: 'check' },
  upcoming: { label: 'Chưa mở', className: 'bg-amber-50 text-amber-900 ring-amber-200', icon: 'clock' },
  closed: { label: 'Đã hết hạn', className: 'bg-slate-100 text-slate-700 ring-slate-300', icon: 'x' },
}

export function AssignmentBadge({ state }: { state: AssignmentState }) {
  const s = stateStyle[state]
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-sm font-semibold ring-1 ring-inset ${s.className}`}>
      <Icon name={s.icon} className="h-3.5 w-3.5" />
      {s.label}
    </span>
  )
}

const Loading = ({ label }: { label: string }) => (
  <div className="space-y-2" role="status" aria-label={label}>
    <Skeleton className="h-14 w-full" />
    <Skeleton className="h-14 w-full" />
  </div>
)

export function MyCoursesPage() {
  const { data, error, loading, reload } = useLoad<{ data: MyCourse[] }>('/courses')
  const courses = data?.data ?? []
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-ink">Lớp của tôi</h1>
        <p className="text-muted">Các lớp bạn được giảng viên thêm vào. Bài làm mở từ lớp sẽ được tính cho lớp đó.</p>
      </div>
      <Card className="p-3 sm:p-5">
        {error ? (
          <ErrorBanner message={error} onRetry={reload} />
        ) : loading && !data ? (
          <Loading label="Đang tải danh sách lớp" />
        ) : courses.length === 0 ? (
          <EmptyState title="Bạn chưa thuộc lớp nào">Khi giảng viên thêm bạn vào lớp, lớp sẽ hiện ở đây.</EmptyState>
        ) : (
          <ul className="divide-y divide-line">
            {courses.map((c) => (
              <li key={c.id}>
                <a href={routeHash({ name: 'myCourse', id: c.id })} className="flex items-center gap-3 rounded-xl px-2 py-3 hover:bg-cloud">
                  <span className="min-w-0 flex-1 sm:flex sm:items-center sm:gap-4">
                    <span className="block min-w-0 sm:flex-1">
                      <span className="block font-bold text-ink">
                        {c.code} — {c.name}
                      </span>
                      <span className="block text-sm text-muted">Giảng viên: {c.lecturer.fullName}</span>
                    </span>
                    <span className="mt-1 block text-sm text-ink sm:mt-0 sm:text-right">
                      {c.openCount}/{c.problemCount} bài đang mở
                      {c.nextDueAt && <span className="block text-muted">Hạn gần nhất {formatDateTime(c.nextDueAt)}</span>}
                    </span>
                  </span>
                  <Icon name="chevronRight" className="h-4 w-4 shrink-0 text-brand" />
                </a>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}

export function MyCoursePage({ id }: { id: string }) {
  const { titles } = useSession()
  const { data, error, loading, reload } = useLoad<MyCourseDetail>(`/courses/${encodeURIComponent(id)}`)
  useEffect(() => {
    for (const p of data?.problems ?? []) titles.set(p.slug, p.title)
  }, [data, titles])
  const back = (
    <a href={routeHash({ name: 'myCourses' })} className="btn-link">
      ← Lớp của tôi
    </a>
  )
  if (error && !data) {
    return (
      <div className="space-y-3">
        {back}
        <ErrorBanner message={error} onRetry={reload} />
      </div>
    )
  }
  return (
    <div className="space-y-5">
      {back}
      {data ? (
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-ink">
            {data.code} — {data.name}
          </h1>
          <p className="text-muted">
            Giảng viên: {data.lecturer.fullName} · {data.problems.length} bài được giao
          </p>
          {data.description && <p className="mt-1 text-ink">{data.description}</p>}
        </div>
      ) : (
        <Skeleton className="h-10 w-1/2" />
      )}
      <Card className="p-3 sm:p-5">
        <h2 className="mb-3 text-lg font-bold text-ink">Bài được giao</h2>
        {loading && !data ? (
          <Loading label="Đang tải bài được giao" />
        ) : !data || data.problems.length === 0 ? (
          <EmptyState title="Lớp chưa có bài nào được giao" />
        ) : (
          <ul className="divide-y divide-line">
            {data.problems.map((p) => (
              <li key={p.problemId} className="flex flex-col gap-3 px-2 py-3 sm:flex-row sm:items-center sm:gap-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {p.state === 'open' ? (
                      <a href={routeHash({ name: 'problem', slug: p.slug, courseId: data.id })} className="font-bold text-ink hover:text-brand">
                        {p.title}
                      </a>
                    ) : (
                      <span className="font-bold text-ink">{p.title}</span>
                    )}
                    <DifficultyBadge difficulty={p.difficulty} label={difficultyNames[p.difficulty] ?? p.difficulty} />
                    <AssignmentBadge state={p.state} />
                  </div>
                  <p className="mt-0.5 text-sm text-muted">{dueText(p)}</p>
                </div>
                <div className="flex items-center justify-between gap-3 sm:justify-end">
                  <div className="text-sm text-ink sm:text-right">
                    {p.submissions === 0 ? (
                      <span className="text-muted">Chưa nộp</span>
                    ) : (
                      <>
                        <span className="font-semibold">
                          {p.solved && <Icon name="check" className="mr-1 inline h-4 w-4 text-emerald-700" />}
                          Điểm cao nhất: {formatScore(p.bestScore)}
                        </span>
                        <span className="block text-muted">{p.submissions} lần nộp</span>
                      </>
                    )}
                  </div>
                  {p.state === 'open' ? (
                    <a href={routeHash({ name: 'problem', slug: p.slug, courseId: data.id })} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-brand px-4 font-semibold text-white shadow-soft hover:bg-brand-hover" aria-label={`Làm bài ${p.title}`}>
                      <BoltIcon className="h-4 w-4" />
                      Làm bài
                    </a>
                  ) : p.state === 'closed' ? (
                    <a href={routeHash({ name: 'problem', slug: p.slug })} className="text-sm font-semibold text-brand-hover underline" aria-label={`Luyện tập ${p.title} (không tính cho lớp)`}>
                      Luyện tập (không tính cho lớp)
                    </a>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
        {error && data && <ErrorBanner message={error} onRetry={reload} />}
      </Card>
    </div>
  )
}
