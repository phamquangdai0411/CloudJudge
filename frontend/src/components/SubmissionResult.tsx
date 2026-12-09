import type { Submission } from '../lib/judge-api'
import { terminal } from '../lib/judge-api'
import { formatDateTime, formatKb, formatMs, formatScore, languageNames } from '../lib/format'
import { Button, ErrorBanner, Icon, StatusBadge } from './ui'

function Stat({ label, value, icon }: { label: string; value: string; icon?: 'clock' | 'memory' | 'check' }) {
  return (
    <div className="rounded-xl bg-cloud px-3 py-2">
      <dt className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-muted">
        {icon && <Icon name={icon} className="h-3.5 w-3.5" />}
        {label}
      </dt>
      <dd className="text-lg font-bold text-ink tabular-nums">{value}</dd>
    </div>
  )
}

/**
 * Verdict, score, limits used and per-test verdicts exactly as the API returns them.
 * Hidden-test input/expected/actual output is never part of the API response and is not shown.
 * Compiler output is rendered as plain text inside <pre>.
 */
export function SubmissionResult({ submission, error, stopped, onReload, title }: { submission: Submission; error?: string; stopped?: boolean; onReload?: () => void; title?: string }) {
  const pending = !terminal(submission.status)
  const tests = submission.testResults ?? []
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-bold text-ink">{title ?? 'Kết quả chấm'}</h2>
          <p className="break-all text-xs text-muted">
            Mã bài nộp: {submission.id}
            {submission.language && <> · {languageNames[submission.language] ?? submission.language}</>}
            {submission.createdAt && <> · {formatDateTime(submission.createdAt)}</>}
          </p>
        </div>
        <StatusBadge status={submission.status} size="lg" />
      </div>
      {pending && (
        <p className="flex items-center gap-2 rounded-xl bg-sky-50 px-3 py-2 text-sm text-sky-900">
          <Icon name="info" className="h-4 w-4 shrink-0" />
          Bài đang trong hàng đợi hoặc đang chấm; kết quả tự cập nhật.
        </p>
      )}
      {error && <ErrorBanner message={error} tone="warning" />}
      {stopped && <ErrorBanner message="Đã dừng tự cập nhật. Bấm “Tải lại kết quả” để kiểm tra tiếp." tone="warning" />}
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Điểm" value={formatScore(submission.score)} />
        <Stat label="Test đạt" value={submission.passedCount === null || submission.passedCount === undefined || !submission.totalCount ? '—' : `${submission.passedCount}/${submission.totalCount}`} icon="check" />
        <Stat label="Thời gian" value={formatMs(submission.maxTimeMs)} icon="clock" />
        <Stat label="Bộ nhớ" value={formatKb(submission.maxMemoryKb)} icon="memory" />
      </dl>
      {submission.compileOutput && (
        <div>
          <h3 className="mb-1 text-sm font-semibold text-ink">Thông báo biên dịch</h3>
          <pre className="code-block max-h-72 overflow-auto">
            <code>{submission.compileOutput}</code>
          </pre>
        </div>
      )}
      {submission.systemMessage && <ErrorBanner message={submission.systemMessage} tone="warning" />}
      {tests.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-line">
          <table className="data-table">
            <caption className="sr-only">Kết quả từng test</caption>
            <thead>
              <tr>
                <th scope="col">Test</th>
                <th scope="col">Kết quả</th>
                <th scope="col" className="text-right">
                  Thời gian
                </th>
                <th scope="col" className="text-right">
                  Bộ nhớ
                </th>
              </tr>
            </thead>
            <tbody>
              {tests.map((t) => (
                <tr key={t.order}>
                  <td className="font-semibold whitespace-nowrap">Test {t.order}</td>
                  <td>
                    <StatusBadge status={t.verdict} />
                  </td>
                  <td className="text-right tabular-nums whitespace-nowrap">{formatMs(t.timeMs)}</td>
                  <td className="text-right tabular-nums whitespace-nowrap">{formatKb(t.memoryKb)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {onReload && (
        <Button variant="secondary" size="sm" onClick={onReload}>
          <Icon name="refresh" />
          Tải lại kết quả
        </Button>
      )}
    </div>
  )
}
