import { useEffect, useId, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { HOME, routeHash, useSession } from '../lib/session'
import { Logo } from './brand'
import { Icon } from './ui'

function UserMenu() {
  const { user, logout } = useSession()
  const [open, setOpen] = useState(false)
  const menuId = useId()
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
        trigger.current?.focus()
      }
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  const name = user.fullName?.trim() || user.email
  return (
    <div ref={root} className="relative">
      <button
        ref={trigger}
        className="flex min-h-11 items-center gap-2 rounded-full py-1 pl-1 pr-2 hover:bg-cloud"
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={`Tài khoản: ${name}`}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand font-bold text-white" aria-hidden="true">
          {name.slice(0, 1).toUpperCase()}
        </span>
        <span className="hidden max-w-40 truncate text-sm font-semibold md:block">{name}</span>
        <Icon name="chevronDown" className="hidden h-4 w-4 text-muted sm:block" />
      </button>
      {open && (
        <div id={menuId} className="absolute right-0 z-20 mt-2 w-64 rounded-2xl border border-line bg-white p-2 shadow-lifted">
          <div className="border-b border-line px-3 py-2">
            <p className="truncate font-semibold text-ink">{name}</p>
            <p className="truncate text-sm text-muted">{user.email}</p>
          </div>
          <button className="mt-1 flex min-h-11 w-full items-center gap-2 rounded-xl px-3 text-left font-semibold text-ink hover:bg-cloud" onClick={logout}>
            <Icon name="logout" />
            Đăng xuất
          </button>
        </div>
      )}
    </div>
  )
}

export function AppShell({ children }: { children: ReactNode }) {
  const { route, user } = useSession()
  const section =
    route.name === 'history'
      ? 'history'
      : route.name === 'teach' || route.name === 'course'
        ? 'teach'
        : route.name === 'admin'
          ? 'admin'
          : route.name === 'myCourses' || route.name === 'myCourse' || (route.name === 'problem' && route.courseId)
            ? 'courses'
            : 'problems'
  const isLecturer = user.role === 'lecturer' || user.role === 'admin'
  const link = (active: boolean) =>
    `flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-xl px-2 text-sm font-semibold transition-colors sm:px-3 ${active ? 'bg-brand-soft text-brand-hover' : 'text-ink hover:bg-cloud'}`
  return (
    <div className="min-h-screen">
      <a
        href="#main"
        className="skip-link"
        onClick={(event) => {
          // The hash is used for routing, so move focus without changing it.
          event.preventDefault()
          document.getElementById('main')?.focus()
        }}
      >
        Bỏ qua tới nội dung chính
      </a>
      <header className="sticky top-0 z-10 border-b border-line bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-2 px-3 sm:gap-4 sm:px-6">
          <a href={routeHash(HOME)} className="mr-auto rounded-xl text-ink sm:mr-4" aria-label="CloudJudge — danh sách bài tập">
            <Logo compact />
          </a>
          <nav aria-label="Điều hướng chính" className="flex items-center gap-1 sm:mr-auto">
            <a href={routeHash(HOME)} className={link(section === 'problems')} aria-current={section === 'problems' ? 'page' : undefined}>
              <Icon name="code" />
              Bài tập
            </a>
            <a href="#/history" className={link(section === 'history')} aria-current={section === 'history' ? 'page' : undefined}>
              <Icon name="history" />
              Lịch sử
            </a>
            {user.role === 'student' && (
              <a href="#/courses" aria-label="Lớp của tôi" className={link(section === 'courses')} aria-current={section === 'courses' ? 'page' : undefined}>
                <Icon name="users" />
                <span className="sm:hidden">Lớp</span>
                <span className="max-sm:hidden">Lớp của tôi</span>
              </a>
            )}
            {isLecturer && (
              <a href="#/teach" className={link(section === 'teach')} aria-current={section === 'teach' ? 'page' : undefined}>
                <Icon name="users" />
                Lớp học
              </a>
            )}
            {user.role === 'admin' && (
              <a href="#/admin" className={link(section === 'admin')} aria-current={section === 'admin' ? 'page' : undefined}>
                <Icon name="shield" />
                Quản trị
              </a>
            )}
          </nav>
          <UserMenu />
        </div>
      </header>
      <main id="main" tabIndex={-1} className="mx-auto max-w-7xl px-3 py-5 outline-none sm:px-6 sm:py-6">
        {children}
      </main>
    </div>
  )
}
