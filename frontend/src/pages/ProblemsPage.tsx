import { useEffect, useState } from 'react'
import type { Page, Problem } from '../lib/judge-api'
import { difficultyNames, formatKb, formatLimitMs, languageNames } from '../lib/format'
import { errorMessage, routeHash, useSession } from '../lib/session'
import type { Route } from '../lib/session'
import { BannerArt } from '../components/brand'
import { Button, Card, DifficultyBadge, EmptyState, ErrorBanner, Icon, Pagination, Skeleton } from '../components/ui'

const PAGE_SIZE = 20
const FILTERS = [
  { value: '', label: 'Tất cả' },
  { value: 'easy', label: 'Dễ' },
  { value: 'medium', label: 'Trung bình' },
  { value: 'hard', label: 'Khó' },
]

export function ProblemsPage({ route }: { route: Extract<Route, { name: 'problems' }> }) {
  const { api, navigate, titles } = useSession()
  const [data, setData] = useState<Page<Problem> | null>(null)
  const [retry, setRetry] = useState(0)
  // Loading/error are derived from which request finished last, so no state is reset inside effects.
  const key = `${route.page}|${route.search}|${route.difficulty}|${retry}`
  const [settled, setSettled] = useState<{ key: string; error: string }>({ key: '', error: '' })
  const loading = settled.key !== key
  const error = loading ? '' : settled.error
  const [search, setSearch] = useState(route.search)
  const [routeSearch, setRouteSearch] = useState(route.search)
  if (routeSearch !== route.search) {
    // The route changed elsewhere (Back button, "clear filters"): mirror it into the input.
    setRouteSearch(route.search)
    setSearch(route.search)
  }
  const filtered = Boolean(route.search || route.difficulty)

  // Search and difficulty are applied by the API over all problems, then paginated there.
  useEffect(() => {
    const value = search.trim()
    if (value === route.search) return
    const timer = setTimeout(() => navigate({ ...route, search: value, page: 1 }, { replace: true }), 350)
    return () => clearTimeout(timer)
  }, [search, route, navigate])

  useEffect(() => {
    const controller = new AbortController()
    const params = new URLSearchParams({ page: String(route.page), pageSize: String(PAGE_SIZE) })
    if (route.search) params.set('search', route.search)
    if (route.difficulty) params.set('difficulty', route.difficulty)
    api<Page<Problem>>('/problems?' + params, controller.signal)
      .then((value) => {
        for (const p of value.data) titles.set(p.slug, p.title)
        setData(value)
        setSettled({ key, error: '' })
      })
      .catch((e) => {
        if (controller.signal.aborted) return
        const message = errorMessage(e)
        if (message) setSettled({ key, error: message })
      })
    return () => controller.abort()
  }, [api, key, route.page, route.search, route.difficulty, titles])

  const problems = data?.data ?? []
  const open = (slug: string) => navigate({ name: 'problem', slug })
  const offset = (route.page - 1) * PAGE_SIZE

  return (
    <div className="space-y-5">
      <section className="banner relative overflow-hidden rounded-3xl border border-line px-5 py-6 sm:px-8 sm:py-8">
        <BannerArt />
        <h1 className="relative text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">Chinh phục từng dòng code</h1>
        <p className="relative mt-1 text-muted">
          {data ? (filtered ? `Tìm thấy ${data.meta.total} bài phù hợp.` : `${data.meta.total} bài tập đang mở. Chọn một bài để bắt đầu.`) : 'Chọn một bài để bắt đầu.'}
        </p>
      </section>

      <Card className="p-3 sm:p-5">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <div className="relative flex-1">
            <label htmlFor="problem-search" className="sr-only">
              Tìm bài tập theo tên
            </label>
            <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-muted">
              <Icon name="search" />
            </span>
            <input id="problem-search" type="search" className="field pl-10" placeholder="Tìm bài tập theo tên…" maxLength={100} value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap" role="group" aria-label="Lọc theo độ khó">
            {FILTERS.map((f) => (
              <button
                key={f.value}
                className={`min-h-11 rounded-xl border px-4 text-sm font-semibold transition-colors ${route.difficulty === f.value ? 'border-brand bg-brand text-white' : 'border-line bg-white text-ink hover:bg-cloud'}`}
                aria-pressed={route.difficulty === f.value}
                onClick={() => navigate({ ...route, difficulty: f.value, page: 1 })}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4" aria-busy={loading}>
          <p className="sr-only" aria-live="polite">
            {loading ? 'Đang tải danh sách bài tập' : data ? `${data.meta.total} bài tập` : ''}
          </p>
          {error ? (
            <ErrorBanner message={error} onRetry={() => setRetry((n) => n + 1)} />
          ) : loading && !data ? (
            <div className="space-y-2" role="status" aria-label="Đang tải danh sách bài tập">
              {Array.from({ length: 6 }, (_, i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : problems.length === 0 ? (
            <EmptyState
              title={filtered ? 'Không có bài tập phù hợp' : 'Chưa có bài tập nào'}
              action={
                filtered && (
                  <Button variant="secondary" onClick={() => navigate({ name: 'problems', page: 1, search: '', difficulty: '' })}>
                    Xoá bộ lọc
                  </Button>
                )
              }
            >
              {filtered ? 'Thử từ khoá khác hoặc bỏ lọc độ khó.' : 'Giảng viên chưa công bố bài tập.'}
            </EmptyState>
          ) : (
            <div className={loading ? 'opacity-60 transition-opacity' : ''}>
              <table className="data-table hidden md:table">
                <caption className="sr-only">Danh sách bài tập, trang {route.page}</caption>
                <thead>
                  <tr>
                    <th scope="col" className="w-12">
                      #
                    </th>
                    <th scope="col">Bài tập</th>
                    <th scope="col">Độ khó</th>
                    <th scope="col">Ngôn ngữ</th>
                    <th scope="col">Giới hạn</th>
                    <th scope="col" className="w-10">
                      <span className="sr-only">Mở</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {problems.map((p, i) => (
                    <tr key={p.id} className="cursor-pointer" onClick={() => open(p.slug)}>
                      <td className="text-muted tabular-nums">{offset + i + 1}</td>
                      <td>
                        <a href={routeHash({ name: 'problem', slug: p.slug })} className="font-semibold text-ink hover:text-brand" onClick={(e) => e.stopPropagation()}>
                          {p.title}
                        </a>
                      </td>
                      <td>
                        <DifficultyBadge difficulty={p.difficulty} label={difficultyNames[p.difficulty] ?? p.difficulty} />
                      </td>
                      <td className="text-sm">{p.allowedLanguages.map((l) => languageNames[l] ?? l).join(', ')}</td>
                      <td className="whitespace-nowrap text-sm text-muted tabular-nums">
                        {formatLimitMs(p.timeLimitMs)} · {formatKb(p.memoryLimitKb)}
                      </td>
                      <td className="text-brand">
                        <Icon name="arrowRight" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <ul className="space-y-2 md:hidden">
                {problems.map((p) => (
                  <li key={p.id}>
                    <a href={routeHash({ name: 'problem', slug: p.slug })} className="flex items-center gap-3 rounded-2xl border border-line bg-white p-4 hover:border-brand/40 hover:bg-cloud">
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold text-ink">{p.title}</span>
                        <span className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted">
                          <DifficultyBadge difficulty={p.difficulty} label={difficultyNames[p.difficulty] ?? p.difficulty} />
                          <span className="tabular-nums">
                            {formatLimitMs(p.timeLimitMs)} · {formatKb(p.memoryLimitKb)}
                          </span>
                        </span>
                      </span>
                      <Icon name="chevronRight" className="h-5 w-5 shrink-0 text-brand" />
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
        {data && !error && (
          <div className="mt-4">
            <Pagination label="Phân trang bài tập" page={route.page} pageSize={PAGE_SIZE} total={data.meta.total} disabled={loading} onPage={(page) => navigate({ ...route, page })} />
          </div>
        )}
      </Card>
    </div>
  )
}
