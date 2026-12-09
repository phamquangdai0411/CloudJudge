import { useEffect } from 'react'
import type { CSSProperties } from 'react'
import { Cloud3D } from './Cloud3D'

type CloudSpec = { variant: 0 | 1 | 2; style: CSSProperties }
const vars = (v: Record<string, string | number>) => v as CSSProperties

// Three depth layers. Far clouds are small and pale and move least; near clouds sit low at the edges, like the
// mock-ups, so they never cover the centre of the page.
const FAR: CloudSpec[] = [
  { variant: 1, style: { left: '8%', top: '9%', width: 150, opacity: 0.7, ...vars({ '--drift': '110s', '--dx': '30px' }) } },
  { variant: 2, style: { left: '46%', top: '5%', width: 120, opacity: 0.6, ...vars({ '--drift': '130s', '--dx': '24px', '--delay': '-40s' }) } },
  { variant: 0, style: { right: '12%', top: '15%', width: 170, opacity: 0.65, ...vars({ '--drift': '120s', '--dx': '36px', '--delay': '-70s' }) } },
]
const MID: CloudSpec[] = [
  { variant: 0, style: { left: '-3%', top: '38%', width: 240, opacity: 0.9, ...vars({ '--drift': '90s', '--dx': '40px' }) } },
  { variant: 2, style: { right: '-4%', top: '46%', width: 260, opacity: 0.9, ...vars({ '--drift': '100s', '--dx': '44px', '--delay': '-30s' }) } },
]
const NEAR: CloudSpec[] = [
  { variant: 1, style: { left: '-6%', bottom: '-6%', width: 420, ...vars({ '--drift': '80s', '--dx': '36px' }) } },
  { variant: 0, style: { left: '30%', bottom: '-12%', width: 380, opacity: 0.85, ...vars({ '--drift': '95s', '--dx': '30px', '--delay': '-20s' }) } },
  { variant: 2, style: { right: '-8%', bottom: '-7%', width: 460, ...vars({ '--drift': '85s', '--dx': '40px', '--delay': '-50s' }) } },
]

function Layer({ clouds, depth, className = '' }: { clouds: CloudSpec[]; depth: number; className?: string }) {
  return (
    <div className={`sky-layer ${className}`} style={vars({ '--depth': depth })}>
      {clouds.map((c, i) => (
        <Cloud3D key={i} variant={c.variant} className="sky-cloud" style={c.style} />
      ))}
    </div>
  )
}

/** Weak devices and data-saver get a still sky without backdrop blur. */
function isLiteDevice() {
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } }
  return (nav.hardwareConcurrency ?? 8) <= 4 || (nav.deviceMemory ?? 8) <= 4 || nav.connection?.saveData === true
}

/**
 * Fixed sky behind every page: gradient (on <body>), three drifting cloud layers and a gentle pointer parallax on
 * desktop. Animations pause while the tab is hidden; reduced-motion users get a still sky (see index.css).
 */
export function Sky() {
  useEffect(() => {
    const root = document.documentElement
    if (isLiteDevice()) root.setAttribute('data-lite', '')
    const onVisibility = () => root.toggleAttribute('data-paused', document.hidden)
    document.addEventListener('visibilitychange', onVisibility)

    const fine = window.matchMedia?.('(pointer: fine) and (min-width: 1024px)')
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    let frame = 0
    let x = 0
    let y = 0
    const onMove = (event: PointerEvent) => {
      if (!fine?.matches || reduced?.matches || root.hasAttribute('data-lite')) return
      x = (event.clientX / window.innerWidth) * 2 - 1
      y = (event.clientY / window.innerHeight) * 2 - 1
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        root.style.setProperty('--px', x.toFixed(3))
        root.style.setProperty('--py', y.toFixed(3))
      })
    }
    window.addEventListener('pointermove', onMove, { passive: true })
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pointermove', onMove)
      cancelAnimationFrame(frame)
    }
  }, [])
  return (
    <div className="sky" aria-hidden="true">
      <Layer clouds={FAR} depth={-6} className="sky-far" />
      <Layer clouds={MID} depth={-12} />
      <Layer clouds={NEAR} depth={-20} />
    </div>
  )
}
