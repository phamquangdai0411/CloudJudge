import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { mergeEvents, parseSse } from '../lib/ops'
import type { OpsEvent, OpsSnapshot } from '../lib/ops'

beforeEach(() => {
  window.history.replaceState(null, '', '/')
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('parseSse', () => {
  it('tách bản tin, bỏ dòng chú thích, giữ phần dư chưa trọn', () => {
    const { messages, rest } = parseSse(': ping\n\nevent: snapshot\ndata: {"a":1}\n\nevent: events\ndata: [1,\ndata: 2]\n\nevent: cha')
    expect(messages).toEqual([
      { event: 'snapshot', data: '{"a":1}' },
      { event: 'events', data: '[1,\n2]' },
    ])
    expect(rest).toBe('event: cha')
  })
})

describe('mergeEvents', () => {
  const ev = (id: string, at: string): OpsEvent => ({ id, at, source: 'kubernetes', level: 'info', title: id, detail: '' })
  it('bỏ trùng theo id, xếp mới nhất trước, giới hạn 300', () => {
    const a = mergeEvents([], [ev('1', '2026-12-10T01:00:00Z'), ev('2', '2026-12-10T02:00:00Z')])
    expect(a.map((e) => e.id)).toEqual(['2', '1'])
    expect(mergeEvents(a, [ev('1', '2026-12-10T01:00:00Z')])).toBe(a)
    const many = Array.from({ length: 400 }, (_, i) => ev(String(i), new Date(Date.UTC(2026, 11, 10, 0, 0, i)).toISOString()))
    const merged = mergeEvents([], many)
    expect(merged).toHaveLength(300)
    expect(merged[0]!.id).toBe('399')
  })
})

const admin = { id: 'a1', email: 'ad@example.invalid', fullName: 'Quản Trị', role: 'admin' }
const now = new Date().toISOString()
const snapshot: OpsSnapshot = {
  at: now,
  instance: 'backend-abc',
  intervalMs: 3000,
  namespaces: ['cloudjudge', 'cloudjudge-judge'],
  sources: {
    kubernetes: { ok: true, configured: true, error: null, at: now },
    prometheus: { ok: true, configured: true, error: null, at: now },
    redis: { ok: true, configured: true, error: null, at: now },
    database: { ok: true, configured: true, error: null, at: now },
    gatekeeper: { ok: true, configured: true, error: null, at: now },
    vault: { ok: false, configured: true, error: 'Vault đang sealed', at: now },
  },
  pods: [
    { namespace: 'cloudjudge-judge', name: 'grading-worker-abc-12345', component: 'grading-worker', status: 'CrashLoopBackOff', healthy: false, ready: 0, containers: 2, restarts: 4, lastRestartReason: 'OOMKilled', lastRestartAt: now, startedAt: now, runtimeClass: 'gvisor' },
    { namespace: 'cloudjudge', name: 'backend-abc-12345', component: 'backend', status: 'Running', healthy: true, ready: 1, containers: 1, restarts: 0, lastRestartReason: null, lastRestartAt: null, startedAt: now, runtimeClass: null },
  ],
  workloads: [],
  autoscaling: { mode: 'hpa', worker: { desired: 1, ready: 0, available: 0 }, scaledObjects: [], hpas: [{ namespace: 'cloudjudge-judge', name: 'grading-worker-cpu', target: 'Deployment/grading-worker', managedBy: 'hpa', min: 1, max: 2, current: 1, desired: 1, lastScaleTime: null, metrics: [{ name: 'cpu', current: '3%', target: '70%' }] }] },
  grading: { queue: { pending: 7, inflight: 1, dead: 0, results: 0 }, processing: [{ workerId: 'w-1', jobs: 1, alive: false }], db: { queued: 7, running: 1, finished1h: 12, retried1h: 1, systemErrors1h: 0 }, recent: [] },
  gatekeeper: { installed: true, pods: [], constraints: [{ kind: 'K8sRequireRuntimeClass', name: 'judge-require-gvisor', enforcementAction: 'deny', totalViolations: 0, auditAt: now, violations: [] }] },
  vault: { installed: true, encryption: 'vault', pod: { status: 'Running', healthy: true }, health: { initialized: true, sealed: true, standby: false, version: '2.2.2' }, transit: { encrypt: { ok: 3, error: 0 }, decrypt: { ok: 2, error: 1 }, login: { ok: 1, error: 0 } }, recent: [], auditSeen: true },
}
const events: OpsEvent[] = [
  { id: 'e1', at: now, source: 'gatekeeper', level: 'error', title: 'Không tạo được Pod', detail: 'denied', rule: 'judge-require-gvisor' },
  { id: 'e2', at: now, source: 'grading', level: 'info', title: 'Chấm xong', detail: '#1 sample-sum' },
]
const charts = { at: now, rangeMinutes: 15, stepSeconds: 15, error: null, charts: [{ id: 'cpu', title: 'CPU theo thành phần', unit: 'mCPU', series: [{ name: 'backend', points: [[1, 10], [2, 20]] }, { name: 'postgres', points: [[1, 5], [2, null]] }] }] }

const sse = (...parts: [string, unknown][]) =>
  new Response(
    new ReadableStream({
      start(controller) {
        for (const [event, data] of parts) controller.enqueue(new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`))
        // giữ luồng mở như máy chủ thật
      },
    }),
    { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
  )

function backend(stream: (call: number, headers: Record<string, string>) => Response) {
  let calls = 0
  let token = 0
  const seen: { path: string; headers: Record<string, string> }[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>(async (input, init) => {
      const path = new URL(String(input), 'http://test.invalid').pathname.replace('/api/v1', '')
      const headers = (init?.headers ?? {}) as Record<string, string>
      seen.push({ path, headers })
      if (path === '/auth/refresh') return new Response(JSON.stringify({ accessToken: `tok-${++token}`, user: admin }), { status: 200 })
      if (path === '/admin/ops/stream') return stream(++calls, headers)
      throw new Error(`Unexpected request ${path}`)
    }),
  )
  return seen
}

describe('Tab vận hành trực tiếp', () => {
  it('mở luồng có token, hiện trạng thái cụm, co giãn, chấm bài, Vault, Gatekeeper, biểu đồ và sự kiện', async () => {
    const seen = backend(() => sse(['hello', {}], ['snapshot', snapshot], ['events', events], ['charts', charts]))
    window.history.replaceState(null, '', '/#/admin/ops')
    render(<App />)
    expect(await screen.findByText('Đang cập nhật trực tiếp')).toBeInTheDocument()
    const call = seen.find((r) => r.path === '/admin/ops/stream')!
    expect(call.headers.Authorization).toBe('Bearer tok-1')
    expect(call.headers.Accept).toBe('text/event-stream')

    expect(screen.getByRole('link', { name: /Vận hành trực tiếp/ })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByText('grading-worker-abc-12345')).toBeInTheDocument()
    expect(screen.getByText('OOMKilled lúc', { exact: false })).toBeInTheDocument()
    expect(screen.getAllByText('HPA theo CPU').length).toBeGreaterThan(0)
    expect(screen.getByText(/Worker hiện không do KEDA điều khiển/)).toBeInTheDocument()
    expect(screen.getByText('w-1: 1 job')).toBeInTheDocument()
    expect(screen.getByText('Vault: Vault đang sealed')).toBeInTheDocument()
    expect(screen.getByRole('figure', { name: 'CPU theo thành phần' })).toBeInTheDocument()
    expect(screen.getAllByText('judge-require-gvisor').length).toBeGreaterThan(1)

    const log = screen.getByRole('log', { name: 'Sự kiện vận hành, mới nhất trước' })
    expect(within(log).getByText('Chấm xong')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Gatekeeper' }))
    expect(within(log).queryByText('Chấm xong')).not.toBeInTheDocument()
    expect(within(log).getByText('Không tạo được Pod')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('checkbox', { name: 'Chỉ Pod có vấn đề hoặc đã khởi động lại' }))
    expect(screen.queryByText('backend-abc-12345')).not.toBeInTheDocument()
  })

  it('máy chủ chưa bật (503): hiện lý do và không thử lại liên tục', async () => {
    const seen = backend(() => new Response(JSON.stringify({ error: { code: 'X', message: 'Trang vận hành chưa được bật trên máy chủ' } }), { status: 503 }))
    window.history.replaceState(null, '', '/#/admin/ops')
    render(<App />)
    expect(await screen.findByText('Trang vận hành chưa được bật trên máy chủ')).toBeInTheDocument()
    expect(screen.getByText('Không kết nối được')).toBeInTheDocument()
    await new Promise((r) => setTimeout(r, 1200))
    expect(seen.filter((r) => r.path === '/admin/ops/stream')).toHaveLength(1)
  })

  it('token hết hạn (401): làm mới một lần rồi mở lại luồng bằng token mới', async () => {
    const seen = backend((call) => (call === 1 ? new Response('{}', { status: 401 }) : sse(['snapshot', snapshot])))
    window.history.replaceState(null, '', '/#/admin/ops')
    render(<App />)
    expect(await screen.findByText('Đang cập nhật trực tiếp')).toBeInTheDocument()
    const streams = seen.filter((r) => r.path === '/admin/ops/stream')
    expect(streams.map((r) => r.headers.Authorization)).toEqual(['Bearer tok-1', 'Bearer tok-2'])
    await waitFor(() => expect(screen.getByText('backend-abc-12345')).toBeInTheDocument())
  })
})
