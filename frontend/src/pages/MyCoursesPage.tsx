import { useEffect } from 'react'
import { difficultyNames, formatDateTime, formatScore } from '../lib/format'
import { routeHash, useSession } from '../lib/session'
import { dueText } from '../lib/courses'
import type { AssignmentState, MyCourse, MyCourseDetail } from '../lib/courses'
import { useLoad } from '../lib/useLoad'
import { BoltIcon, Card, DifficultyBadge, EmptyState, ErrorBanner, Icon, Skeleton } from '../components/ui'
import type { IconName } from '../components/ui'
import { Breadcrumb, PageHero } from '../components/PageHero'
import { BooksScene, CapScene } from '../components/scene/illustrations'
import { buttonClass } from '../lib/styles'
import type { CSSProperties } from 'react'

const stateStyle: Record<AssignmentState, { label: string; className: string; icon: IconName; rule: string }> = {
  open: { label: 'Đang mở', className: 'bg-emerald-50 text-emerald-800 ring-emerald-200', icon: 'play', rule: 'Được làm bài và nộp trong thời hạn.' },
  upcoming: { label: 'Chưa mở', className: 'bg-slate-100 text-slate-700 ring-slate-300', icon: 'lock', rule: 'Bài tập chưa đến thời gian mở.' },
  closed: { label: 'Đã hết hạn', className: 'bg-red-50 text-red-800 ring-red-200', icon: 'clock', rule: 'Đã quá hạn; bài nộp mới không tính cho lớp.' },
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
  <div className="space-y-3" role="status" aria-label={label}>
    <Skeleton className="h-24 w-full rounded-3xl" />
    <Skeleton className="h-24 w-full rounded-3xl" />
  </div>
)
const TILE_ICONS: IconName[] = ['code', 'layers', 'cpu', 'server']

export function MyCoursesPage() {
  const { data, error, loading, reload } = useLoad<{ data: MyCourse[] }>('/courses')
  const courses = data?.data ?? []
  return (
    <div className="space-y-6">
      <PageHero
        underline
        title="Lớp của tôi"
        subtitle={
          <>
            <strong className="text-brand-hover">Không gian học tập của bạn.</strong> Các lớp bạn được giảng viên thêm vào; bài làm mở từ lớp sẽ được tính cho lớp đó.
          </>
        }
        art={<BooksScene className="w-full" />}
      />
      {error ? (
        <ErrorBanner message={error} onRetry={reload} />
      ) : loading && !data ? (
        <Loading label="Đang tải danh sách lớp" />
      ) : courses.length === 0 ? (
        <Card className="p-4">
          <EmptyState title="Bạn chưa thuộc lớp nào" art={<BooksScene className="w-64" />}>
            Khi giảng viên thêm bạn vào lớp, lớp sẽ hiện ở đây.
          </EmptyState>
        </Card>
      ) : (
        <ul className="space-y-4">
          {courses.map((c, i) => (
            <li key={c.id} className="reveal" style={{ '--i': i } as CSSProperties}>
              <a href={routeHash({ name: 'myCourse', id: c.id })} className="card card-hover group relative flex flex-col gap-4 overflow-hidden p-4 sm:flex-row sm:items-center sm:gap-6 sm:p-5">
                <span className="absolute inset-y-0 left-0 w-1.5 bg-gradient-to-b from-[#60a5fa] to-[#1d4ed8]" aria-hidden="true" />
                <span className="flex min-w-0 flex-1 items-center gap-4">
                  <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#dbeafe] to-[#bfdbfe] text-brand shadow-inner sm:h-20 sm:w-20" aria-hidden="true">
                    <Icon name={TILE_ICONS[i % TILE_ICONS.length]} className="h-9 w-9" />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-xl font-extrabold text-ink sm:text-2xl">
                      <span className="sr-only">{c.code} —</span> {c.name}
                    </span>
                    <span className="mt-0.5 block text-sm font-semibold text-muted" aria-hidden="true">
                      {c.code}
                    </span>
                    <span className="mt-1 flex items-center gap-1.5 text-sm text-muted">
                      <Icon name="cap" />
                      Giảng viên: <span className="font-semibold text-brand-hover">{c.lecturer.fullName}</span>
                    </span>
                  </span>
                </span>
                <span className="grid gap-2 border-line sm:min-w-60 sm:border-l sm:pl-6">
                  <span className="flex items-center gap-2.5">
                    <Icon name="clipboard" className="h-5 w-5 text-muted" />
                    <span>
                      <span className="block text-xs text-muted">Bài tập được giao</span>
                      <span className="font-extrabold text-brand-hover">
                        {c.openCount}/{c.problemCount} bài đang mở
                      </span>
                    </span>
                  </span>
                  <span className="flex items-center gap-2.5">
                    <Icon name="calendar" className="h-5 w-5 text-muted" />
                    <span>
                      <span className="block text-xs text-muted">Hạn nộp tiếp theo</span>
                      <span className="font-extrabold text-brand-hover">{c.nextDueAt ? formatDateTime(c.nextDueAt) : '—'}</span>
                    </span>
                  </span>
                </span>
                <span className="inline-flex min-h-11 items-center justify-center gap-2 self-stretch rounded-2xl bg-brand-soft px-5 font-bold text-brand-hover transition-colors group-hover:bg-brand group-hover:text-white sm:self-center">
                  Mở lớp
                  <Icon name="arrowRight" />
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function MyCoursePage({ id }: { id: string }) {
  const { titles } = useSession()
  const { data, error, loading, reload } = useLoad<MyCourseDetail>(`/courses/${encodeURIComponent(id)}`)
  useEffect(() => {
    for (const p of data?.problems ?? []) titles.set(p.slug, p.title)
  }, [data, titles])
  const crumbs = <Breadcrumb items={[{ label: <><Icon name="users" />Lớp của tôi</>, href: routeHash({ name: 'myCourses' }) }, { label: data?.code ?? 'Lớp' }]} />
  if (error && !data) {
    return (
      <div className="space-y-3">
        {crumbs}
        <ErrorBanner message={error} onRetry={reload} />
      </div>
    )
  }
  const action = (p: MyCourseDetail['problems'][number]) =>
    p.state === 'open' ? (
      <a href={routeHash({ name: 'problem', slug: p.slug, courseId: id })} className={`${buttonClass('primary', 'sm')} min-h-10 px-4`} aria-label={`Làm bài ${p.title}`}>
        <BoltIcon className="h-4 w-4" />
        Làm bài
      </a>
    ) : p.state === 'closed' ? (
      <a href={routeHash({ name: 'problem', slug: p.slug })} className="text-sm font-semibold text-brand-hover underline" aria-label={`Luyện tập ${p.title} (không tính cho lớp)`}>
        Luyện tập (không tính cho lớp)
      </a>
    ) : (
      <span className="text-muted">—</span>
    )
  return (
    <div className="space-y-5">
      {crumbs}
      <section className="glass reveal relative overflow-hidden rounded-[2rem] p-5 sm:p-7">
        <div className="flex items-center gap-6">
          <CapScene className="hidden w-48 shrink-0 md:block" />
          {data ? (
            <div className="min-w-0">
              <h1 className="hero-title text-2xl sm:text-4xl">
                {data.code} — {data.name}
              </h1>
              <p className="mt-2 flex items-center gap-1.5 text-muted">
                <Icon name="user" />
                Giảng viên: <span className="font-bold text-brand-hover">{data.lecturer.fullName}</span>
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <span className="chip">
                  <Icon name="users" className="h-4 w-4 text-brand" />
                  Mã lớp: <strong className="text-brand-hover">{data.code}</strong>
                </span>
                <span className="chip">
                  <Icon name="clipboard" className="h-4 w-4 text-brand" />
                  {data.problems.length} bài được giao
                </span>
              </div>
              {data.description && <p className="mt-3 text-ink">{data.description}</p>}
            </div>
          ) : (
            <Skeleton className="h-16 w-1/2" />
          )}
        </div>
      </section>
      <Card className="reveal p-3 sm:p-6">
        <h2 className="mb-4 flex items-center gap-2 text-xl font-extrabold text-ink">
          <Icon name="clipboard" className="h-6 w-6 text-brand" />
          Bài được giao
        </h2>
        {loading && !data ? (
          <Loading label="Đang tải bài được giao" />
        ) : !data || data.problems.length === 0 ? (
          <EmptyState title="Lớp chưa có bài nào được giao" />
        ) : (
          <>
            {/* One list for every width: a table-like grid from 1024px, stacked cards below. */}
            <div className="hidden grid-cols-[2rem_minmax(9rem,1.4fr)_7rem_minmax(12rem,1.6fr)_minmax(10rem,1.2fr)_6rem_6rem_9rem] gap-3 rounded-t-2xl bg-[#e6f0fd] px-4 py-2.5 text-sm font-bold text-ink lg:grid" aria-hidden="true">
              <span>#</span>
              <span>Bài tập</span>
              <span>Độ khó</span>
              <span>Trạng thái</span>
              <span>Hạn nộp</span>
              <span className="text-right">Điểm cao nhất</span>
              <span className="text-right">Số lần nộp</span>
              <span />
            </div>
            <ul className="space-y-3 lg:space-y-0" aria-label={`Bài được giao của lớp ${data.code}`}>
              {data.problems.map((p, i) => (
                <li
                  key={p.problemId}
                  className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-line bg-white p-4 lg:grid lg:grid-cols-[2rem_minmax(9rem,1.4fr)_7rem_minmax(12rem,1.6fr)_minmax(10rem,1.2fr)_6rem_6rem_9rem] lg:rounded-none lg:border-x-0 lg:border-t-0 lg:px-4 lg:py-3"
                >
                  <span className="text-muted tabular-nums max-lg:hidden">{i + 1}</span>
                  <span className="font-bold text-brand-hover max-lg:mr-auto max-lg:w-full">{p.title}</span>
                  <span>
                    <DifficultyBadge difficulty={p.difficulty} label={difficultyNames[p.difficulty] ?? p.difficulty} />
                  </span>
                  <span>
                    <AssignmentBadge state={p.state} />
                    <span className="mt-1 block text-xs text-muted max-lg:hidden">{stateStyle[p.state].rule}</span>
                  </span>
                  <span className="flex items-center gap-1.5 text-sm max-lg:w-full max-lg:text-muted">
                    <Icon name="calendar" className="h-4 w-4 shrink-0 text-muted" />
                    {dueText(p)}
                  </span>
                  <span className="font-extrabold tabular-nums lg:text-right lg:text-lg">
                    {p.submissions > 0 && (
                      <>
                        {p.solved && <Icon name="check" className="mr-1 inline h-4 w-4 text-emerald-700" />}
                        <span className="text-sm font-semibold lg:hidden">Điểm cao nhất: </span>
                        {formatScore(p.bestScore)}
                      </>
                    )}
                    {p.submissions === 0 && <span className="text-muted max-lg:hidden">—</span>}
                  </span>
                  <span className="text-sm tabular-nums max-lg:mr-auto lg:text-right">{p.submissions === 0 ? <span className="text-muted">Chưa nộp</span> : `${p.submissions} lần nộp`}</span>
                  <span className="lg:text-right">{action(p)}</span>
                </li>
              ))}
            </ul>
            <div className="mt-5 flex flex-col gap-2 rounded-2xl bg-[#eef5ff] p-4 text-sm text-ink sm:flex-row sm:items-center sm:gap-4">
              <span className="flex items-center gap-2 font-bold text-brand-hover">
                <Icon name="info" className="h-5 w-5" />
                Quy định lớp học
              </span>
              <span>Chỉ bài đang trong thời gian mở mới nhận bài nộp cho lớp; bài chưa tới giờ mở chưa làm được, bài quá hạn chỉ còn luyện tập ngoài lớp.</span>
            </div>
          </>
        )}
        {error && data && <ErrorBanner message={error} onRetry={reload} />}
      </Card>
    </div>
  )
}
