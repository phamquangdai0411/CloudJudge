import type { CSSProperties } from 'react'
import type { Submission } from '../lib/judge-api'
import { terminal } from '../lib/judge-api'
import { formatDateTime, formatKb, formatMs, formatScore, languageNames, verdictNames } from '../lib/format'
import { Button, ErrorBanner, Icon, StatusBadge } from './ui'
import type { IconName } from './ui'
import { CloudPiece, Scene } from './scene/Art'
import { ART } from './scene/assets'
import type { ArtName } from './scene/assets'

type Tone = 'ok' | 'bad' | 'warn' | 'wait' | 'sys'
const VERDICT: Record<string, { tone: Tone; title?: string; text: string; art?: ArtName }> = {
  queued: { tone: 'wait', text: 'Bài đang trong hàng đợi hoặc đang chấm; kết quả tự cập nhật.' },
  running: { tone: 'wait', text: 'Bài đang trong hàng đợi hoặc đang chấm; kết quả tự cập nhật.' },
  accepted: { tone: 'ok', title: 'Đúng đáp án', text: 'Bài nộp vượt qua tất cả các test.', art: 'medal' },
  wrong_answer: { tone: 'bad', text: 'Kết quả không đúng với một hoặc nhiều test.', art: 'errorX' },
  runtime_error: { tone: 'bad', text: 'Chương trình dừng bất thường khi chạy.', art: 'errorX' },
  compile_error: { tone: 'warn', text: 'Mã nguồn không biên dịch được. Xem thông báo bên dưới.', art: 'warning' },
  time_limit_exceeded: { tone: 'warn', text: 'Chương trình chạy quá giới hạn thời gian của bài.', art: 'warning' },
  memory_limit_exceeded: { tone: 'warn', text: 'Chương trình dùng quá giới hạn bộ nhớ của bài.', art: 'warning' },
  output_limit_exceeded: { tone: 'warn', text: 'Chương trình in ra quá nhiều dữ liệu.', art: 'warning' },
  system_error: { tone: 'sys', text: 'Hệ thống chấm gặp lỗi khi chấm bài này.', art: 'warning' },
}
const TITLE_COLOR: Record<Tone, string> = { ok: 'text-green-800', bad: 'text-red-700', warn: 'text-amber-800', wait: 'text-brand-hover', sys: 'text-slate-700' }

function Stat({ label, value, icon }: { label: string; value: string; icon: IconName }) {
  return (
    <div className="flex items-center gap-2.5 rounded-2xl bg-white/85 px-3 py-2.5 shadow-sm ring-1 ring-white">
      <Icon name={icon} className="h-5 w-5 shrink-0 text-brand" />
      <div className="min-w-0">
        <dt className="text-xs font-semibold text-muted">{label}</dt>
        <dd className="text-lg font-extrabold leading-tight text-ink tabular-nums">{value}</dd>
      </div>
    </div>
  )
}

/** Art for the verdict panel. Accepted pops in with a few sparkles; pending shows a cloud with moving dots. */
function VerdictArt({ status, art }: { status: string; art?: ArtName }) {
  if (!art) {
    return (
      <Scene ratio="200 / 130" className="w-28 shrink-0 sm:w-32">
        <CloudPiece variant={1} className="left-0 top-[22%] w-full" />
        <span className="grading-dots absolute left-[34%] top-[52%] text-brand">
          <span />
          <span />
          <span />
        </span>
      </Scene>
    )
  }
  return (
    <Scene ratio="200 / 175" className="w-28 shrink-0 sm:w-32">
      <CloudPiece variant={2} className="left-0 top-[40%] w-full" motion="none" />
      <span className="pop absolute left-[22%] top-0 block w-[56%]">
        <img src={ART[art]} alt="" draggable={false} className={`art-shadow block h-auto w-full ${status === 'accepted' ? 'art-bob' : ''}`} />
        {status === 'accepted' &&
          [
            { left: '-10%', top: '10%', sx: '-14px', sy: '-16px' },
            { left: '96%', top: '4%', sx: '16px', sy: '-14px' },
            { left: '84%', top: '78%', sx: '14px', sy: '10px' },
            { left: '0%', top: '74%', sx: '-12px', sy: '12px' },
          ].map((p, i) => <span key={i} className="sparkle" style={{ left: p.left, top: p.top, '--sx': p.sx, '--sy': p.sy } as CSSProperties} />)}
      </span>
    </Scene>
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
  const verdict = VERDICT[submission.status] ?? { tone: 'sys' as const, text: 'Trạng thái chưa được hỗ trợ hiển thị.' }
  const heading = verdict.title ?? verdictNames[submission.status] ?? submission.status
  return (
    <div className="space-y-4">
      <div className="min-w-0">
        <h2 className="flex items-center gap-2 text-lg font-bold text-ink">
          <Icon name="clipboard" className="h-5 w-5 text-brand" />
          {title ?? 'Kết quả chấm'}
        </h2>
        <p className="break-all text-xs text-muted">
          Mã bài nộp: {submission.id}
          {submission.language && <> · {languageNames[submission.language] ?? submission.language}</>}
          {submission.createdAt && <> · {formatDateTime(submission.createdAt)}</>}
        </p>
      </div>

      <div className={`verdict-panel verdict-${verdict.tone} p-4 sm:p-5`}>
        <div className="flex items-center gap-4">
          <VerdictArt key={submission.status} status={submission.status} art={verdict.art} />
          <div className="min-w-0">
            <p className={`text-2xl font-extrabold tracking-tight sm:text-3xl ${TITLE_COLOR[verdict.tone]}`}>{heading}</p>
            <p className={`mt-1 flex items-center gap-2 text-sm ${pending ? 'text-sky-900' : 'text-ink'}`}>
              {pending && <Icon name="info" className="h-4 w-4 shrink-0" />}
              {verdict.text}
            </p>
          </div>
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Stat label="Điểm" value={formatScore(submission.score)} icon="chart" />
          <Stat label="Test đạt" value={submission.passedCount === null || submission.passedCount === undefined || !submission.totalCount ? '—' : `${submission.passedCount}/${submission.totalCount}`} icon="check" />
          <Stat label="Thời gian" value={formatMs(submission.maxTimeMs)} icon="clock" />
          <Stat label="Bộ nhớ" value={formatKb(submission.maxMemoryKb)} icon="memory" />
        </dl>
      </div>

      {error && <ErrorBanner message={error} tone="warning" />}
      {stopped && <ErrorBanner message="Đã dừng tự cập nhật. Bấm “Tải lại kết quả” để kiểm tra tiếp." tone="warning" />}
      {submission.compileOutput && (
        <div className="overflow-hidden rounded-2xl border border-line">
          <h3 className="flex items-center gap-2 bg-[#e6f0fd] px-4 py-2 text-sm font-bold text-ink">
            <Icon name="code" className="h-4 w-4 text-brand" />
            Thông báo biên dịch
          </h3>
          <pre className="max-h-72 overflow-auto bg-editor px-4 py-3 font-mono text-sm leading-relaxed text-slate-100">
            <code>{submission.compileOutput}</code>
          </pre>
        </div>
      )}
      {submission.systemMessage && <ErrorBanner message={submission.systemMessage} tone="warning" />}
      {tests.length > 0 && (
        <div>
          <h3 className="mb-2 text-sm font-bold text-ink">Kết quả từng test</h3>
          <div className="overflow-x-auto rounded-2xl border border-line">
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
