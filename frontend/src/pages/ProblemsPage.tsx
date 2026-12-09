import { useEffect, useState } from 'react'
import type { Page, Problem } from '../lib/judge-api'
import { difficultyNames, formatKb, formatLimitMs, languageNames } from '../lib/format'
import { errorMessage, routeHash, useSession } from '../lib/session'
import type { Route } from '../lib/session'
import { Button, Card, DifficultyBadge, EmptyState, ErrorBanner, Icon, Pagination, Skeleton } from '../components/ui'
import { PageHero } from '../components/PageHero'
import { ProblemsScene, SadCloud } from '../components/scene/illustrations'

const PAGE_SIZE = 20
const FILTERS = [
  { value: '', label: 'Tất cả', dot: '' },
  { value: 'easy', label: 'Dễ', dot: 'bg-green-500' },
  { value: 'medium', label: 'Trung bình', dot: 'bg-amber-500' },
  { value: 'hard', label: 'Khó', dot: 'bg-red-500' },
]

function LanguageChips({ languages }: { languages: string[] }) {
  return (
    <span className="flex flex-wrap gap-1.5">
      {languages.map((l) => (
        <span key={l} className="rounded-lg bg-brand-soft/70 px-2 py-0.5 text-sm font-semibold text-brand-hover">
          {languageNames[l] ?? l}
        </span>
      ))}
    </span>
  )
}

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
      <PageHero
        underline
        title="Chinh phục từng dòng code"
        subtitle={data ? (filtered ? `Tìm thấy ${data.meta.total} bài phù hợp.` : `${data.meta.total} bài tập đang mở. Luyện tập giải thuật, nâng cao tư duy và chọn một bài để bắt đầu.`) : 'Luyện tập giải thuật và lập trình. Chọn một bài để bắt đầu.'}
        art={<ProblemsScene className="w-full" />}
      />

      <Card className="reveal p-3 sm:p-6">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <label htmlFor="problem-search" className="sr-only">
              Tìm bài tập theo tên
            </label>
            <span className="pointer-events-none absolute inset-y-0 left-4 flex items-center text-muted">
              <Icon name="search" className="h-5 w-5" />
            </span>
            <input id="problem-search" type="search" className="field rounded-2xl pl-12 text-base" placeholder="Tìm bài tập theo tên…" maxLength={100} value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap" role="group" aria-label="Lọc theo độ khó">
            {FILTERS.map((f) => (
              <button
                key={f.value}
                className={`btn inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-5 text-sm font-semibold ${route.difficulty === f.value ? 'btn-primary' : 'border border-line bg-white text-ink shadow-sm hover:border-brand/40'}`}
                aria-pressed={route.difficulty === f.value}
                onClick={() => navigate({ ...route, difficulty: f.value, page: 1 })}
              >
                {f.dot && <span className={`h-2.5 w-2.5 rounded-full ring-2 ring-white ${f.dot}`} aria-hidden="true" />}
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
              size="lg"
              art={<SadCloud className="w-[min(24rem,80vw)]" />}
              title={filtered ? 'Không có bài tập phù hợp' : 'Chưa có bài tập nào'}
              action={
                filtered && (
                  <Button variant="secondary" onClick={() => navigate({ name: 'problems', page: 1, search: '', difficulty: '' })}>
                    <Icon name="trash" />
                    Xoá bộ lọc
                  </Button>
                )
              }
            >
              {filtered ? 'Thử từ khoá khác hoặc bỏ lọc độ khó.' : 'Giảng viên chưa công bố bài tập.'}
            </EmptyState>
          ) : (
            <div className={loading ? 'opacity-60 transition-opacity' : ''}>
              <table className="data-table hidden lg:table">
                <caption className="sr-only">Danh sách bài tập, trang {route.page}</caption>
                <thead>
                  <tr>
                    <th scope="col" className="w-14">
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
                        <span className="flex items-center gap-3">
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-soft/70 text-brand" aria-hidden="true">
                            <Icon name="file" className="h-5 w-5" />
                          </span>
                          <a href={routeHash({ name: 'problem', slug: p.slug })} className="text-base font-bold text-ink hover:text-brand" onClick={(e) => e.stopPropagation()}>
                            {p.title}
                          </a>
                        </span>
                      </td>
                      <td>
                        <DifficultyBadge difficulty={p.difficulty} label={difficultyNames[p.difficulty] ?? p.difficulty} />
                      </td>
                      <td>
                        <LanguageChips languages={p.allowedLanguages} />
                      </td>
                      <td className="whitespace-nowrap text-sm text-ink tabular-nums">
                        <span className="inline-flex items-center gap-1.5">
                          <Icon name="clock" className="h-4 w-4 text-muted" />
                          {formatLimitMs(p.timeLimitMs)}
                        </span>
                        <span className="ml-4 inline-flex items-center gap-1.5">
                          <Icon name="memory" className="h-4 w-4 text-muted" />
                          {formatKb(p.memoryLimitKb)}
                        </span>
                      </td>
                      <td>
                        <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-white text-brand shadow-sm" aria-hidden="true">
                          <Icon name="arrowRight" />
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <ul className="space-y-2 lg:hidden">
                {problems.map((p) => (
                  <li key={p.id}>
                    <a href={routeHash({ name: 'problem', slug: p.slug })} className="card-hover flex items-center gap-3 rounded-2xl border border-line bg-white p-4 hover:border-brand/40">
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold text-ink">{p.title}</span>
                        <span className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted">
                          <DifficultyBadge difficulty={p.difficulty} label={difficultyNames[p.difficulty] ?? p.difficulty} />
                          <span className="tabular-nums">
                            {formatLimitMs(p.timeLimitMs)} · {formatKb(p.memoryLimitKb)}
                          </span>
                          <span>{p.allowedLanguages.map((l) => languageNames[l] ?? l).join(', ')}</span>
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
