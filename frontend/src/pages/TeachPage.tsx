import { useState } from 'react'
import type { FormEvent } from 'react'
import { useAction, useLoad } from '../lib/useLoad'
import { formatDateTime } from '../lib/format'
import { routeHash, useSession } from '../lib/session'
import { Button, Card, EmptyState, ErrorBanner, Icon, Skeleton, TextField } from '../components/ui'
import type { IconName } from '../components/ui'
import { PageHero } from '../components/PageHero'
import { TeachScene } from '../components/scene/illustrations'
import type { CSSProperties } from 'react'

const TILE_ICONS: IconName[] = ['code', 'layers', 'cpu', 'server']

export interface Course {
  id: string
  code: string
  name: string
  description: string | null
  lecturer: { id: string; fullName: string }
  isArchived: boolean
  memberCount: number
  problemCount: number
  createdAt: string
}

function CreateCourse({ onCreated }: { onCreated: () => void }) {
  const { api } = useSession()
  const { run, busy, error } = useAction()
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const ok = await run(() => api('/lecturer/courses', undefined, { code: code.trim(), name: name.trim(), ...(description.trim() ? { description: description.trim() } : {}) }))
    if (ok) {
      setCode('')
      setName('')
      setDescription('')
      onCreated()
    }
  }
  return (
    <Card className="reveal p-5 sm:p-6">
      <div className="flex items-start gap-3">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand-soft text-brand" aria-hidden="true">
          <Icon name="plus" className="h-6 w-6" />
        </span>
        <div>
          <h2 className="text-xl font-extrabold text-ink">Tạo lớp mới</h2>
          <p className="text-sm text-muted">Khởi tạo một lớp để giao bài và quản lý sinh viên.</p>
        </div>
      </div>
      <form className="mt-5 grid gap-4" onSubmit={(e) => void submit(e)}>
        <TextField label="Mã lớp" icon="code" value={code} onChange={(e) => setCode(e.target.value)} maxLength={32} required hint="2–32 ký tự: chữ, số, . _ -" placeholder="Ví dụ: CJ-03" />
        <TextField label="Tên lớp" icon="layers" value={name} onChange={(e) => setName(e.target.value)} maxLength={200} required placeholder="Ví dụ: Lập trình nâng cao" />
        <TextField label="Mô tả (không bắt buộc)" icon="file" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={5000} placeholder="Mô tả ngắn về lớp học" />
        {error && <ErrorBanner message={error} />}
        <Button type="submit" size="lg" className="w-full" busy={busy} disabled={!code.trim() || !name.trim()}>
          {!busy && <Icon name="plus" className="h-5 w-5" />}
          Tạo lớp
        </Button>
      </form>
    </Card>
  )
}

export function TeachPage() {
  const { user } = useSession()
  const { data, error, loading, reload } = useLoad<{ data: Course[] }>('/lecturer/courses')
  const courses = data?.data ?? []
  return (
    <div className="space-y-6">
      <PageHero
        underline
        title="Lớp học"
        subtitle={user.role === 'admin' ? 'Tất cả các lớp trong hệ thống. Tạo lớp mới, thêm sinh viên và giao bài.' : 'Các lớp do bạn phụ trách. Tạo lớp mới, thêm sinh viên và theo dõi bài tập.'}
        art={<TeachScene className="w-full" />}
      />
      <div className="grid items-start gap-5 lg:grid-cols-[2fr_3fr] [&>*]:min-w-0">
        <CreateCourse onCreated={reload} />
        <Card className="reveal p-4 sm:p-6" style={{ '--i': 1 } as CSSProperties}>
          <div className="mb-4 flex items-start gap-3">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand-soft text-brand" aria-hidden="true">
              <Icon name="layers" className="h-6 w-6" />
            </span>
            <div>
              <h2 className="text-xl font-extrabold text-ink">{user.role === 'admin' ? 'Tất cả lớp học' : 'Các lớp học của bạn'}</h2>
              <p className="text-sm text-muted">{data ? `${courses.length} lớp` : 'Danh sách lớp đang quản lý trên CloudJudge.'}</p>
            </div>
          </div>
          {error ? (
            <ErrorBanner message={error} onRetry={reload} />
          ) : loading && !data ? (
            <div className="space-y-3" role="status" aria-label="Đang tải danh sách lớp">
              <Skeleton className="h-24 w-full rounded-2xl" />
              <Skeleton className="h-24 w-full rounded-2xl" />
            </div>
          ) : courses.length === 0 ? (
            <EmptyState title="Chưa có lớp nào">Tạo lớp đầu tiên ở khung bên cạnh để thêm sinh viên và giao bài.</EmptyState>
          ) : (
            <ul className="space-y-3">
              {courses.map((c, i) => (
                <li key={c.id}>
                  <a href={routeHash({ name: 'course', id: c.id, tab: 'students' })} className="card-hover group flex flex-wrap items-center gap-4 rounded-2xl border border-line bg-white p-4">
                    <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#dbeafe] to-[#bfdbfe] text-brand" aria-hidden="true">
                      <Icon name={TILE_ICONS[i % TILE_ICONS.length]} className="h-7 w-7" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-lg font-extrabold text-ink">
                        {c.code} — {c.name}
                      </span>
                      <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
                        <span className="inline-flex items-center gap-1">
                          <Icon name="users" />
                          <strong className="text-ink">{c.memberCount}</strong> sinh viên
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Icon name="file" />
                          <strong className="text-ink">{c.problemCount}</strong> bài
                        </span>
                        <span>
                          {c.lecturer.fullName} · tạo {formatDateTime(c.createdAt)}
                        </span>
                        {c.isArchived && <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-semibold text-slate-800 ring-1 ring-inset ring-slate-300">Đã lưu trữ</span>}
                      </span>
                    </span>
                    <span className="btn-primary inline-flex min-h-10 items-center gap-1.5 rounded-xl px-4 text-sm font-bold">
                      <Icon name="external" />
                      Mở lớp
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  )
}
