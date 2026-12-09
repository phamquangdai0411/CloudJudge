import { useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import type { Page } from '../lib/judge-api'
import { useAction, useLoad } from '../lib/useLoad'
import { formatDateTime, formatMs } from '../lib/format'
import { useSession } from '../lib/session'
import type { AdminTab } from '../lib/session'
import { Tabs } from '../components/Tabs'
import { PageHero } from '../components/PageHero'
import { PedestalScene } from '../components/scene/illustrations'
import { OpsTab } from './OpsTab'
import { Button, Card, ConfirmButton, EmptyState, ErrorBanner, Icon, Pagination, Skeleton, StatusBadge, TextField } from '../components/ui'

interface SystemInfo {
  windows: { period: string; submissions: number; finished: number; avgQueueWaitMs: number | null; p95QueueWaitMs: number | null; avgGradingMs: number | null }[]
  statusLast24h: Record<string, number>
  outbox: { unpublished: number; oldestUnpublishedSeconds: number | null }
  users: Record<string, number>
  measuredAt: string
}
interface QueueInfo {
  pending: number
  dead: number
  results: number
  inflight: number
  processing: { workerId: string; length: number }[]
  resultsProcessing: { backendId: string; length: number }[]
  measuredAt: string
}
interface WorkerInfo { workerId: string; alive: boolean; holdingJobs: number; graded24h: number; lastFinishedAt: string | null; avgGradingMs: number | null }
interface DeadInfo { total: number; data: { index: number; jobId: string | null; submissionId: string | null; attempt: number | null; valid: boolean }[] }
interface RequeueResult { requeued: { submissionId: string; attempt: number }[]; skipped: { index: number; jobId: string | null; reason: string }[] }
interface UserRow { id: string; email: string; fullName: string; studentCode?: string | null; role: string; isActive: boolean; lastLoginAt: string | null }

const th = ''
const td = ''
const roleNames: Record<string, string> = { student: 'Sinh viên', lecturer: 'Giảng viên', admin: 'Quản trị viên' }
const ROLES = ['student', 'lecturer', 'admin'] as const
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const Loading = ({ label }: { label: string }) => (
  <div className="space-y-2" role="status" aria-label={label}>
    <Skeleton className="h-10 w-full" />
    <Skeleton className="h-10 w-full" />
  </div>
)
function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="card p-4">
      <dt className="text-sm font-semibold text-muted">{label}</dt>
      <dd className="mt-1 text-3xl font-extrabold text-ink tabular-nums">{value}</dd>
    </div>
  )
}
function Refresh({ onClick, at }: { onClick: () => void; at?: string }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button variant="secondary" size="sm" onClick={onClick}>
        <Icon name="refresh" />
        Làm mới
      </Button>
      {at && <span className="text-sm text-muted">Đo lúc {formatDateTime(at)}</span>}
    </div>
  )
}

function SystemTab() {
  const { data, error, loading, reload } = useLoad<SystemInfo>('/admin/system')
  if (error) return <ErrorBanner message={error} onRetry={reload} />
  if (loading && !data) return <Loading label="Đang tải số liệu hệ thống" />
  if (!data) return null
  const oldest = data.outbox.oldestUnpublishedSeconds
  return (
    <div className="space-y-5">
      <Refresh onClick={reload} at={data.measuredAt} />
      <Card className="reveal p-3 sm:p-6">
        <h2 className="mb-4 text-xl font-extrabold text-ink">Bài nộp theo cửa sổ thời gian</h2>
        {data.windows.length === 0 ? (
          <p className="text-muted">Chưa có bài nộp nào trong 24 giờ qua.</p>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-line">
            <table className="data-table">
              <thead><tr><th className={th}>Khoảng</th><th className={th}>Bài nộp</th><th className={th}>Đã chấm xong</th><th className={th}>Chờ TB</th><th className={th}>Chờ p95</th><th className={th}>Chấm TB</th></tr></thead>
              <tbody className="divide-y divide-line">
                {data.windows.map((w) => (
                  <tr key={w.period}><td className={td}>{w.period === '1h' ? '1 giờ qua' : '24 giờ qua'}</td><td className={td}>{w.submissions}</td><td className={td}>{w.finished}</td><td className={td}>{formatMs(w.avgQueueWaitMs)}</td><td className={td}>{formatMs(w.p95QueueWaitMs)}</td><td className={td}>{formatMs(w.avgGradingMs)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <Card className="reveal p-3 sm:p-6">
        <h2 className="mb-4 text-xl font-extrabold text-ink">Kết quả trong 24 giờ qua</h2>
        {Object.keys(data.statusLast24h).length === 0 ? (
          <p className="text-muted">Chưa có dữ liệu.</p>
        ) : (
          <ul className="flex flex-wrap gap-3">
            {Object.entries(data.statusLast24h).map(([status, count]) => (
              <li key={status} className="flex items-center gap-2"><StatusBadge status={status} /><span className="font-semibold">{count}</span></li>
            ))}
          </ul>
        )}
      </Card>
      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Sự kiện outbox chưa phát" value={data.outbox.unpublished} />
        <Stat label="Sự kiện outbox cũ nhất (giây)" value={oldest === null ? '—' : oldest} />
        {Object.entries(data.users).map(([role, count]) => (
          <Stat key={role} label={roleNames[role] ?? role} value={count} />
        ))}
      </dl>
      <p className="text-sm text-muted">Tài nguyên cụm (CPU, RAM, Pod, Worker) xem ở tab Vận hành trực tiếp.</p>
    </div>
  )
}

function QueueTab() {
  const { data, error, loading, reload } = useLoad<QueueInfo>('/admin/queue')
  if (error) return <ErrorBanner message={error} onRetry={reload} />
  if (loading && !data) return <Loading label="Đang tải hàng đợi" />
  if (!data) return null
  return (
    <div className="space-y-5">
      <Refresh onClick={reload} at={data.measuredAt} />
      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Đang chờ (pending)" value={data.pending} />
        <Stat label="Đang xử lý (inflight)" value={data.inflight} />
        <Stat label="Kết quả chờ nhận (results)" value={data.results} />
        <Stat label="Job lỗi (dead)" value={data.dead} />
      </dl>
      <Card className="reveal p-3 sm:p-6">
        <h2 className="mb-4 text-xl font-extrabold text-ink">Job Worker đang giữ</h2>
        {data.processing.length === 0 ? <p className="text-muted">Không có Worker nào đang giữ job.</p> : (
          <ul className="divide-y divide-line">{data.processing.map((p) => <li key={p.workerId} className="flex justify-between py-2"><span className="break-all">{p.workerId}</span><span className="font-semibold">{p.length}</span></li>)}</ul>
        )}
      </Card>
      <Card className="reveal p-3 sm:p-6">
        <h2 className="mb-4 text-xl font-extrabold text-ink">Kết quả Backend đang xử lý</h2>
        {data.resultsProcessing.length === 0 ? <p className="text-muted">Không có.</p> : (
          <ul className="divide-y divide-line">{data.resultsProcessing.map((p) => <li key={p.backendId} className="flex justify-between py-2"><span className="break-all">{p.backendId}</span><span className="font-semibold">{p.length}</span></li>)}</ul>
        )}
      </Card>
    </div>
  )
}

function WorkersTab() {
  const { data, error, loading, reload } = useLoad<{ data: WorkerInfo[] }>('/admin/workers')
  if (error) return <ErrorBanner message={error} onRetry={reload} />
  if (loading && !data) return <Loading label="Đang tải danh sách Worker" />
  const rows = data?.data ?? []
  return (
    <div className="space-y-4">
      <Refresh onClick={reload} />
      <Card className="reveal p-3 sm:p-6">
        {rows.length === 0 ? (
          <EmptyState title="Chưa thấy Worker nào">Chỉ hiện Worker đã chấm trong 24 giờ qua hoặc đang giữ job. Số Pod Worker xem trên Grafana.</EmptyState>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-line">
            <table className="data-table">
              <thead><tr><th className={th}>Worker</th><th className={th}>Trạng thái</th><th className={th}>Đang giữ</th><th className={th}>Đã chấm (24 giờ)</th><th className={th}>Chấm TB</th><th className={th}>Xong lần cuối</th></tr></thead>
              <tbody className="divide-y divide-line">
                {rows.map((w) => (
                  <tr key={w.workerId}>
                    <td className={`${td} break-all`}>{w.workerId}</td>
                    <td className={td}>{w.alive ? 'Còn hoạt động' : 'Không có nhịp tim'}</td>
                    <td className={td}>{w.holdingJobs}</td>
                    <td className={td}>{w.graded24h}</td>
                    <td className={td}>{formatMs(w.avgGradingMs)}</td>
                    <td className={td}>{w.lastFinishedAt ? formatDateTime(w.lastFinishedAt) : '—'}</td>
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

function JobsTab() {
  const { api } = useSession()
  const dlq = useLoad<DeadInfo>('/admin/dlq')
  const requeue = useAction()
  const rejudge = useAction()
  const [outcome, setOutcome] = useState<RequeueResult | null>(null)
  const [submissionId, setSubmissionId] = useState('')
  const [rejudged, setRejudged] = useState('')
  const validId = UUID.test(submissionId.trim())
  const submitRejudge = async (event: FormEvent) => {
    event.preventDefault()
    setRejudged('')
    const id = submissionId.trim()
    const ok = await rejudge.run(async () => {
      const r = await api<{ id: string; attempt: number }>(`/admin/submissions/${id}/rejudge`, undefined, {})
      setRejudged(`Đã đưa bài nộp ${r.id} vào hàng đợi chấm lại (lần ${r.attempt}).`)
    })
    if (ok) {
      setSubmissionId('')
      dlq.reload()
    }
  }
  const entries = dlq.data?.data ?? []
  return (
    <div className="space-y-5">
      <Card className="reveal p-4 sm:p-6">
        <h2 className="text-xl font-extrabold text-ink">Chấm lại một bài nộp</h2>
        <form className="mt-3 flex flex-wrap items-end gap-3" onSubmit={(e) => void submitRejudge(e)}>
          <TextField className="min-w-64 flex-1" label="Mã bài nộp (UUID)" value={submissionId} onChange={(e) => setSubmissionId(e.target.value)} />
          <Button type="submit" busy={rejudge.busy} disabled={!validId}>Chấm lại</Button>
        </form>
        {rejudge.error && <div className="mt-3"><ErrorBanner message={rejudge.error} /></div>}
        {rejudged && <p className="mt-3 text-sm" role="status">{rejudged}</p>}
      </Card>
      <Card className="reveal p-3 sm:p-6">
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <h2 className="mr-auto text-lg font-bold text-ink">Job lỗi (dead){dlq.data ? `: ${dlq.data.total}` : ''}</h2>
          <Button variant="secondary" size="sm" onClick={dlq.reload}><Icon name="refresh" />Làm mới</Button>
          {entries.length > 0 && (
            <ConfirmButton label="Đưa lại tất cả" confirmLabel="Xác nhận đưa lại" busy={requeue.busy} onConfirm={() => void requeue.run(async () => setOutcome(await api<RequeueResult>('/admin/dlq/requeue', undefined, {}))).then((ok) => ok && dlq.reload())} />
          )}
        </div>
        {requeue.error && <ErrorBanner message={requeue.error} />}
        {outcome && (
          <div className="mb-3 rounded-xl border border-line bg-cloud p-3 text-sm" role="status">
            <p>Đã đưa lại {outcome.requeued.length} job · bỏ qua {outcome.skipped.length}</p>
            {outcome.skipped.map((s) => <p key={s.index} className="text-muted">Dòng {s.index}: {s.reason}</p>)}
          </div>
        )}
        {dlq.error ? (
          <ErrorBanner message={dlq.error} onRetry={dlq.reload} />
        ) : dlq.loading && !dlq.data ? (
          <Loading label="Đang tải job lỗi" />
        ) : entries.length === 0 ? (
          <EmptyState title="Không có job lỗi" />
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-line">
            <table className="data-table">
              <thead><tr><th className={th}>#</th><th className={th}>Bài nộp</th><th className={th}>Lần</th><th className={th}>Đọc được</th></tr></thead>
              <tbody className="divide-y divide-line">
                {entries.map((e) => (
                  <tr key={e.index}><td className={td}>{e.index}</td><td className={`${td} break-all`}>{e.submissionId ?? '—'}</td><td className={td}>{e.attempt ?? '—'}</td><td className={td}>{e.valid ? 'Có' : 'Không'}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {dlq.data && dlq.data.total > entries.length && <p className="mt-2 text-sm text-muted">Chỉ hiện {entries.length} job đầu tiên.</p>}
      </Card>
    </div>
  )
}

const USERS_PAGE = 20
function UsersTab() {
  const { api, user: me } = useSession()
  const [page, setPage] = useState(1)
  const [role, setRole] = useState('')
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const params = new URLSearchParams({ page: String(page), pageSize: String(USERS_PAGE) })
  if (role) params.set('role', role)
  if (query) params.set('search', query)
  const { data, error, loading, reload } = useLoad<Page<UserRow>>(`/admin/users?${params.toString()}`)
  const update = useAction()
  const patch = (id: string, body: { role?: string; isActive?: boolean }) =>
    void update.run(() => api(`/admin/users/${id}`, undefined, body, 'PATCH')).then((ok) => ok && reload())
  const rows = data?.data ?? []
  return (
    <Card className="reveal space-y-4 p-3 sm:p-6">
      <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); setPage(1); setQuery(search.trim()) }}>
        <TextField className="min-w-56 flex-1" label="Tìm người dùng" value={search} onChange={(e) => setSearch(e.target.value)} maxLength={100} placeholder="Tên, email hoặc mã SV" />
        <div>
          <label htmlFor="user-role" className="mb-1.5 block text-sm font-semibold text-ink">Vai trò</label>
          <select id="user-role" className="field" value={role} onChange={(e) => { setRole(e.target.value); setPage(1) }}>
            <option value="">Tất cả</option>
            {ROLES.map((r) => <option key={r} value={r}>{roleNames[r]}</option>)}
          </select>
        </div>
        <Button type="submit" variant="secondary">Tìm</Button>
      </form>
      {update.error && <ErrorBanner message={update.error} />}
      {error ? (
        <ErrorBanner message={error} onRetry={reload} />
      ) : loading && !data ? (
        <Loading label="Đang tải người dùng" />
      ) : rows.length === 0 ? (
        <EmptyState title="Không có người dùng phù hợp" />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-line">
          {/* Fixed minimum width: on narrow screens the table scrolls inside its card instead of squeezing the role select and lock button. */}
          <table className="data-table min-w-[56rem]">
            <thead><tr><th className={th}>Họ tên</th><th className={th}>Email</th><th className={th}>Vai trò</th><th className={th}>Đăng nhập lần cuối</th><th className={th}>Trạng thái</th></tr></thead>
            <tbody className="divide-y divide-line">
              {rows.map((u) => (
                <tr key={u.id}>
                  <td className={td}>{u.fullName}</td>
                  <td className={td}>{u.email}</td>
                  <td className={td}>
                    <select aria-label={`Vai trò của ${u.fullName}`} className="field min-h-9 min-w-[9.5rem] py-1" value={u.role} disabled={u.id === me.id || update.busy} onChange={(e) => patch(u.id, { role: e.target.value })}>
                      {ROLES.map((r) => <option key={r} value={r}>{roleNames[r]}</option>)}
                    </select>
                  </td>
                  <td className={td}>{u.lastLoginAt ? formatDateTime(u.lastLoginAt) : '—'}</td>
                  <td className="whitespace-nowrap">
                    {u.isActive ? (
                      u.id === me.id ? 'Đang hoạt động' : <ConfirmButton label={`Khoá ${u.fullName}`} confirmLabel="Xác nhận khoá" busy={update.busy} onConfirm={() => patch(u.id, { isActive: false })} />
                    ) : (
                      <Button variant="secondary" size="sm" disabled={update.busy} onClick={() => patch(u.id, { isActive: true })}>Mở khoá {u.fullName}</Button>
                    )}
                    {!u.isActive && <span className="ml-2 text-sm text-muted">Đã khoá</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && <Pagination page={page} pageSize={USERS_PAGE} total={data.meta.total} onPage={setPage} disabled={loading} label="Phân trang người dùng" />}
    </Card>
  )
}

export function AdminPage({ tab }: { tab: AdminTab }) {
  const items = [
    { id: 'system', label: 'Hệ thống', icon: 'chart' },
    { id: 'ops', label: 'Vận hành trực tiếp', icon: 'server' },
    { id: 'queue', label: 'Hàng đợi', icon: 'inbox' },
    { id: 'workers', label: 'Worker', icon: 'cpu' },
    { id: 'jobs', label: 'Chấm lại & job lỗi', icon: 'refresh' },
    { id: 'users', label: 'Người dùng', icon: 'users' },
  ] as const
  return (
    <div className="space-y-5">
      <PageHero underline title="Quản trị" subtitle="Theo dõi hàng đợi chấm, Worker và người dùng. Số liệu lấy trực tiếp từ hệ thống tại thời điểm đo." art={<PedestalScene className="mx-auto w-64" />} artClassName="w-72" />
      <Tabs label="Quản trị hệ thống" current={tab} items={items.map((t) => ({ ...t, route: { name: 'admin', tab: t.id } }))} />
      {tab === 'system' && <SystemTab />}
      {tab === 'ops' && <OpsTab />}
      {tab === 'queue' && <QueueTab />}
      {tab === 'workers' && <WorkersTab />}
      {tab === 'jobs' && <JobsTab />}
      {tab === 'users' && <UsersTab />}
    </div>
  )
}
