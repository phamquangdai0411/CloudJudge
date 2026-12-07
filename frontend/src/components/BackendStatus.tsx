import { useEffect, useState } from 'react'
import { fetchHealth, type HealthResponse } from '../lib/api'

type State =
  | { kind: 'loading' }
  | { kind: 'ok'; data: HealthResponse; latencyMs: number }
  | { kind: 'error'; message: string }

/** Gọi health check và quy đổi kết quả thành trạng thái hiển thị. */
async function loadHealth(signal?: AbortSignal): Promise<State> {
  const started = performance.now()
  try {
    const data = await fetchHealth(signal)
    return { kind: 'ok', data, latencyMs: Math.round(performance.now() - started) }
  } catch (error) {
    return {
      kind: 'error',
      message: error instanceof Error ? error.message : 'Không kết nối được Backend',
    }
  }
}

/** Thẻ hiển thị trạng thái Backend — gọi thật tới GET /api/v1/health. */
export function BackendStatus() {
  const [state, setState] = useState<State>({ kind: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    void loadHealth(controller.signal).then((next) => {
      if (!controller.signal.aborted) setState(next)
    })
    return () => controller.abort()
  }, [attempt])

  return (
    <section
      aria-labelledby="backend-status-title"
      className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
    >
      <div className="flex items-center justify-between gap-4">
        <h2 id="backend-status-title" className="text-lg font-semibold text-slate-900">
          Trạng thái Backend API
        </h2>
        <button
          type="button"
          onClick={() => {
            setState({ kind: 'loading' })
            setAttempt((n) => n + 1)
          }}
          className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
        >
          Kiểm tra lại
        </button>
      </div>

      <div className="mt-4" role="status" aria-live="polite">
        {state.kind === 'loading' && <p className="text-slate-500">Đang kiểm tra kết nối...</p>}

        {state.kind === 'ok' && (
          <div>
            <p className="flex items-center gap-2 font-medium text-emerald-700">
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-emerald-500" aria-hidden />
              Hoạt động bình thường
            </p>
            <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-4">
              <Item label="Dịch vụ" value={state.data.service} />
              <Item label="Phiên bản" value={state.data.version} />
              <Item label="Uptime" value={`${state.data.uptimeSeconds} giây`} />
              <Item label="Độ trễ" value={`${state.latencyMs} ms`} />
            </dl>
          </div>
        )}

        {state.kind === 'error' && (
          <div>
            <p className="flex items-center gap-2 font-medium text-rose-700">
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-rose-500" aria-hidden />
              Không kết nối được Backend
            </p>
            <p className="mt-1 text-sm text-slate-600">{state.message}</p>
            <p className="mt-1 text-sm text-slate-500">
              Hãy khởi động Backend bằng <code className="font-mono">npm run dev:backend</code>.
            </p>
          </div>
        )}
      </div>
    </section>
  )
}

function Item({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-slate-500">{label}</dt>
      <dd className="font-mono text-slate-900">{value}</dd>
    </div>
  )
}
