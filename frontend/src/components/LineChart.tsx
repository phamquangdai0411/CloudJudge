import { useId, useMemo, useState } from 'react'
import type { PointerEvent } from 'react'
import { OTHER, SERIES_COLORS, formatValue } from '../lib/chart'

/**
 * Biểu đồ đường SVG nhẹ (không thư viện) cho trang vận hành: một trục Y, nét 2px, đường đứt khi thiếu dữ liệu,
 * crosshair + tooltip liệt kê mọi chuỗi tại mốc gần con trỏ, chú giải kèm giá trị mới nhất, và bảng số liệu
 * (màu không phải kênh duy nhất mang thông tin).
 */

export interface Series {
  name: string
  points: [number, number | null][]
}

const W = 640
const H = 200
const PAD = { left: 48, right: 12, top: 12, bottom: 26 }

function niceMax(v: number): number {
  if (v <= 0) return 1
  const exp = Math.pow(10, Math.floor(Math.log10(v)))
  const f = v / exp
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * exp
}

const clock = (t: number) => new Date(t * 1000).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
const clockSec = (t: number) => new Date(t * 1000).toLocaleTimeString('vi-VN')

export function LineChart({
  title,
  unit,
  series,
  colorOf,
  empty = 'Chưa có dữ liệu trong khoảng thời gian này.',
}: {
  title: string
  unit: string
  series: Series[]
  /** Màu theo tên chuỗi; mặc định theo thứ tự xuất hiện. */
  colorOf?: (name: string, index: number) => string
  empty?: string
}) {
  const id = useId()
  const [hover, setHover] = useState<number | null>(null)
  const color = (name: string, i: number) => colorOf?.(name, i) ?? SERIES_COLORS[i] ?? OTHER

  const { times, max } = useMemo(() => {
    const all = new Set<number>()
    let top = 0
    for (const s of series) {
      for (const [t, v] of s.points) {
        all.add(t)
        if (v !== null && v > top) top = v
      }
    }
    return { times: [...all].sort((a, b) => a - b), max: niceMax(top) }
  }, [series])

  const hasData = series.some((s) => s.points.some(([, v]) => v !== null))
  const t0 = times[0] ?? 0
  const t1 = times[times.length - 1] ?? 1
  const x = (t: number) => PAD.left + ((t - t0) / Math.max(1, t1 - t0)) * (W - PAD.left - PAD.right)
  const y = (v: number) => PAD.top + (1 - v / max) * (H - PAD.top - PAD.bottom)

  const paths = series.map((s) => {
    let d = ''
    let pen = false
    for (const [t, v] of s.points) {
      if (v === null) {
        pen = false
        continue
      }
      d += `${pen ? 'L' : 'M'}${x(t).toFixed(1)},${y(v).toFixed(1)}`
      pen = true
    }
    return d
  })
  const latest = (s: Series) => [...s.points].reverse().find(([, v]) => v !== null)?.[1] ?? null
  const peak = (s: Series) => s.points.reduce<number | null>((m, [, v]) => (v !== null && (m === null || v > m) ? v : m), null)
  const valueAt = (s: Series, t: number) => s.points.find(([pt]) => pt === t)?.[1] ?? null

  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const px = ((e.clientX - rect.left) / rect.width) * W
    let best: number | null = null
    for (const t of times) if (best === null || Math.abs(x(t) - px) < Math.abs(x(best) - px)) best = t
    setHover(best)
  }
  const hoverX = hover === null ? null : x(hover)

  return (
    <figure className="min-w-0" aria-labelledby={`${id}-t`}>
      <figcaption className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span id={`${id}-t`} className="font-extrabold text-ink">{title}</span>
        <span className="text-sm text-muted">Đơn vị: {unit}</span>
      </figcaption>
      {!hasData ? (
        <p className="grid h-[140px] place-items-center rounded-xl border border-dashed border-line text-sm text-muted">{empty}</p>
      ) : (
        <div className="relative">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="h-auto w-full touch-none select-none"
            role="img"
            aria-label={`${title}. ${series.map((s) => `${s.name}: hiện tại ${formatValue(latest(s), unit)}`).join('; ')}`}
            onPointerMove={onMove}
            onPointerLeave={() => setHover(null)}
          >
            {[0, 0.5, 1].map((f) => (
              <g key={f}>
                <line x1={PAD.left} x2={W - PAD.right} y1={y(max * f)} y2={y(max * f)} stroke="#e4edf7" strokeWidth={1} />
                <text x={PAD.left - 6} y={y(max * f) + 4} textAnchor="end" fontSize={11} fill="#486581">
                  {formatValue(max * f, '').trim()}
                </text>
              </g>
            ))}
            {[t0, (t0 + t1) / 2, t1].map((t, i) => (
              <text key={i} x={x(t)} y={H - 6} textAnchor={i === 0 ? 'start' : i === 2 ? 'end' : 'middle'} fontSize={11} fill="#486581">
                {clock(t)}
              </text>
            ))}
            {paths.map((d, i) => (
              <path key={series[i]!.name} d={d} fill="none" stroke={color(series[i]!.name, i)} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            ))}
            {hoverX !== null && hover !== null && (
              <g>
                <line x1={hoverX} x2={hoverX} y1={PAD.top} y2={H - PAD.bottom} stroke="#102a43" strokeOpacity={0.35} strokeWidth={1} />
                {series.map((s, i) => {
                  const v = valueAt(s, hover)
                  return v === null ? null : (
                    <circle key={s.name} cx={hoverX} cy={y(v)} r={4} fill={color(s.name, i)} stroke="#fff" strokeWidth={2} />
                  )
                })}
              </g>
            )}
          </svg>
          {hover !== null && hoverX !== null && (
            <div
              className="pointer-events-none absolute top-1 z-10 min-w-40 rounded-xl border border-line bg-white/95 p-2 text-sm shadow-lg"
              style={hoverX / W > 0.55 ? { right: `${(1 - hoverX / W) * 100 + 2}%` } : { left: `${(hoverX / W) * 100 + 2}%` }}
            >
              <p className="mb-1 text-xs text-muted">{clockSec(hover)}</p>
              <ul className="space-y-0.5">
                {series.map((s, i) => (
                  <li key={s.name} className="flex items-center gap-2">
                    <span className="h-0.5 w-3 rounded" style={{ background: color(s.name, i) }} aria-hidden="true" />
                    <span className="font-bold tabular-nums text-ink">{formatValue(valueAt(s, hover), unit)}</span>
                    <span className="truncate text-muted">{s.name}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      {series.length > 0 && hasData && (
        <>
          {series.length > 1 && (
            <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm" aria-label={`Chú giải ${title}`}>
              {series.map((s, i) => (
                <li key={s.name} className="flex items-center gap-1.5">
                  <span className="h-0.5 w-4 rounded" style={{ background: color(s.name, i) }} aria-hidden="true" />
                  <span className="text-ink">{s.name}</span>
                  <span className="tabular-nums text-muted">{formatValue(latest(s), unit)}</span>
                </li>
              ))}
            </ul>
          )}
          <details className="mt-2 text-sm">
            <summary className="cursor-pointer font-semibold text-brand-hover">Xem dạng bảng</summary>
            <table className="data-table mt-2">
              <thead><tr><th>Chuỗi</th><th>Hiện tại</th><th>Cao nhất</th></tr></thead>
              <tbody>
                {series.map((s) => (
                  <tr key={s.name}><td>{s.name}</td><td className="tabular-nums">{formatValue(latest(s), unit)}</td><td className="tabular-nums">{formatValue(peak(s), unit)}</td></tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      )}
    </figure>
  )
}
