import { routeHash } from '../lib/session'
import type { Route } from '../lib/session'

export interface TabItem {
  id: string
  label: string
  route: Route
}

/** Link-based tabs: each tab is a hash route, so deep links and the Back button keep working. */
export function Tabs({ items, current, label }: { items: TabItem[]; current: string; label: string }) {
  return (
    <nav aria-label={label} className="flex gap-1 overflow-x-auto border-b border-line">
      {items.map((item) => (
        <a
          key={item.id}
          href={routeHash(item.route)}
          aria-current={item.id === current ? 'page' : undefined}
          className={`-mb-px min-h-11 whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-semibold ${item.id === current ? 'border-brand text-brand-hover' : 'border-transparent text-muted hover:text-ink'}`}
        >
          {item.label}
        </a>
      ))}
    </nav>
  )
}
