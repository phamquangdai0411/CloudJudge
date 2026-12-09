import { useId } from 'react'
import type { CSSProperties } from 'react'

// Puffy cloud: one silhouette (overlapping lobes) lit from above with a single gradient, a blue underside, soft
// highlights on the upper lobes, so it reads as one rounded volume.
type Lobe = readonly [cx: number, cy: number, r: number]
type Shape = { lobes: readonly Lobe[]; front: readonly Lobe[]; base: readonly [number, number, number, number] }
const SHAPES: readonly Shape[] = [
  { lobes: [[62, 62, 32], [108, 46, 42], [154, 60, 32], [184, 80, 20]], front: [[36, 84, 22], [92, 84, 28], [138, 86, 26]], base: [110, 94, 94, 14] },
  { lobes: [[58, 66, 28], [100, 48, 38], [146, 58, 32]], front: [[34, 86, 18], [80, 86, 24], [124, 86, 26], [172, 84, 18]], base: [104, 95, 88, 13] },
  { lobes: [[66, 58, 30], [112, 42, 38], [156, 58, 30]], front: [[40, 82, 20], [90, 82, 28], [136, 84, 28], [184, 82, 18]], base: [112, 94, 92, 13] },
]

export function Cloud3D({ variant = 0, className = '', style }: { variant?: 0 | 1 | 2; className?: string; style?: CSSProperties }) {
  const id = useId().replace(/:/g, '')
  const { lobes, front, base } = SHAPES[variant]
  const [bx, by, brx, bry] = base
  const all = [...lobes, ...front]
  return (
    <svg viewBox="0 0 220 116" className={className} style={style} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`f${id}`} x1="0" y1="10" x2="0" y2="110" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.5" stopColor="#fbfdff" />
          <stop offset="0.78" stopColor="#e8f1fd" />
          <stop offset="1" stopColor="#c9dcf5" />
        </linearGradient>
        <radialGradient id={`h${id}`}>
          <stop offset="0" stopColor="#ffffff" stopOpacity="1" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
      </defs>
      {/* Blue underside, slightly lower than the body */}
      <g fill="#9fbfeb" opacity="0.5" transform="translate(0 6)">
        <ellipse cx={bx} cy={by} rx={brx} ry={bry} />
        {all.map(([cx, cy, r]) => (
          <circle key={`u${cx}-${cy}`} cx={cx} cy={cy} r={r} />
        ))}
      </g>
      {/* Body */}
      <g fill={`url(#f${id})`}>
        <ellipse cx={bx} cy={by} rx={brx} ry={bry} />
        {all.map(([cx, cy, r]) => (
          <circle key={`b${cx}-${cy}`} cx={cx} cy={cy} r={r} />
        ))}
      </g>
      {/* Highlights on the upper lobes */}
      {lobes.map(([cx, cy, r]) => (
        <ellipse key={`h${cx}-${cy}`} cx={cx - r * 0.25} cy={cy - r * 0.35} rx={r * 0.55} ry={r * 0.38} fill={`url(#h${id})`} />
      ))}
    </svg>
  )
}
