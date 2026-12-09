import { useEffect, useId, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { HOME, routeHash, useSession } from '../lib/session'
import { Logo } from './brand'
import { Icon } from './ui'
import type { IconName } from './ui'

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
  const roleName = user.role === 'admin' ? 'Quản trị viên' : user.role === 'lecturer' ? 'Giảng viên' : 'Sinh viên'
  return (
    <div ref={root} className="relative">
      <button
        ref={trigger}
        className="btn flex min-h-11 items-center gap-1.5 rounded-full p-1 hover:bg-white/70"
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={`Tài khoản: ${name}`}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="btn-primary flex h-10 w-10 items-center justify-center rounded-full text-lg font-bold" aria-hidden="true">
          {name.slice(0, 1).toUpperCase()}
        </span>
        <Icon name="chevronDown" className={`hidden h-4 w-4 text-ink transition-transform sm:block ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div id={menuId} className="glass pop absolute right-0 mt-3 w-72 rounded-3xl p-2" style={{ zIndex: 'var(--z-menu)' }}>
          <div className="flex items-center gap-3 border-b border-line/80 px-3 pb-3 pt-2">
            <span className="btn-primary flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-xl font-bold" aria-hidden="true">
              {name.slice(0, 1).toUpperCase()}
            </span>
            <span className="min-w-0">
              <span className="block truncate font-bold text-ink">{name}</span>
              <span className="block truncate text-sm text-muted">{user.email}</span>
              <span className="mt-0.5 inline-block rounded-full bg-brand-soft px-2 py-0.5 text-xs font-semibold text-brand-hover">{roleName}</span>
            </span>
          </div>
          <button className="mt-1 flex min-h-11 w-full items-center gap-2 rounded-2xl px-3 text-left font-semibold text-ink hover:bg-white" onClick={logout}>
            <Icon name="logout" className="h-5 w-5" />
            Đăng xuất
          </button>
        </div>
      )}
    </div>
  )
}

type NavItem = { id: string; href: string; icon: IconName; label: string; short: string }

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
  const items: NavItem[] = [
    { id: 'problems', href: routeHash(HOME), icon: 'code', label: 'Bài tập', short: 'Bài tập' },
    { id: 'history', href: '#/history', icon: 'history', label: 'Lịch sử', short: 'Lịch sử' },
    ...(user.role === 'student' ? [{ id: 'courses', href: '#/courses', icon: 'users' as const, label: 'Lớp của tôi', short: 'Lớp' }] : []),
    ...(isLecturer ? [{ id: 'teach', href: '#/teach', icon: 'cap' as const, label: 'Lớp học', short: 'Lớp học' }] : []),
    ...(user.role === 'admin' ? [{ id: 'admin', href: '#/admin', icon: 'shield' as const, label: 'Quản trị', short: 'Quản trị' }] : []),
  ]
  const current = (id: string) => (section === id ? ('page' as const) : undefined)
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
      <header className="sticky top-0 px-3 pt-3 sm:px-6" style={{ zIndex: 'var(--z-header)' }}>
        <div className="relative mx-auto h-16 max-w-7xl sm:h-[4.5rem]">
          {/* The glass is a separate layer: backdrop-filter on an ancestor would trap the fixed phone dock. */}
          <div className="glass absolute inset-0 rounded-[1.75rem]" aria-hidden="true" />
          <div className="relative flex h-full items-center gap-2 px-3 sm:gap-4 sm:px-5">
            <a href={routeHash(HOME)} className="mr-auto rounded-xl text-ink lg:mr-6" aria-label="CloudJudge — danh sách bài tập">
              <Logo compact />
            </a>
            {/* One navigation: pills in the header from 640px (icon-only until 1024px), a dock at the bottom of the screen on phones. */}
            <nav aria-label="Điều hướng chính" className="main-nav pill-nav lg:mr-auto">
              {items.map((item) => (
                <a key={item.id} href={item.href} className="pill" title={item.label} aria-current={current(item.id)} aria-label={item.short === item.label ? undefined : item.label}>
                  <Icon name={item.icon} className="h-5 w-5" />
                  {/* Phone dock: short label. 640–1023px: icon only (text kept for screen readers). ≥1024px: full label. */}
                  {item.short === item.label ? (
                    <span className="sm:max-lg:sr-only">{item.label}</span>
                  ) : (
                    <>
                      <span className="sm:hidden">{item.short}</span>
                      <span className="max-sm:hidden sm:max-lg:sr-only">{item.label}</span>
                    </>
                  )}
                </a>
              ))}
            </nav>
            <UserMenu />
          </div>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="mx-auto max-w-7xl px-3 pb-28 pt-5 outline-none sm:px-6 sm:pb-12 sm:pt-6">
        {children}
      </main>
    </div>
  )
}
