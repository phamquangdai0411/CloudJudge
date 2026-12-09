import { useEffect, useRef, useState } from 'react'
import type { Page, Problem, Submission } from '../lib/judge-api'
import { formatDateTime, formatScore, languageNames } from '../lib/format'
import { HOME, errorMessage, routeHash, useSession } from '../lib/session'
import type { Route } from '../lib/session'
import { useSubmissionWatcher } from '../lib/useSubmission'
import { SubmissionResult } from '../components/SubmissionResult'
import { Card, EmptyState, ErrorBanner, Icon, Pagination, Skeleton, StatusBadge } from '../components/ui'

const PAGE_SIZE = 20

function HistoryDetail({ id }: { id: string }) {
  const { titles } = useSession()
  const { submission, error, stopped, reload } = useSubmissionWatcher(id)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
    box.current?.scrollIntoView?.({ block: 'start', behavior: reduced ? 'auto' : 'smooth' })
  }, [id])
  return (
    <div ref={box} className="scroll-mt-20">
      <Card className="p-4 sm:p-6" aria-live="polite">
        {submission ? (
          <>
            <SubmissionResult submission={submission} error={error} stopped={stopped} onReload={() => void reload()} title={titles.get(submission.problemSlug) ?? submission.problemSlug} />
            <a href={routeHash({ name: 'problem', slug: submission.problemSlug })} className="btn-link mt-4">
              Mở lại bài tập
              <Icon name="arrowRight" />
            </a>
          </>
        ) : error ? (
          <ErrorBanner message={error} onRetry={() => void reload()} />
        ) : (
          <div className="space-y-3" role="status" aria-label="Đang tải chi tiết bài nộp">
            <Skeleton className="h-6 w-1/3" />
            <Skeleton className="h-16 w-full" />
          </div>
        )}
      </Card>
    </div>
  )
}

export function HistoryPage({ route }: { route: Extract<Route, { name: 'history' }> }) {
  const { api, navigate, titles } = useSession()
  const [data, setData] = useState<Page<Submission> | null>(null)
  const [retry, setRetry] = useState(0)
  const key = `${route.page}|${retry}`
  const [settled, setSettled] = useState<{ key: string; error: string }>({ key: '', error: '' })
  const loading = settled.key !== key
  const error = loading ? '' : settled.error
  const [, setTitlesVersion] = useState(0)
  const askedTitles = useRef(false)

  useEffect(() => {
    const controller = new AbortController()
    api<Page<Submission>>(`/submissions?page=${route.page}&pageSize=${PAGE_SIZE}`, controller.signal)
      .then((value) => {
        setData(value)
        setSettled({ key, error: '' })
        // The submission list only carries the problem slug; titles come from the real problem list.
        if (!askedTitles.current && value.data.some((s) => !titles.has(s.problemSlug))) {
          askedTitles.current = true
          api<Page<Problem>>('/problems?page=1&pageSize=100', controller.signal)
            .then((problems) => {
              for (const p of problems.data) titles.set(p.slug, p.title)
              setTitlesVersion((n) => n + 1)
            })
            .catch(() => {}) // titles are optional; the slug is shown instead
        }
      })
      .catch((e) => {
        if (controller.signal.aborted) return
        const message = errorMessage(e)
        if (message) setSettled({ key, error: message })
      })
    return () => controller.abort()
  }, [api, key, route.page, titles])

  const rows = data?.data ?? []
  const detailHref = (s: Submission) => routeHash({ name: 'history', page: route.page, id: s.id })
  const name = (s: Submission) => titles.get(s.problemSlug) ?? s.problemSlug

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-brand-soft text-brand-hover" aria-hidden="true">
          <Icon name="history" className="h-6 w-6" />
        </span>
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">Bài nộp của tôi</h1>
          <p className="text-muted">{data ? `${data.meta.total} bài nộp, mới nhất ở trên.` : 'Lịch sử nộp bài của tài khoản này.'}</p>
        </div>
      </div>

      <Card className="p-3 sm:p-5">
        <div aria-busy={loading}>
          {error ? (
            <ErrorBanner message={error} onRetry={() => setRetry((n) => n + 1)} />
          ) : loading && !data ? (
            <div className="space-y-2" role="status" aria-label="Đang tải lịch sử">
              {Array.from({ length: 5 }, (_, i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : rows.length === 0 ? (
            <EmptyState
              title="Chưa có bài nộp"
              action={
                <a href={routeHash(HOME)} className="btn-link">
                  Chọn một bài tập
                  <Icon name="arrowRight" />
                </a>
              }
            >
              Bài bạn nộp sẽ xuất hiện ở đây cùng kết quả chấm.
            </EmptyState>
          ) : (
            <div className={loading ? 'opacity-60 transition-opacity' : ''}>
              <table className="data-table hidden md:table">
                <caption className="sr-only">Lịch sử bài nộp, trang {route.page}</caption>
                <thead>
                  <tr>
                    <th scope="col">Bài tập</th>
                    <th scope="col">Ngôn ngữ</th>
                    <th scope="col">Kết quả</th>
                    <th scope="col" className="text-right">
                      Điểm
                    </th>
                    <th scope="col" className="text-right">
                      Test đạt
                    </th>
                    <th scope="col">Thời điểm nộp</th>
                    <th scope="col" className="w-10">
                      <span className="sr-only">Xem</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((s) => {
                    const selected = s.id === route.id
                    return (
                      <tr key={s.id} className={`cursor-pointer ${selected ? 'is-selected' : ''}`} onClick={() => navigate({ name: 'history', page: route.page, id: s.id })}>
                        <td>
                          <a href={detailHref(s)} className="font-semibold text-ink hover:text-brand" aria-current={selected ? 'true' : undefined} onClick={(e) => e.stopPropagation()}>
                            {name(s)}
                          </a>
                        </td>
                        <td>{languageNames[s.language] ?? s.language}</td>
                        <td>
                          <StatusBadge status={s.status} />
                        </td>
                        <td className="text-right font-semibold tabular-nums">{formatScore(s.score)}</td>
                        <td className="text-right tabular-nums">{s.totalCount ? `${s.passedCount ?? 0}/${s.totalCount}` : '—'}</td>
                        <td className="whitespace-nowrap text-sm text-muted">{formatDateTime(s.createdAt)}</td>
                        <td className="text-brand">
                          <Icon name="arrowRight" />
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              <ul className="space-y-2 md:hidden">
                {rows.map((s) => (
                  <li key={s.id}>
                    <a
                      href={detailHref(s)}
                      aria-current={s.id === route.id ? 'true' : undefined}
                      className={`flex items-center gap-3 rounded-2xl border p-4 ${s.id === route.id ? 'border-brand bg-brand-soft' : 'border-line bg-white hover:bg-cloud'}`}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold text-ink">{name(s)}</span>
                        <span className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted">
                          <StatusBadge status={s.status} />
                          <span>{languageNames[s.language] ?? s.language}</span>
                          <span className="tabular-nums">Điểm {formatScore(s.score)}</span>
                        </span>
                        <span className="mt-1 block text-xs text-muted">{formatDateTime(s.createdAt)}</span>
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
            <Pagination label="Phân trang lịch sử" page={route.page} pageSize={PAGE_SIZE} total={data.meta.total} disabled={loading} onPage={(page) => navigate({ name: 'history', page })} />
          </div>
        )}
      </Card>

      {route.id && <HistoryDetail key={route.id} id={route.id} />}
    </div>
  )
}
