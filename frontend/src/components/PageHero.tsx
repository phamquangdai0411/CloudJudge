import type { ReactNode } from 'react'

/**
 * Page header on the sky, as in the mock-ups: big navy title (optionally with a blue accent line), a short
 * description and a 3D scene on the right. The scene is hidden on narrow screens so content comes first.
 */
export function PageHero({
  title,
  subtitle,
  art,
  breadcrumb,
  children,
  underline = false,
  artClassName = 'w-[min(32rem,44vw)]',
}: {
  title: ReactNode
  subtitle?: ReactNode
  art?: ReactNode
  breadcrumb?: ReactNode
  children?: ReactNode
  underline?: boolean
  artClassName?: string
}) {
  return (
    <section className="relative">
      {breadcrumb && <div className="mb-3">{breadcrumb}</div>}
      <div className="flex items-center gap-6">
        <div className="min-w-0 flex-1 py-2 md:py-6">
          <h1 className={`hero-title text-3xl sm:text-4xl lg:text-5xl ${underline ? 'accent-underline' : ''}`}>{title}</h1>
          {subtitle && <div className="mt-3 max-w-2xl text-sky-ink sm:text-lg">{subtitle}</div>}
          {children && <div className="mt-4">{children}</div>}
        </div>
        {art && <div className={`hidden shrink-0 md:block ${artClassName}`}>{art}</div>}
      </div>
    </section>
  )
}

/** Breadcrumb trail on the sky: home icon, links, current page (aria-current). */
export function Breadcrumb({ items }: { items: { label: ReactNode; href?: string }[] }) {
  return (
    <nav aria-label="Vị trí" className="glass inline-flex max-w-full items-center gap-1.5 rounded-full px-3 py-1.5 text-sm">
      {items.map((item, i) => (
        <span key={i} className="flex min-w-0 items-center gap-1.5">
          {i > 0 && (
            <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 shrink-0 text-muted" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
              <path d="M9 6l6 6-6 6" />
            </svg>
          )}
          {item.href ? (
            <a href={item.href} className="inline-flex items-center gap-1 rounded font-medium text-sky-ink hover:text-brand">
              {item.label}
            </a>
          ) : (
            <span className="truncate font-bold text-brand-hover" aria-current="page">
              {item.label}
            </span>
          )}
        </span>
      ))}
    </nav>
  )
}
