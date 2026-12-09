import { useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { LineChart } from '../components/LineChart'
import { SERIES_COLORS } from '../lib/chart'
import { Card, ErrorBanner, Icon, Skeleton, StatusBadge } from '../components/ui'
import type { IconName } from '../components/ui'
import { formatMs, languageNames } from '../lib/format'
import { useOpsStream } from '../lib/ops'
import type { Chart, EventSourceName, OpsEvent, OpsSnapshot, PodView, SourceName } from '../lib/ops'

/**
 * Vận hành trực tiếp: trạng thái cụm, co giãn Worker, chấm bài, biểu đồ Prometheus, Gatekeeper, Vault và dòng sự kiện.
 * Dữ liệu được máy chủ đẩy qua SSE (GET /admin/ops/stream); trang không tự hỏi lại.
 */

const time = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleTimeString('vi-VN') : '—')
const SOURCE_LABEL: Record<SourceName, string> = {
  kubernetes: 'Kubernetes API',
  prometheus: 'Prometheus',
  redis: 'Redis',
  database: 'CSDL',
  gatekeeper: 'Gatekeeper',
  vault: 'Vault',
}
const EVENT_SOURCE: Record<EventSourceName, string> = {
  kubernetes: 'Kubernetes',
  autoscaling: 'Co giãn',
  grading: 'Chấm bài',
  gatekeeper: 'Gatekeeper',
  vault: 'Vault',
}
const LEVEL: Record<OpsEvent['level'], { label: string; tone: string; icon: IconName }> = {
  info: { label: 'Thông tin', tone: 'bg-sky-50 text-sky-900 ring-sky-200', icon: 'info' },
  warning: { label: 'Cảnh báo', tone: 'bg-amber-50 text-amber-950 ring-amber-300', icon: 'alert' },
  error: { label: 'Lỗi', tone: 'bg-red-50 text-red-900 ring-red-200', icon: 'x' },
}
/** Màu cố định theo thành phần (không đổi khi số chuỗi thay đổi). */
const COMPONENT_COLOR: Record<string, string> = {
  backend: SERIES_COLORS[0]!,
  'grading-worker': SERIES_COLORS[1]!,
  postgres: SERIES_COLORS[2]!,
  redis: SERIES_COLORS[3]!,
  frontend: SERIES_COLORS[4]!,
  vault: SERIES_COLORS[5]!,
  'gatekeeper-controller-manager': SERIES_COLORS[6]!,
  'gatekeeper-audit': SERIES_COLORS[7]!,
}
const componentColor = (name: string, i: number) => COMPONENT_COLOR[name] ?? SERIES_COLORS[i] ?? '#8a94a3'

function Health({ ok, label, children }: { ok: boolean | null; label: string; children?: ReactNode }) {
  const tone = ok === null ? 'bg-slate-100 text-slate-800 ring-slate-300' : ok ? 'bg-green-50 text-green-800 ring-green-200' : 'bg-red-50 text-red-900 ring-red-200'
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-sm font-semibold ring-1 ring-inset ${tone}`}>
      <Icon name={ok === null ? 'info' : ok ? 'check' : 'alert'} className="h-3.5 w-3.5" />
      {label}
      {children}
    </span>
  )
}

function Tile({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="card p-4">
      <dt className="text-sm font-semibold text-muted">{label}</dt>
      <dd className="mt-1 text-3xl font-extrabold tabular-nums text-ink">{value}</dd>
      {hint && <dd className="mt-1 text-sm text-muted">{hint}</dd>}
    </div>
  )
}

function Section({ title, icon, children, aside }: { title: string; icon: IconName; children: ReactNode; aside?: ReactNode }) {
  return (
    <Card className="p-3 sm:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-xl font-extrabold text-ink">
          <Icon name={icon} className="h-5 w-5 text-brand" />
          {title}
        </h2>
        {aside}
      </div>
      {children}
    </Card>
  )
}

function chartOf(charts: Chart[] | undefined, id: string): Chart | undefined {
  return charts?.find((c) => c.id === id)
}

function ConnectionBar({ state }: { state: ReturnType<typeof useOpsStream> }) {
  const { connection, snapshot } = state
  const live = connection === 'live'
  return (
    <div className="card flex flex-wrap items-center gap-x-4 gap-y-2 p-3 sm:p-4" role="status" aria-live="polite">
      <span className="flex items-center gap-2 font-bold text-ink">
        <span className={`relative flex h-3 w-3`} aria-hidden="true">
          {live && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-green-400 opacity-60 motion-reduce:hidden" />}
          <span className={`relative inline-flex h-3 w-3 rounded-full ${live ? 'bg-green-600' : connection === 'error' ? 'bg-red-600' : 'bg-amber-500'}`} />
        </span>
        {live ? 'Đang cập nhật trực tiếp' : connection === 'connecting' ? 'Đang kết nối…' : connection === 'reconnecting' ? 'Mất kết nối, đang nối lại…' : 'Không kết nối được'}
      </span>
      {snapshot && (
        <span className="text-sm text-muted">
          Cập nhật lúc {time(snapshot.at)} · mỗi {Math.round(snapshot.intervalMs / 1000)} giây · máy chủ {snapshot.instance}
        </span>
      )}
      {snapshot && (
        <ul className="flex flex-wrap gap-2" aria-label="Nguồn dữ liệu">
          {(Object.keys(SOURCE_LABEL) as SourceName[]).map((key) => {
            const s = snapshot.sources[key]
            return (
              <li key={key} title={s.error ?? 'Đọc được'}>
                <Health ok={s.configured ? s.ok : null} label={SOURCE_LABEL[key]} />
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

function SourceProblems({ snapshot }: { snapshot: OpsSnapshot }) {
  const problems = (Object.keys(SOURCE_LABEL) as SourceName[])
    .map((k) => ({ k, s: snapshot.sources[k] }))
    .filter(({ s }) => !s.ok && s.error)
  if (problems.length === 0) return null
  return (
    <ul className="space-y-2">
      {problems.map(({ k, s }) => (
        <li key={k}>
          <ErrorBanner tone={s.configured ? 'error' : 'warning'} message={`${SOURCE_LABEL[k]}: ${s.error}`} />
        </li>
      ))}
    </ul>
  )
}

function Overview({ snapshot }: { snapshot: OpsSnapshot }) {
  const pods = snapshot.pods
  const healthy = pods.filter((p) => p.healthy).length
  const restarts = pods.reduce((n, p) => n + p.restarts, 0)
  const worker = snapshot.autoscaling?.worker
  const g = snapshot.grading
  const violations = snapshot.gatekeeper?.constraints.reduce((n, c) => n + c.totalViolations, 0) ?? 0
  const v = snapshot.vault
  const vaultText = !v?.installed ? 'Dừng' : !v.health ? (v.pod?.healthy ? 'Chạy' : 'Lỗi') : v.health.sealed ? 'Sealed' : 'Sẵn sàng'
  return (
    <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
      <Tile label="Pod sẵn sàng" value={`${healthy}/${pods.length}`} hint={`${restarts} lần khởi động lại (tổng)`} />
      <Tile label="Worker sẵn sàng / mong muốn" value={worker ? `${worker.ready}/${worker.desired}` : '—'} hint={snapshot.autoscaling ? MODE[snapshot.autoscaling.mode] : undefined} />
      <Tile label="Bài đang chờ" value={g ? g.queue.pending : '—'} hint={g ? `${g.queue.inflight} job đang giữ` : undefined} />
      <Tile label="Đang chấm" value={g ? g.db.running : '—'} hint={g ? `${g.db.finished1h} bài xong trong 1 giờ` : undefined} />
      <Tile label="Vi phạm Gatekeeper" value={snapshot.gatekeeper?.installed ? violations : '—'} hint={snapshot.gatekeeper?.installed ? 'theo lần audit gần nhất' : 'Gatekeeper không chạy'} />
      <Tile label="Vault" value={vaultText} hint={v ? (v.encryption === 'vault' ? 'Đang mã hoá mã nguồn' : 'Backend chưa dùng Vault') : undefined} />
    </dl>
  )
}

const MODE: Record<'keda' | 'hpa' | 'fixed', string> = {
  keda: 'KEDA theo hàng đợi',
  hpa: 'HPA theo CPU',
  fixed: 'Số bản sao cố định',
}

function Autoscaling({ snapshot, charts }: { snapshot: OpsSnapshot; charts: Chart[] | undefined }) {
  const a = snapshot.autoscaling
  const workers = chartOf(charts, 'workers')
  const queue = chartOf(charts, 'queue')
  return (
    <Section title="Co giãn Worker" icon="layers" aside={a && <Health ok={a.mode === 'keda' ? true : null} label={MODE[a.mode]} />}>
      {!a ? (
        <p className="text-muted">Chưa đọc được Kubernetes API.</p>
      ) : (
        <div className="space-y-4">
          {a.mode !== 'keda' && (
            <p className="rounded-xl bg-cloud p-3 text-sm text-ink">
              Worker hiện không do KEDA điều khiển{a.mode === 'hpa' ? ' mà do HPA theo CPU' : ''}. KEDA operator vẫn chạy trong namespace keda;
              khi áp dụng ScaledObject (overlay keda), số Worker sẽ theo độ dài hàng đợi, từ 0 đến 5.
            </p>
          )}
          {a.scaledObjects.map((s) => (
            <div key={s.name} className="rounded-xl border border-line p-3">
              <p className="flex flex-wrap items-center gap-2 font-bold text-ink">
                ScaledObject {s.name}
                <Health ok={s.ready} label={s.ready ? 'Sẵn sàng' : 'Chưa sẵn sàng'} />
                <Health ok={s.active ? true : null} label={s.active ? 'Đang kích hoạt' : 'Không hoạt động (có thể về 0)'} />
                {s.paused && <Health ok={false} label="Tạm dừng" />}
              </p>
              <p className="mt-1 text-sm text-muted">
                {s.min}–{s.max} Worker · hỏi hàng đợi mỗi {s.pollingInterval} s · chờ {s.cooldownPeriod} s trước khi về 0
                {s.lastActiveTime && <> · hoạt động gần nhất {time(s.lastActiveTime)}</>}
              </p>
              <ul className="mt-1 text-sm text-ink">
                {s.triggers.map((t, i) => (
                  <li key={i}>
                    Trigger {t.type}: <code>{t.list ?? '—'}</code>, mục tiêu {t.target ?? '—'} job/Worker
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {a.hpas.length > 0 && (
            <div className="overflow-x-auto rounded-2xl border border-line">
              <table className="data-table">
                <thead><tr><th>Autoscaler</th><th>Đích</th><th>Hiện tại → mong muốn</th><th>Giới hạn</th><th>Chỉ số (hiện tại / mục tiêu)</th></tr></thead>
                <tbody>
                  {a.hpas.map((h) => (
                    <tr key={`${h.namespace}/${h.name}`}>
                      <td>{h.name}<span className="block text-xs text-muted">{h.managedBy === 'keda' ? 'do KEDA tạo' : 'HPA'}</span></td>
                      <td>{h.target}</td>
                      <td className="tabular-nums">{h.current} → {h.desired}</td>
                      <td className="tabular-nums">{h.min}–{h.max}</td>
                      <td className="text-sm">{h.metrics.map((m) => `${m.name}: ${m.current ?? '—'} / ${m.target ?? '—'}`).join('; ') || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="grid gap-4 xl:grid-cols-2">
            {workers ? <LineChart title={workers.title} unit={workers.unit} series={workers.series} /> : <ChartPlaceholder />}
            {queue ? <LineChart title={queue.title} unit={queue.unit} series={queue.series} /> : <ChartPlaceholder />}
          </div>
        </div>
      )}
    </Section>
  )
}

function ChartPlaceholder() {
  return <Skeleton className="h-[180px] w-full" />
}

function Grading({ snapshot }: { snapshot: OpsSnapshot }) {
  const g = snapshot.grading
  return (
    <Section title="Chấm bài" icon="cpu">
      {!g ? (
        <p className="text-muted">Chưa đọc được Redis/CSDL.</p>
      ) : (
        <div className="space-y-4">
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              ['Chờ trong hàng đợi', g.queue.pending],
              ['Job đang giữ', g.queue.inflight],
              ['Job lỗi (dead)', g.queue.dead],
              ['Kết quả chờ ghi', g.queue.results],
              ['Bài queued (CSDL)', g.db.queued],
              ['Bài running (CSDL)', g.db.running],
              ['Chấm lại trong 1 giờ', g.db.retried1h],
              ['Lỗi hệ thống trong 1 giờ', g.db.systemErrors1h],
            ].map(([label, value]) => (
              <div key={label} className="rounded-xl bg-cloud p-3">
                <dt className="text-xs font-semibold text-muted">{label}</dt>
                <dd className="text-2xl font-extrabold tabular-nums text-ink">{value}</dd>
              </div>
            ))}
          </dl>
          <div>
            <h3 className="mb-2 font-bold text-ink">Worker đang giữ job</h3>
            {g.processing.length === 0 ? (
              <p className="text-sm text-muted">Không Worker nào đang giữ job.</p>
            ) : (
              <ul className="flex flex-wrap gap-2">
                {g.processing.map((p) => (
                  <li key={p.workerId}>
                    <Health ok={p.alive} label={`${p.workerId}: ${p.jobs} job`}>{!p.alive && <span>· mất heartbeat</span>}</Health>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <h3 className="mb-2 font-bold text-ink">Kết quả gần nhất</h3>
            {g.recent.length === 0 ? (
              <p className="text-sm text-muted">Chưa có bài nào chấm xong trong 24 giờ qua.</p>
            ) : (
              <div className="overflow-x-auto rounded-2xl border border-line">
                <table className="data-table min-w-[34rem]">
                  <thead><tr><th>Lúc</th><th>Bài</th><th>Kết quả</th><th>Chờ</th><th>Chấm</th></tr></thead>
                  <tbody>
                    {g.recent.map((r) => (
                      <tr key={`${r.id}:${r.attempt}`}>
                        <td className="tabular-nums">{time(r.finishedAt)}</td>
                        <td>{r.problem}<span className="block text-xs text-muted">{languageNames[r.language] ?? r.language}{r.attempt > 1 ? ` · lần ${r.attempt}` : ''}{r.workerId ? ` · ${r.workerId}` : ''}</span></td>
                        <td><StatusBadge status={r.status} /></td>
                        <td className="tabular-nums">{formatMs(r.waitMs)}</td>
                        <td className="tabular-nums">{formatMs(r.gradingMs)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </Section>
  )
}

function Metrics({ state }: { state: ReturnType<typeof useOpsStream> }) {
  const charts = state.charts
  const ids = ['cpu', 'memory', 'throughput', 'wait', 'grading']
  return (
    <Section
      title="Biểu đồ Prometheus"
      icon="chart"
      aside={charts && <span className="text-sm text-muted">{charts.rangeMinutes} phút gần nhất · bước {charts.stepSeconds} s · cập nhật {time(charts.at)}</span>}
    >
      {charts?.error && <div className="mb-3"><ErrorBanner tone="warning" message={`Một số truy vấn lỗi: ${charts.error}`} /></div>}
      <div className="grid gap-6 lg:grid-cols-2">
        {ids.map((id) => {
          const c = chartOf(charts?.charts, id)
          if (!c) return <ChartPlaceholder key={id} />
          return (
            <LineChart
              key={id}
              title={c.title}
              unit={c.unit}
              series={c.series}
              colorOf={id === 'cpu' || id === 'memory' ? componentColor : undefined}
              empty={id === 'wait' || id === 'grading' ? 'Không có bài nào được chấm trong khoảng này.' : undefined}
            />
          )
        })}
      </div>
    </Section>
  )
}

function Pods({ pods }: { pods: PodView[] }) {
  const [problemsOnly, setProblemsOnly] = useState(false)
  const shown = problemsOnly ? pods.filter((p) => !p.healthy || p.restarts > 0) : pods
  const namespaces = [...new Set(shown.map((p) => p.namespace))]
  return (
    <Section
      title="Kubernetes: Pod"
      icon="server"
      aside={
        <label className="flex items-center gap-2 text-sm font-semibold text-ink">
          <input type="checkbox" className="h-4 w-4" checked={problemsOnly} onChange={(e) => setProblemsOnly(e.target.checked)} />
          Chỉ Pod có vấn đề hoặc đã khởi động lại
        </label>
      }
    >
      {shown.length === 0 ? (
        <p className="text-muted">{problemsOnly ? 'Không Pod nào có vấn đề.' : 'Không có Pod.'}</p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-line">
          <table className="data-table min-w-[52rem]">
            <thead><tr><th>Pod</th><th>Trạng thái</th><th>Sẵn sàng</th><th>Khởi động lại</th><th>Lần dừng gần nhất</th><th>Chạy từ</th></tr></thead>
            {namespaces.map((ns) => (
              <tbody key={ns}>
                <tr><th colSpan={6} scope="colgroup" className="bg-cloud text-left text-sm">Namespace {ns}</th></tr>
                {shown.filter((p) => p.namespace === ns).map((p) => (
                  <tr key={p.name}>
                    <td className="break-all">{p.name}{p.runtimeClass && <span className="block text-xs text-muted">runtime {p.runtimeClass}</span>}</td>
                    <td><Health ok={p.status === 'Completed' ? null : p.healthy} label={p.status} /></td>
                    <td className="tabular-nums">{p.ready}/{p.containers}</td>
                    <td className="tabular-nums">{p.restarts}</td>
                    <td className="text-sm">{p.lastRestartReason ? `${p.lastRestartReason} lúc ${time(p.lastRestartAt)}` : '—'}</td>
                    <td className="text-sm tabular-nums">{p.startedAt ? new Date(p.startedAt).toLocaleString('vi-VN') : '—'}</td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      )}
    </Section>
  )
}

function Gatekeeper({ snapshot, events }: { snapshot: OpsSnapshot; events: OpsEvent[] }) {
  const gk = snapshot.gatekeeper
  const denials = events.filter((e) => e.source === 'gatekeeper').slice(0, 8)
  return (
    <Section title="Gatekeeper" icon="shield" aside={gk && <Health ok={gk.installed ? gk.pods.every((p) => p.healthy) : null} label={gk.installed ? 'Đang chạy' : 'Không chạy'} />}>
      {!gk ? (
        <p className="text-muted">Chưa đọc được Kubernetes API.</p>
      ) : (
        <div className="space-y-4">
          {gk.pods.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {gk.pods.map((p) => <li key={p.name}><Health ok={p.healthy} label={`${p.name}: ${p.status}`} /></li>)}
            </ul>
          )}
          {gk.constraints.length === 0 ? (
            <p className="text-sm text-muted">Không có luật (Constraint) nào.</p>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-line">
              <table className="data-table">
                <thead><tr><th>Luật</th><th>Hành động</th><th>Vi phạm (audit)</th><th>Audit lúc</th></tr></thead>
                <tbody>
                  {gk.constraints.map((c) => (
                    <tr key={c.name}>
                      <td>{c.name}<span className="block text-xs text-muted">{c.kind}</span></td>
                      <td>{c.enforcementAction === 'deny' ? 'Từ chối' : c.enforcementAction}</td>
                      <td className="tabular-nums">
                        {c.totalViolations}
                        {c.violations.map((v) => <span key={v.name} className="block text-xs text-muted">{v.namespace}/{v.name}: {v.message}</span>)}
                      </td>
                      <td className="tabular-nums">{time(c.auditAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div>
            <h3 className="mb-2 font-bold text-ink">Từ chối và vi phạm gần đây</h3>
            {denials.length === 0 ? <p className="text-sm text-muted">Chưa có sự kiện từ chối nào trong 1 giờ qua.</p> : <EventList events={denials} compact />}
          </div>
        </div>
      )}
    </Section>
  )
}

function Vault({ snapshot, events }: { snapshot: OpsSnapshot; events: OpsEvent[] }) {
  const v = snapshot.vault
  const errors = events.filter((e) => e.source === 'vault' && e.level !== 'info').slice(0, 6)
  const ops = v ? (['encrypt', 'decrypt', 'login'] as const) : []
  const OP: Record<string, string> = { encrypt: 'Mã hoá', decrypt: 'Giải mã', login: 'Đăng nhập', other: 'Khác' }
  return (
    <Section
      title="Vault"
      icon="lock"
      aside={v && <Health ok={!v.installed ? null : v.health ? !v.health.sealed : (v.pod?.healthy ?? false)} label={!v.installed ? 'Không chạy' : v.health?.sealed ? 'Sealed' : v.health ? `Unsealed · ${v.health.version}` : (v.pod?.status ?? '—')} />}
    >
      {!v ? (
        <p className="text-muted">Chưa đọc được Kubernetes API.</p>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-ink">
            {v.encryption === 'vault'
              ? 'Backend mã hoá mã nguồn bài nộp bằng Vault Transit trước khi ghi CSDL và giải mã khi gửi cho Worker.'
              : 'Backend đang chạy SOURCE_ENCRYPTION=off: mã nguồn không đi qua Vault.'}
          </p>
          <div className="overflow-x-auto rounded-2xl border border-line">
            <table className="data-table">
              <thead><tr><th>Thao tác (15 phút, mọi client)</th><th>Thành công</th><th>Lỗi</th></tr></thead>
              <tbody>
                {ops.map((op) => (
                  <tr key={op}><td>{OP[op]}</td><td className="tabular-nums">{v.transit[op].ok}</td><td className="tabular-nums">{v.transit[op].error}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          {!v.auditSeen && v.installed && <p className="text-sm text-muted">Chưa thấy bản ghi audit nào trong 15 phút qua.</p>}
          {v.recent.length > 0 && (
            <div>
              <h3 className="mb-2 font-bold text-ink">Thao tác gần nhất</h3>
              <ul className="space-y-1 text-sm">
                {v.recent.slice(0, 6).map((e) => (
                  <li key={e.id} className="flex flex-wrap items-center gap-2">
                    <span className="tabular-nums text-muted">{time(e.at)}</span>
                    <Health ok={e.ok} label={OP[e.kind] ?? e.kind} />
                    <code className="break-all">{e.path}</code>
                    {e.client && <span className="text-muted">{e.client}</span>}
                    {e.error && <span className="text-red-800">{e.error}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div>
            <h3 className="mb-2 font-bold text-ink">Lỗi quyền và lỗi Vault</h3>
            {errors.length === 0 ? <p className="text-sm text-muted">Không có lỗi trong 1 giờ qua.</p> : <EventList events={errors} compact />}
          </div>
        </div>
      )}
    </Section>
  )
}

function EventRow({ e, compact }: { e: OpsEvent; compact?: boolean }) {
  const level = LEVEL[e.level]
  return (
    <li className="flex gap-3 py-2">
      <span className="w-20 shrink-0 pt-0.5 text-sm tabular-nums text-muted">{time(e.at)}</span>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2">
          <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold ring-1 ring-inset ${level.tone}`}>
            <Icon name={level.icon} className="h-3 w-3" />
            {level.label}
          </span>
          {!compact && <span className="text-xs font-bold uppercase tracking-wide text-muted">{EVENT_SOURCE[e.source]}</span>}
          <span className="font-bold text-ink">{e.title}</span>
          {e.rule && <code className="rounded bg-cloud px-1.5 text-sm">{e.rule}</code>}
          {(e.count ?? 1) > 1 && <span className="text-xs text-muted">×{e.count}</span>}
        </p>
        {e.detail && <p className="break-words text-sm text-ink">{e.detail}</p>}
        {(e.object || e.namespace) && <p className="text-xs text-muted">{[e.namespace, e.object].filter(Boolean).join(' · ')}</p>}
      </div>
    </li>
  )
}

function EventList({ events, compact }: { events: OpsEvent[]; compact?: boolean }) {
  return (
    <ul className="divide-y divide-line">
      {events.map((e) => <EventRow key={e.id} e={e} compact={compact} />)}
    </ul>
  )
}

function EventFeed({ events }: { events: OpsEvent[] }) {
  const [source, setSource] = useState<EventSourceName | 'all'>('all')
  const [problemsOnly, setProblemsOnly] = useState(false)
  const shown = useMemo(
    () => events.filter((e) => (source === 'all' || e.source === source) && (!problemsOnly || e.level !== 'info')).slice(0, 100),
    [events, source, problemsOnly],
  )
  const options: [EventSourceName | 'all', string][] = [['all', 'Tất cả'], ...(Object.entries(EVENT_SOURCE) as [EventSourceName, string][])]
  return (
    <Section title="Dòng sự kiện" icon="history" aside={<span className="text-sm text-muted">{events.length} sự kiện trong 1 giờ (tối đa 300)</span>}>
      <div className="mb-3 flex flex-wrap items-center gap-2" role="group" aria-label="Lọc theo nguồn">
        {options.map(([id, label]) => (
          <button
            key={id}
            type="button"
            className="pill min-h-9"
            aria-pressed={source === id}
            aria-current={source === id ? 'page' : undefined}
            onClick={() => setSource(id)}
          >
            {label}
          </button>
        ))}
        <label className="ml-auto flex items-center gap-2 text-sm font-semibold text-ink">
          <input type="checkbox" className="h-4 w-4" checked={problemsOnly} onChange={(e) => setProblemsOnly(e.target.checked)} />
          Chỉ cảnh báo và lỗi
        </label>
      </div>
      {shown.length === 0 ? (
        <p className="text-muted">Chưa có sự kiện phù hợp. Sự kiện mới sẽ hiện ở đây ngay khi phát sinh.</p>
      ) : (
        <div role="log" aria-live="off" aria-label="Sự kiện vận hành, mới nhất trước" className="max-h-[32rem] overflow-y-auto pr-1">
          <EventList events={shown} />
        </div>
      )}
    </Section>
  )
}

export function OpsTab() {
  const state = useOpsStream()
  const { snapshot, events, error, connection } = state
  return (
    <div className="space-y-5">
      <ConnectionBar state={state} />
      {error && <ErrorBanner message={error} tone={connection === 'error' ? 'error' : 'warning'} />}
      {!snapshot ? (
        connection !== 'error' && (
          <div className="space-y-3" role="status" aria-label="Đang tải trạng thái vận hành">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-64 w-full" />
          </div>
        )
      ) : (
        <>
          <SourceProblems snapshot={snapshot} />
          <Overview snapshot={snapshot} />
          <div className="grid gap-5 2xl:grid-cols-2">
            <Autoscaling snapshot={snapshot} charts={state.charts?.charts} />
            <Grading snapshot={snapshot} />
          </div>
          <Metrics state={state} />
          <EventFeed events={events} />
          <div className="grid gap-5 xl:grid-cols-2">
            <Gatekeeper snapshot={snapshot} events={events} />
            <Vault snapshot={snapshot} events={events} />
          </div>
          <Pods pods={snapshot.pods} />
          <p className="text-sm text-muted">
            Máy chủ chỉ đọc (không có quyền sửa cụm). Thông điệp sự kiện và log đã được lọc mật khẩu/token trước khi gửi.
            NetworkPolicy không ghi log từng kết nối nên trang không hiện kết nối bị chặn; số liệu k6 chỉ có khi đang chạy thử tải
            (xem ở biểu đồ tốc độ chấm và hàng đợi).
          </p>
        </>
      )}
    </div>
  )
}
