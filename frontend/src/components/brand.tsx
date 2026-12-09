// Hand-made SVG artwork (no external images, no text baked into graphics).
// Decorative pieces are aria-hidden; the logo exposes its name through visible text next to it.
import { useId } from 'react'

const CLOUD = 'M17 44h34c7.7 0 14-6.1 14-13.7 0-7.2-5.6-13.1-12.7-13.6C50.4 9.8 44 5 36.4 5c-8.5 0-15.6 6-17.2 14C11.8 19.6 6 25.4 6 32.5 6 38.9 11 44 17 44z'
const BOLT = 'M42 18 29 37h9l-4 16 15-22h-9l5-13z'

export function LogoMark({ className = 'h-10 w-10' }: { className?: string }) {
  const id = useId().replace(/:/g, '')
  return (
    <svg viewBox="0 0 72 60" className={className} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`s${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#60A5FA" />
          <stop offset="1" stopColor="#1D4ED8" />
        </linearGradient>
        <linearGradient id={`f${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset="1" stopColor="#D6E6FB" />
        </linearGradient>
        <linearGradient id={`b${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FDE047" />
          <stop offset="1" stopColor="#F59E0B" />
        </linearGradient>
      </defs>
      <path d={CLOUD} fill={`url(#f${id})`} stroke={`url(#s${id})`} strokeWidth="5.5" strokeLinejoin="round" />
      <path d={BOLT} fill={`url(#b${id})`} stroke="#B45309" strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
  )
}

export function Logo({ compact = false, className = '' }: { compact?: boolean; className?: string }) {
  return (
    <span className={`flex items-center gap-2 ${className}`}>
      <LogoMark />
      <span className={`${compact ? 'max-sm:sr-only' : ''} text-[1.6rem] font-extrabold tracking-tight`}>
        <span className="text-ink">Cloud</span>
        <span className="text-brand">Judge</span>
      </span>
    </span>
  )
}
