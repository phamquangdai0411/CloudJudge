import { useEffect, useRef, useState } from 'react'
import { useSession } from './session'

/** Kiểu dữ liệu của GET /admin/ops/stream (backend/src/services/ops/monitor.ts, views.ts). */
export type SourceName = 'kubernetes' | 'prometheus' | 'redis' | 'database' | 'gatekeeper' | 'vault'
export interface SourceStatus { ok: boolean; configured: boolean; error: string | null; at: string }
export type EventSourceName = 'kubernetes' | 'autoscaling' | 'grading' | 'gatekeeper' | 'vault'
export interface OpsEvent {
  id: string
  at: string
  source: EventSourceName
  level: 'info' | 'warning' | 'error'
  title: string
  detail: string
  namespace?: string
  object?: string
  rule?: string
  count?: number
}
export interface PodView {
  namespace: string
  name: string
  component: string
  status: string
  healthy: boolean
  ready: number
  containers: number
  restarts: number
  lastRestartReason: string | null
  lastRestartAt: string | null
  startedAt: string | null
  runtimeClass: string | null
}
export interface WorkloadView { namespace: string; kind: string; name: string; desired: number; ready: number; available: number }
export interface HpaView {
  namespace: string
  name: string
  target: string
  managedBy: 'keda' | 'hpa'
  min: number
  max: number
  current: number
  desired: number
  lastScaleTime: string | null
  metrics: { name: string; current: string | null; target: string | null }[]
}
export interface ScaledObjectView {
  namespace: string
  name: string
  target: string
  min: number
  max: number
  pollingInterval: number
  cooldownPeriod: number
  ready: boolean
  active: boolean
  paused: boolean
  lastActiveTime: string | null
  triggers: { type: string; list: string | null; target: string | null }[]
}
export interface AutoscalingView {
  mode: 'keda' | 'hpa' | 'fixed'
  worker: { desired: number; ready: number; available: number } | null
  scaledObjects: ScaledObjectView[]
  hpas: HpaView[]
}
export interface GradingView {
  queue: { pending: number; inflight: number; dead: number; results: number }
  processing: { workerId: string; jobs: number; alive: boolean }[]
  db: { queued: number; running: number; finished1h: number; retried1h: number; systemErrors1h: number }
  recent: { id: string; problem: string; language: string; status: string; attempt: number; workerId: string | null; waitMs: number | null; gradingMs: number | null; finishedAt: string }[]
}
export interface ConstraintView {
  kind: string
  name: string
  enforcementAction: string
  totalViolations: number
  auditAt: string | null
  violations: { namespace: string; name: string; message: string }[]
}
export interface VaultAuditEntry { id: string; at: string; path: string; operation: string; kind: string; ok: boolean; error: string | null; client: string | null }
export interface VaultView {
  installed: boolean
  encryption: 'vault' | 'off'
  pod: { status: string; healthy: boolean } | null
  health: { initialized: boolean; sealed: boolean; standby: boolean; version: string } | null
  transit: Record<'encrypt' | 'decrypt' | 'login', { ok: number; error: number }>
  recent: VaultAuditEntry[]
  auditSeen: boolean
}
export interface OpsSnapshot {
  at: string
  instance: string
  intervalMs: number
  namespaces: string[]
  sources: Record<SourceName, SourceStatus>
  pods: PodView[]
  workloads: WorkloadView[]
  autoscaling: AutoscalingView | null
  grading: GradingView | null
  gatekeeper: { installed: boolean; pods: { name: string; status: string; healthy: boolean }[]; constraints: ConstraintView[] } | null
  vault: VaultView | null
}
export interface ChartSeries { name: string; points: [number, number | null][] }
export interface Chart { id: string; title: string; unit: string; series: ChartSeries[] }
export interface OpsCharts { at: string; rangeMinutes: number; stepSeconds: number; charts: Chart[]; error: string | null }

export type Connection = 'connecting' | 'live' | 'reconnecting' | 'error'
export interface OpsState {
  connection: Connection
  error: string | null
  snapshot: OpsSnapshot | null
  charts: OpsCharts | null
  /** Mới nhất trước, tối đa EVENT_LIMIT. */
  events: OpsEvent[]
  /** Lúc nhận dữ liệu gần nhất (đồng hồ trình duyệt). */
  receivedAt: number | null
}

export const EVENT_LIMIT = 300
const RETRY_MS = [1000, 3000, 5000, 10000]

/** Tách luồng SSE thành các bản tin { event, data }. Trả phần dư chưa đủ một bản tin. */
export function parseSse(buffer: string): { messages: { event: string; data: string }[]; rest: string } {
  const messages: { event: string; data: string }[] = []
  const blocks = buffer.replace(/\r\n/g, '\n').split('\n\n')
  const rest = blocks.pop() ?? ''
  for (const block of blocks) {
    let event = 'message'
    const data: string[] = []
    for (const line of block.split('\n')) {
      if (line.startsWith(':')) continue
      const colon = line.indexOf(':')
      const field = colon < 0 ? line : line.slice(0, colon)
      const value = colon < 0 ? '' : line.slice(colon + 1).replace(/^ /, '')
      if (field === 'event') event = value
      else if (field === 'data') data.push(value)
    }
    if (data.length > 0) messages.push({ event, data: data.join('\n') })
  }
  return { messages, rest }
}

/** Ghép sự kiện mới vào danh sách (mới nhất trước), bỏ trùng theo id. */
export function mergeEvents(current: OpsEvent[], incoming: OpsEvent[]): OpsEvent[] {
  const ids = new Set(current.map((e) => e.id))
  const fresh = incoming.filter((e) => !ids.has(e.id))
  if (fresh.length === 0) return current
  return [...fresh, ...current].sort((a, b) => b.at.localeCompare(a.at)).slice(0, EVENT_LIMIT)
}

/**
 * Mở luồng vận hành trực tiếp khi `enabled`; tự nối lại (1 s, 3 s, 5 s, 10 s...) khi mất kết nối hoặc máy chủ yêu cầu
 * xác thực lại (token sắp hết hạn: session.stream tự làm mới token).
 */
export function useOpsStream(enabled = true): OpsState {
  const { stream } = useSession()
  const streamRef = useRef(stream)
  useEffect(() => {
    streamRef.current = stream
  }, [stream])
  const [state, setState] = useState<OpsState>({ connection: 'connecting', error: null, snapshot: null, charts: null, events: [], receivedAt: null })

  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    let attempt = 0
    let timer: ReturnType<typeof setTimeout> | undefined

    const handle = (event: string, data: string) => {
      let payload: unknown
      try {
        payload = JSON.parse(data)
      } catch {
        return
      }
      if (event === 'snapshot') setState((s) => ({ ...s, connection: 'live', error: null, snapshot: payload as OpsSnapshot, receivedAt: Date.now() }))
      else if (event === 'charts') setState((s) => ({ ...s, charts: payload as OpsCharts }))
      else if (event === 'events') setState((s) => ({ ...s, events: mergeEvents(s.events, payload as OpsEvent[]) }))
    }

    const connect = async () => {
      let reconnect = true
      try {
        const response = await streamRef.current('/admin/ops/stream', controller.signal)
        if (!response.ok || !response.body) {
          const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null
          const message = body?.error?.message ?? `Máy chủ trả lỗi ${response.status}`
          // 403/503: lặp lại cũng không khác -> dừng, hiện lỗi
          reconnect = response.status >= 500 && response.status !== 503
          setState((s) => ({ ...s, connection: reconnect ? 'reconnecting' : 'error', error: message }))
        } else {
          attempt = 0
          const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
          let buffer = ''
          for (;;) {
            const { value, done } = await reader.read()
            if (done) break
            const parsed = parseSse(buffer + value)
            buffer = parsed.rest
            for (const m of parsed.messages) handle(m.event, m.data)
          }
        }
      } catch (error) {
        if (controller.signal.aborted) return
        if (error instanceof DOMException && error.name === 'AbortError') return
      }
      if (controller.signal.aborted || !reconnect) return
      setState((s) => (s.connection === 'error' ? s : { ...s, connection: 'reconnecting' }))
      timer = setTimeout(() => void connect(), RETRY_MS[Math.min(attempt++, RETRY_MS.length - 1)])
    }
    void connect()
    return () => {
      controller.abort()
      if (timer) clearTimeout(timer)
    }
  }, [enabled])

  return state
}
