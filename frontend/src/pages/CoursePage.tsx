import { useState } from 'react'
import type { FormEvent } from 'react'
import type { Page, Problem } from '../lib/judge-api'
import { useAction, useLoad } from '../lib/useLoad'
import { difficultyNames, formatDateTime, formatMs, formatScore } from '../lib/format'
import { routeHash, useSession } from '../lib/session'
import type { CourseTab } from '../lib/session'
import { Tabs } from '../components/Tabs'
import { Button, Card, ConfirmButton, ConfirmDialog, DifficultyBadge, EmptyState, ErrorBanner, Icon, Pagination, Skeleton, StatusBadge, TextArea, TextField } from '../components/ui'
import { Breadcrumb } from '../components/PageHero'
import { CapScene, FolderScene } from '../components/scene/illustrations'
import type { Course } from './TeachPage'

interface Student { id: string; email: string; fullName: string; studentCode: string | null; joinedAt: string }
interface Assigned { problemId: string; slug: string; title: string; difficulty: string; opensAt: string | null; dueAt: string | null }
interface AddResult { added: string[]; alreadyMember: string[]; inactive: string[]; notFound: string[] }
interface CourseSubmission {
  id: string
  problemSlug: string
  status: string
  score: number | null
  maxTimeMs: number | null
  createdAt?: string
  student: { id: string; email: string; fullName: string; studentCode: string | null }
}
interface Stats {
  memberCount: number
  problemCount: number
  problems: { problemId: string; slug: string; title: string; attempted: number; solved: number; submissions: number; avgBestScore: number | null }[]
  students: { userId: string; email: string; fullName: string; studentCode: string | null; attempted: number; solved: number; progress: number; averageScore: number }[]
  scoreDistribution: { from: number; to: number; count: number }[]
}

const th = ''
const td = ''
const Loading = ({ label }: { label: string }) => (
  <div className="space-y-2" role="status" aria-label={label}>
    <Skeleton className="h-10 w-full" />
    <Skeleton className="h-10 w-full" />
  </div>
)

/** `onChanged` lets the page header re-read the member/problem counts after a change. */
function StudentsTab({ id, onChanged }: { id: string; onChanged: () => void }) {
  const { api } = useSession()
  const list = useLoad<{ data: Student[] }>(`/lecturer/courses/${id}/students`)
  const add = useAction()
  const remove = useAction()
  const [text, setText] = useState('')
  const [result, setResult] = useState<AddResult | null>(null)
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const ok = await add.run(async () => setResult(await api<AddResult>(`/lecturer/courses/${id}/students`, undefined, { csv: text })))
    if (ok) {
      setText('')
      list.reload()
      onChanged()
    }
  }
  const students = list.data?.data ?? []
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[2fr_3fr] [&>*]:min-w-0">
      <Card className="reveal p-4 sm:p-6">
        <h2 className="flex items-center gap-2 text-xl font-extrabold text-ink">
          <Icon name="userPlus" className="h-6 w-6 text-brand" />
          Thêm sinh viên
        </h2>
        <form className="mt-3 space-y-3" onSubmit={(e) => void submit(e)}>
          <TextArea label="Danh sách sinh viên" value={text} onChange={(e) => setText(e.target.value)} maxLength={200000} hint="Mỗi dòng một sinh viên: email hoặc mã sinh viên, có thể dán nguyên file CSV. Sinh viên cần có tài khoản trước." />
          {add.error && <ErrorBanner message={add.error} />}
          <Button type="submit" className="w-full" busy={add.busy} disabled={!text.trim()}>
            {!add.busy && <Icon name="userPlus" className="h-5 w-5" />}
            Thêm vào lớp
          </Button>
        </form>
        {result && (
          <div className="mt-3 rounded-xl border border-line bg-cloud p-3 text-sm" role="status">
            <p>Đã thêm {result.added.length} · đã có trong lớp {result.alreadyMember.length} · tài khoản bị khoá {result.inactive.length} · không tìm thấy {result.notFound.length}</p>
            {result.inactive.length > 0 && <p className="mt-1 break-words text-muted">Tài khoản đang bị khoá, chưa thêm được: {result.inactive.join(', ')}</p>}
            {result.notFound.length > 0 && <p className="mt-1 break-words text-muted">Không tìm thấy: {result.notFound.join(', ')}</p>}
          </div>
        )}
      </Card>
      <Card className="reveal p-3 sm:p-6">
        <h2 className="mb-4 flex items-center gap-2 text-xl font-extrabold text-ink">
          <Icon name="users" className="h-6 w-6 text-brand" />
          Sinh viên trong lớp ({students.length})
        </h2>
        {remove.error && <ErrorBanner message={remove.error} />}
        {list.error ? (
          <ErrorBanner message={list.error} onRetry={list.reload} />
        ) : list.loading && !list.data ? (
          <Loading label="Đang tải danh sách sinh viên" />
        ) : students.length === 0 ? (
          <EmptyState title="Lớp chưa có sinh viên" />
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-line">
            <table className="data-table">
              <thead>
                <tr><th className={th}>Họ tên</th><th className={th}>Email</th><th className={th}>Mã SV</th><th className={th}><span className="sr-only">Thao tác</span></th></tr>
              </thead>
              <tbody className="divide-y divide-line">
                {students.map((s) => (
                  <tr key={s.id}>
                    <td className={td}>
                      <span className="flex items-center gap-2.5 whitespace-nowrap font-semibold">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand" aria-hidden="true">
                          <Icon name="user" />
                        </span>
                        {s.fullName}
                      </span>
                    </td>
                    <td className={td}>{s.email}</td>
                    <td className={td}>{s.studentCode ?? '—'}</td>
                    <td className={`${td} text-right`}>
                      <ConfirmButton tone="danger" icon="x" short="Xoá" label={`Xoá ${s.fullName}`} confirmLabel="Xác nhận xoá" busy={remove.busy} onConfirm={() => void remove.run(() => api(`/lecturer/courses/${id}/students/${s.id}`, undefined, undefined, 'DELETE')).then((ok) => { if (ok) { list.reload(); onChanged() } })} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  )
}

/** `datetime-local` value (browser local time) to an ISO instant, or null when empty. */
const toIso = (value: string) => (value ? new Date(value).toISOString() : null)

function ProblemsTab({ id, onChanged }: { id: string; onChanged: () => void }) {
  const { api } = useSession()
  const assigned = useLoad<{ data: Assigned[] }>(`/lecturer/courses/${id}/problems`)
  const catalog = useLoad<Page<Problem>>('/problems?pageSize=100')
  const assign = useAction()
  const unassign = useAction()
  const [problemId, setProblemId] = useState('')
  const [opensAt, setOpensAt] = useState('')
  const [dueAt, setDueAt] = useState('')
  const rows = assigned.data?.data ?? []
  const available = (catalog.data?.data ?? []).filter((p) => !rows.some((r) => r.problemId === p.id))
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const ok = await assign.run(() => api(`/lecturer/courses/${id}/problems/${problemId}`, undefined, { opensAt: toIso(opensAt), dueAt: toIso(dueAt) }, 'PUT'))
    if (ok) {
      setProblemId('')
      setOpensAt('')
      setDueAt('')
      assigned.reload()
      onChanged()
    }
  }
  const selectId = 'assign-problem'
  return (
    <div className="space-y-5">
      <Card className="reveal p-4 sm:p-6">
        <h2 className="flex items-center gap-2 text-xl font-extrabold text-ink">
          <Icon name="clipboard" className="h-6 w-6 text-brand" />
          Giao bài cho lớp
        </h2>
        <p className="text-sm text-muted">Chọn bài tập và thời gian làm bài cho cả lớp. Để trống thời gian nếu không giới hạn.</p>
        <form className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_auto]" onSubmit={(e) => void submit(e)}>
          <div className="sm:col-span-2 lg:col-span-1">
            <label htmlFor={selectId} className="mb-1.5 block text-sm font-semibold text-ink">Bài tập</label>
            <select id={selectId} className="field" value={problemId} onChange={(e) => setProblemId(e.target.value)}>
              <option value="">— Chọn bài tập —</option>
              {available.map((p) => (
                <option key={p.id} value={p.id}>{p.title} ({difficultyNames[p.difficulty] ?? p.difficulty})</option>
              ))}
            </select>
          </div>
          <TextField label="Mở từ (không bắt buộc)" type="datetime-local" value={opensAt} onChange={(e) => setOpensAt(e.target.value)} />
          <TextField label="Hạn nộp (không bắt buộc)" type="datetime-local" value={dueAt} onChange={(e) => setDueAt(e.target.value)} />
          <div className="flex items-end">
            <Button type="submit" className="w-full" busy={assign.busy} disabled={!problemId}>
              {!assign.busy && <Icon name="send" />}
              Giao bài
            </Button>
          </div>
          {assign.error && <div className="sm:col-span-2 lg:col-span-4"><ErrorBanner message={assign.error} /></div>}
          {catalog.error && <div className="sm:col-span-2 lg:col-span-4"><ErrorBanner message={catalog.error} onRetry={catalog.reload} /></div>}
        </form>
      </Card>
      <Card className="reveal p-3 sm:p-6">
        <h2 className="mb-4 flex items-center gap-2 text-xl font-extrabold text-ink">
          <Icon name="layers" className="h-6 w-6 text-brand" />
          Bài đã giao ({rows.length})
        </h2>
        {unassign.error && <ErrorBanner message={unassign.error} />}
        {assigned.error ? (
          <ErrorBanner message={assigned.error} onRetry={assigned.reload} />
        ) : assigned.loading && !assigned.data ? (
          <Loading label="Đang tải bài đã giao" />
        ) : rows.length === 0 ? (
          <EmptyState title="Chưa giao bài nào" />
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-line">
            <table className="data-table">
              <thead>
                <tr><th className={th}>Bài tập</th><th className={th}>Độ khó</th><th className={th}>Mở từ</th><th className={th}>Hạn nộp</th><th className={th}><span className="sr-only">Thao tác</span></th></tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((r) => (
                  <tr key={r.problemId}>
                    <td className={td}>
                      <span className="flex items-center gap-2 font-bold text-brand-hover">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-brand" aria-hidden="true">
                          <Icon name="code" />
                        </span>
                        {r.title}
                      </span>
                    </td>
                    <td className={td}><DifficultyBadge difficulty={r.difficulty} label={difficultyNames[r.difficulty] ?? r.difficulty} /></td>
                    <td className={td}>{r.opensAt ? formatDateTime(r.opensAt) : '—'}</td>
                    <td className={td}>{r.dueAt ? formatDateTime(r.dueAt) : 'Không giới hạn'}</td>
                    <td className={`${td} text-right`}>
                      <ConfirmButton tone="danger" icon="trash" short="Gỡ" label={`Gỡ ${r.title}`} confirmLabel="Xác nhận gỡ" busy={unassign.busy} onConfirm={() => void unassign.run(() => api(`/lecturer/courses/${id}/problems/${r.problemId}`, undefined, undefined, 'DELETE')).then((ok) => { if (ok) { assigned.reload(); onChanged() } })} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  )
}

const PAGE_SIZE = 20
function SubmissionsTab({ id }: { id: string }) {
  const [page, setPage] = useState(1)
  const { data, error, loading, reload } = useLoad<Page<CourseSubmission>>(`/lecturer/courses/${id}/submissions?page=${page}&pageSize=${PAGE_SIZE}`)
  const rows = data?.data ?? []
  return (
    <Card className="reveal space-y-4 p-3 sm:p-6">
      <h2 className="text-xl font-extrabold text-ink">Bài nộp của lớp{data ? ` (${data.meta.total})` : ''}</h2>
      {error ? (
        <ErrorBanner message={error} onRetry={reload} />
      ) : loading && !data ? (
        <Loading label="Đang tải bài nộp" />
      ) : rows.length === 0 ? (
        <EmptyState title="Chưa có bài nộp nào">Bài nộp gắn với lớp sẽ hiện ở đây.</EmptyState>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-line">
          <table className="data-table">
            <thead>
              <tr><th className={th}>Sinh viên</th><th className={th}>Bài</th><th className={th}>Kết quả</th><th className={th}>Điểm</th><th className={th}>Thời gian</th><th className={th}>Nộp lúc</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((s) => (
                <tr key={s.id}>
                  <td className={td}>{s.student.fullName}<span className="block text-xs text-muted">{s.student.studentCode ?? s.student.email}</span></td>
                  <td className={td}>{s.problemSlug}</td>
                  <td className={td}><StatusBadge status={s.status} /></td>
                  <td className={td}>{formatScore(s.score)}</td>
                  <td className={td}>{formatMs(s.maxTimeMs)}</td>
                  <td className={td}>{formatDateTime(s.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && <Pagination page={page} pageSize={PAGE_SIZE} total={data.meta.total} onPage={setPage} disabled={loading} label="Phân trang bài nộp" />}
    </Card>
  )
}

function StatsTab({ id }: { id: string }) {
  const { data, error, loading, reload } = useLoad<Stats>(`/lecturer/courses/${id}/stats`)
  if (error) return <ErrorBanner message={error} onRetry={reload} />
  if (loading && !data) return <Loading label="Đang tải thống kê" />
  if (!data) return null
  const max = Math.max(1, ...data.scoreDistribution.map((b) => b.count))
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-3">
        {[
          { label: 'Sinh viên', value: data.memberCount, icon: 'users' as const },
          { label: 'Bài được giao', value: data.problemCount, icon: 'clipboard' as const },
          { label: 'Lượt nộp', value: data.problems.reduce((n, p) => n + p.submissions, 0), icon: 'send' as const },
        ].map((x) => (
          <div key={x.label} className="card flex items-center gap-3 p-4">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-soft text-brand" aria-hidden="true">
              <Icon name={x.icon} className="h-6 w-6" />
            </span>
            <span>
              <span className="block text-sm text-muted">{x.label}</span>
              <span className="text-2xl font-extrabold text-ink tabular-nums">{x.value}</span>
            </span>
          </div>
        ))}
      </div>
      <p className="text-sky-ink">Điểm của mỗi bài là điểm cao nhất trong các lần nộp.</p>
      <Card className="reveal p-3 sm:p-6">
        <h2 className="mb-4 text-xl font-extrabold text-ink">Phân bố điểm (điểm cao nhất theo sinh viên và bài)</h2>
        <ul className="space-y-1.5">
          {data.scoreDistribution.map((b) => (
            <li key={b.from} className="flex items-center gap-3 text-sm">
              <span className="w-20 shrink-0 text-muted">{b.from}–{b.to}</span>
              <span className="h-5 flex-1 overflow-hidden rounded-full bg-[#e6f0fd]" aria-hidden="true"><span className="block h-5 rounded-full bg-gradient-to-r from-[#60a5fa] to-[#1d4ed8] transition-[width] duration-500" style={{ width: `${(b.count / max) * 100}%` }} /></span>
              <span className="w-10 text-right font-semibold">{b.count}</span>
            </li>
          ))}
        </ul>
      </Card>
      <Card className="reveal p-3 sm:p-6">
        <h2 className="mb-4 text-xl font-extrabold text-ink">Theo bài</h2>
        <div className="overflow-x-auto rounded-2xl border border-line">
          <table className="data-table">
            <thead><tr><th className={th}>Bài</th><th className={th}>Đã thử</th><th className={th}>Đã đạt</th><th className={th}>Lượt nộp</th><th className={th}>Điểm TB (cao nhất)</th></tr></thead>
            <tbody className="divide-y divide-line">
              {data.problems.map((p) => (
                <tr key={p.problemId}><td className={td}>{p.title}</td><td className={td}>{p.attempted}</td><td className={td}>{p.solved}</td><td className={td}>{p.submissions}</td><td className={td}>{p.avgBestScore === null ? '—' : formatScore(p.avgBestScore)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <Card className="reveal p-3 sm:p-6">
        <h2 className="mb-4 text-xl font-extrabold text-ink">Theo sinh viên</h2>
        <div className="overflow-x-auto rounded-2xl border border-line">
          <table className="data-table">
            <thead><tr><th className={th}>Sinh viên</th><th className={th}>Đã thử</th><th className={th}>Đã đạt</th><th className={th}>Tiến độ</th><th className={th}>Điểm TB</th></tr></thead>
            <tbody className="divide-y divide-line">
              {data.students.map((s) => (
                <tr key={s.userId}><td className={td}>{s.fullName}<span className="block text-xs text-muted">{s.studentCode ?? s.email}</span></td><td className={td}>{s.attempted}</td><td className={td}>{s.solved}</td><td className={td}>{s.progress}%</td><td className={td}>{formatScore(s.averageScore)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  )
}

export function CoursePage({ id, tab }: { id: string; tab: CourseTab }) {
  const { api } = useSession()
  const course = useLoad<Course>(`/lecturer/courses/${id}`)
  const archive = useAction()
  const [confirming, setConfirming] = useState(false)
  if (course.error && !course.data) {
    return (
      <div className="space-y-3">
        <ErrorBanner message={course.error} onRetry={course.reload} />
        <a href={routeHash({ name: 'teach' })} className="btn-link">Quay lại danh sách lớp</a>
      </div>
    )
  }
  const c = course.data
  const items = [
    { id: 'students', label: 'Sinh viên', icon: 'users' },
    { id: 'problems', label: 'Bài được giao', icon: 'clipboard' },
    { id: 'submissions', label: 'Bài nộp', icon: 'code' },
    { id: 'stats', label: 'Thống kê', icon: 'chart' },
  ] as const
  const setArchived = (isArchived: boolean) =>
    void archive.run(() => api(`/lecturer/courses/${id}`, undefined, { isArchived }, 'PATCH')).then((ok) => {
      setConfirming(false)
      if (ok) course.reload()
    })
  return (
    <div className="space-y-5">
      <Breadcrumb items={[{ label: <><Icon name="cap" />Lớp học</>, href: routeHash({ name: 'teach' }) }, { label: c?.code ?? 'Lớp' }]} />
      <section className="glass reveal relative overflow-hidden rounded-[2rem] p-5 sm:p-7">
        <div className="flex flex-wrap items-center gap-6">
          {tab === 'problems' ? <FolderScene className="hidden w-52 shrink-0 md:block" /> : <CapScene className="hidden w-44 shrink-0 md:block" />}
          {c ? (
            <div className="min-w-[15rem] flex-1">
              <h1 className="hero-title text-2xl sm:text-4xl">{c.code} — {c.name}</h1>
              <p className="mt-2 flex items-center gap-1.5 text-muted">
                <Icon name="users" />
                <span>{c.memberCount} sinh viên · {c.problemCount} bài{c.isArchived ? ' · Đã lưu trữ' : ''}</span>
              </p>
              {c.description && <p className="mt-1 text-ink">{c.description}</p>}
            </div>
          ) : (
            <Skeleton className="h-12 flex-1" />
          )}
          {c && (
            <Button variant="secondary" busy={archive.busy} onClick={() => (c.isArchived ? setArchived(false) : setConfirming(true))}>
              <Icon name="archive" />
              {c.isArchived ? 'Mở lại lớp' : 'Lưu trữ lớp'}
            </Button>
          )}
        </div>
      </section>
      <ConfirmDialog
        open={confirming}
        title="Lưu trữ lớp này?"
        confirmLabel="Xác nhận lưu trữ"
        busy={archive.busy}
        onCancel={() => setConfirming(false)}
        onConfirm={() => setArchived(true)}
      >
        Lớp {c?.code} sẽ ẩn khỏi "Lớp của tôi" của sinh viên và không nhận bài nộp mới cho lớp. Dữ liệu bài nộp vẫn được giữ; bạn có thể mở lại lớp bất cứ lúc nào.
      </ConfirmDialog>
      {archive.error && <ErrorBanner message={archive.error} />}
      <Tabs label="Quản lý lớp" current={tab} items={items.map((t) => ({ ...t, route: { name: 'course', id, tab: t.id } }))} />
      {tab === 'students' && <StudentsTab id={id} onChanged={course.reload} />}
      {tab === 'problems' && <ProblemsTab id={id} onChanged={course.reload} />}
      {tab === 'submissions' && <SubmissionsTab id={id} />}
      {tab === 'stats' && <StatsTab id={id} />}
    </div>
  )
}
