import { useId } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { ART } from './assets'
import type { ArtName } from './assets'
import { Cloud3D } from './Cloud3D'

type Motion = 'float' | 'bob' | 'none'
const motionClass: Record<Motion, string> = { float: 'art-float', bob: 'art-bob', none: '' }
const vars = (v: Record<string, string | number | undefined>) => v as CSSProperties

export interface PieceProps {
  /** Position and width as utility classes, relative to the scene box (e.g. "left-[10%] top-[5%] w-[40%]"). */
  className: string
  motion?: Motion
  /** Pointer-parallax strength in px (desktop only). */
  depth?: number
  /** Animation timing: duration, delay, lift and tilt. */
  timing?: { duration?: string; delay?: string; lift?: string; tilt?: [string, string] }
  shadow?: boolean
}

function motionVars({ timing }: PieceProps) {
  return vars({
    '--float': timing?.duration,
    '--delay': timing?.delay,
    '--lift': timing?.lift,
    '--tilt-a': timing?.tilt?.[0],
    '--tilt-b': timing?.tilt?.[1],
  })
}

/** One 3D object (cut-out WebP) placed in a scene. Purely decorative: empty alt, hidden from assistive tech. */
export function Piece(props: PieceProps & { art: ArtName }) {
  const { art, className, motion = 'float', depth = 10, shadow = true } = props
  return (
    <span className={`art-parallax pointer-events-none absolute block ${className}`} style={vars({ '--depth': depth })} aria-hidden="true">
      <img src={ART[art]} alt="" draggable={false} decoding="async" className={`block h-auto w-full select-none ${motionClass[motion]} ${shadow ? 'art-shadow' : ''}`} style={motionVars(props)} />
    </span>
  )
}

export function CloudPiece(props: PieceProps & { variant?: 0 | 1 | 2 }) {
  const { variant = 0, className, motion = 'bob', depth = 6 } = props
  return (
    <span className={`art-parallax pointer-events-none absolute block ${className}`} style={vars({ '--depth': depth })} aria-hidden="true">
      <Cloud3D variant={variant} className={`block h-auto w-full ${motionClass[motion]}`} style={motionVars(props)} />
    </span>
  )
}

/** Soft glowing orbit ring behind a hero object. */
export function Orbit({ className }: { className: string }) {
  const id = useId().replace(/:/g, '')
  return (
    <svg viewBox="0 0 200 60" className={`pointer-events-none absolute ${className}`} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`o${id}`} x1="0" x2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0" />
          <stop offset="0.3" stopColor="#ffffff" stopOpacity="0.95" />
          <stop offset="0.7" stopColor="#bfdbfe" stopOpacity="0.9" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <ellipse cx="100" cy="30" rx="96" ry="24" fill="none" stroke={`url(#o${id})`} strokeWidth="2.2" />
    </svg>
  )
}

/** Scene box: keeps the aspect ratio so absolutely placed pieces scale together. */
export function Scene({ ratio, className = '', children }: { ratio: string; className?: string; children: ReactNode }) {
  // The outer box takes the caller's size and position; the inner one is the positioning context for the pieces.
  return (
    <div className={`select-none ${className}`} aria-hidden="true">
      <div className="relative w-full" style={{ aspectRatio: ratio }}>
        {children}
      </div>
    </div>
  )
}
