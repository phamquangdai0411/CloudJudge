import { routeHash } from '../lib/session'
import type { Route } from '../lib/session'
import { Icon } from './ui'
import type { IconName } from './ui'

export interface TabItem {
  id: string
  label: string
  route: Route
  icon?: IconName
}

/** Link-based tabs (segmented pills): each tab is a hash route, so deep links and the Back button keep working. */
export function Tabs({ items, current, label }: { items: TabItem[]; current: string; label: string }) {
  return (
    <nav aria-label={label} className="glass pill-nav w-fit max-w-full overflow-x-auto">
      {items.map((item) => (
        <a key={item.id} href={routeHash(item.route)} aria-current={item.id === current ? 'page' : undefined} className="pill">
          {item.icon && <Icon name={item.icon} className="h-5 w-5" />}
          {item.label}
        </a>
      ))}
    </nav>
  )
}
