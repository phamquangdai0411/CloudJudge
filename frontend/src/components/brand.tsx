// Hand-made SVG artwork (no external images, no text baked into graphics).
// Decorative pieces are aria-hidden; the logo exposes its name through visible text next to it.
import { useId } from 'react'

const CLOUD = 'M17 44h34c7.7 0 14-6.1 14-13.7 0-7.2-5.6-13.1-12.7-13.6C50.4 9.8 44 5 36.4 5c-8.5 0-15.6 6-17.2 14C11.8 19.6 6 25.4 6 32.5 6 38.9 11 44 17 44z'
const BOLT = 'M42 18 29 37h9l-4 16 15-22h-9l5-13z'

export function LogoMark({ className = 'h-9 w-9' }: { className?: string }) {
  const id = useId()
  return (
    <svg viewBox="0 0 72 60" className={className} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#60A5FA" />
          <stop offset="1" stopColor="#2563EB" />
        </linearGradient>
      </defs>
      <path d={CLOUD} fill={`url(#${id})`} />
      <path d={BOLT} fill="#FACC15" stroke="#B45309" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  )
}

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="flex items-center gap-2">
      <LogoMark />
      <span className={compact ? 'sr-only sm:not-sr-only sm:text-xl sm:font-bold sm:tracking-tight' : 'text-xl font-bold tracking-tight'}>
        CloudJudge
      </span>
    </span>
  )
}

export function Cloud({ className = '', opacity = 1 }: { className?: string; opacity?: number }) {
  return (
    <svg viewBox="0 0 72 50" className={className} aria-hidden="true" focusable="false">
      <path d={CLOUD} fill="#FFFFFF" opacity={opacity} />
    </svg>
  )
}

export function Bolt({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="26 16 26 40" className={className} aria-hidden="true" focusable="false">
      <path d={BOLT} fill="#FACC15" stroke="#CA8A04" strokeWidth="1.2" strokeLinejoin="round" />
    </svg>
  )
}

/** Login hero: rounded code tile with angle brackets, a lightning bolt and soft clouds. */
export function HeroArt() {
  const tile = useId()
  return (
    <svg viewBox="0 0 360 260" className="h-auto w-full max-w-md" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={tile} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#60A5FA" />
          <stop offset="1" stopColor="#1D4ED8" />
        </linearGradient>
      </defs>
      <ellipse cx="180" cy="236" rx="150" ry="18" fill="#DBEAFE" />
      <g transform="translate(0 150) scale(2.2)">
        <path d={CLOUD} fill="#FFFFFF" opacity="0.95" />
      </g>
      <g transform="translate(205 160) scale(2)">
        <path d={CLOUD} fill="#FFFFFF" />
      </g>
      <g transform="rotate(-8 180 120)">
        <rect x="105" y="45" width="150" height="150" rx="34" fill={`url(#${tile})`} />
        <rect x="105" y="45" width="150" height="150" rx="34" fill="none" stroke="#FFFFFF" strokeOpacity="0.35" strokeWidth="3" />
        <path
          d="M160 92 134 120l26 28M200 92l26 28-26 28M190 84l-20 72"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="12"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
      <g transform="translate(212 108) scale(2.3)">
        <path d={BOLT} fill="#FACC15" stroke="#CA8A04" strokeWidth="1.2" strokeLinejoin="round" />
      </g>
      <g transform="translate(250 10) scale(1.1)">
        <path d={CLOUD} fill="#FFFFFF" opacity="0.9" />
      </g>
      <g transform="translate(20 40) scale(0.9)">
        <path d={CLOUD} fill="#FFFFFF" opacity="0.8" />
      </g>
    </svg>
  )
}

/** Small decoration for page banners. */
export function BannerArt() {
  return (
    <div className="pointer-events-none absolute inset-y-0 right-0 hidden w-64 sm:block" aria-hidden="true">
      <Cloud className="absolute right-24 top-3 w-24" opacity={0.85} />
      <Cloud className="absolute -bottom-3 right-4 w-36" />
      <Bolt className="absolute right-16 top-4 h-16 drop-shadow-sm" />
    </div>
  )
}
