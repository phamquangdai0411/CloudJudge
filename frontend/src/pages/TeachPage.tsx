import { useState } from 'react'
import type { FormEvent } from 'react'
import { useAction, useLoad } from '../lib/useLoad'
import { formatDateTime } from '../lib/format'
import { routeHash, useSession } from '../lib/session'
import { Button, Card, EmptyState, ErrorBanner, Icon, Skeleton, TextField } from '../components/ui'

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
    <Card className="p-4 sm:p-5">
      <h2 className="text-lg font-bold text-ink">Tạo lớp mới</h2>
      <form className="mt-3 grid gap-3 sm:grid-cols-2" onSubmit={(e) => void submit(e)}>
        <TextField label="Mã lớp" value={code} onChange={(e) => setCode(e.target.value)} maxLength={32} required hint="2–32 ký tự: chữ, số, . _ -" />
        <TextField label="Tên lớp" value={name} onChange={(e) => setName(e.target.value)} maxLength={200} required />
        <TextField className="sm:col-span-2" label="Mô tả (không bắt buộc)" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={5000} />
        {error && <div className="sm:col-span-2"><ErrorBanner message={error} /></div>}
        <div className="sm:col-span-2">
          <Button type="submit" busy={busy} disabled={!code.trim() || !name.trim()}>
            Tạo lớp
          </Button>
        </div>
      </form>
    </Card>
  )
}

export function TeachPage() {
  const { user } = useSession()
  const { data, error, loading, reload } = useLoad<{ data: Course[] }>('/lecturer/courses')
  const courses = data?.data ?? []
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-ink">Lớp học</h1>
        <p className="text-muted">{user.role === 'admin' ? 'Tất cả các lớp trong hệ thống.' : 'Các lớp do bạn phụ trách.'}</p>
      </div>
      <CreateCourse onCreated={reload} />
      <Card className="p-3 sm:p-5">
        {error ? (
          <ErrorBanner message={error} onRetry={reload} />
        ) : loading && !data ? (
          <div className="space-y-2" role="status" aria-label="Đang tải danh sách lớp">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : courses.length === 0 ? (
          <EmptyState title="Chưa có lớp nào">Tạo lớp đầu tiên ở phía trên để thêm sinh viên và giao bài.</EmptyState>
        ) : (
          <ul className="divide-y divide-line">
            {courses.map((c) => (
              <li key={c.id}>
                <a href={routeHash({ name: 'course', id: c.id, tab: 'students' })} className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl px-2 py-3 hover:bg-cloud">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold text-ink">
                      {c.code} — {c.name}
                    </span>
                    <span className="block text-sm text-muted">
                      {c.lecturer.fullName} · tạo {formatDateTime(c.createdAt)}
                    </span>
                  </span>
                  {c.isArchived && <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-sm font-semibold text-slate-800 ring-1 ring-inset ring-slate-300">Đã lưu trữ</span>}
                  <span className="text-sm text-muted">{c.memberCount} sinh viên · {c.problemCount} bài</span>
                  <Icon name="chevronRight" />
                </a>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}
