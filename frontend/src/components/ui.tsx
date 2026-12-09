// Shared UI building blocks for the CloudJudge design system (tokens live in index.css).
import { useEffect, useId, useRef, useState } from 'react'
import type { ButtonHTMLAttributes, CSSProperties, InputHTMLAttributes, ReactNode, TextareaHTMLAttributes } from 'react'
import { verdictNames } from '../lib/format'
import { buttonClass } from '../lib/styles'
import type { ButtonSize, ButtonVariant } from '../lib/styles'
import { CloudPiece, Scene } from './scene/Art'

const ICONS = {
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm9 16-4.3-4.3',
  clock: 'M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
  memory: 'M6 6h12v12H6zM9 3v3m6-3v3M9 18v3m6-3v3M3 9h3m-3 6h3m12-6h3m-3 6h3',
  check: 'M5 12.5 10 17 19 7',
  x: 'M6 6l12 12M18 6 6 18',
  alert: 'M12 8v5m0 3.5v.01M10.3 3.9 2.6 17.2A2 2 0 0 0 4.3 20h15.4a2 2 0 0 0 1.7-2.8L13.7 3.9a2 2 0 0 0-3.4 0z',
  info: 'M12 11v6m0-9.5v.01M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
  arrowRight: 'M5 12h14m-6-6 6 6-6 6',
  chevronLeft: 'M15 6l-6 6 6 6',
  chevronRight: 'M9 6l6 6-6 6',
  chevronDown: 'M6 9l6 6 6-6',
  copy: 'M9 9h10v10H9zM5 15V5h10',
  logout: 'M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 16l-4-4 4-4M6 12h10',
  history: 'M3 12a9 9 0 1 0 3-6.7L3 8m0-5v5h5m4-1v5l3 2',
  code: 'M9 8l-4 4 4 4m6-8 4 4-4 4',
  eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zm10-3a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  eyeOff: 'M3 3l18 18M10.6 5.1A10.8 10.8 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4M6.6 6.6C3.9 8.4 2 12 2 12s3.6 7 10 7c1.9 0 3.6-.6 5-1.5M9.9 9.9a3 3 0 0 0 4.2 4.2',
  refresh: 'M20 11a8 8 0 0 0-14.9-3.9L4 9m0-5v5h5m-5 4a8 8 0 0 0 14.9 3.9L20 15m0 5v-5h-5',
  home: 'M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  wifiOff: 'M3 3l18 18M8.5 16.5a5 5 0 0 1 7 0M5 13a10 10 0 0 1 5.2-2.8M19 13a10 10 0 0 0-2.2-1.5M2 8.8a15 15 0 0 1 4.4-2.7m5.6-1.1a15 15 0 0 1 10 3.8M12 20h.01',
  file: 'M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8zM14 3v5h5',
  mail: 'M4 6h16v12H4zM4 7l8 6 8-6',
  users: 'M16 20v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 4 18.5V20m16 0v-1.5a3.5 3.5 0 0 0-2.5-3.35M10 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zm6.5-6.8a3.5 3.5 0 0 1 0 6.6',
  shield: 'M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6z',
  calendar: 'M7 3v3m10-3v3M4 8h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-7 8a7 7 0 0 1 14 0',
  userPlus: 'M10 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-7 8a7 7 0 0 1 12-4.9M19 14v6m-3-3h6',
  cap: 'M2 9l10-5 10 5-10 5zM6 11v5c3 2.5 9 2.5 12 0v-5M22 9v6',
  clipboard: 'M9 4h6v3H9zM8 5H6a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-2M9 12h6m-6 4h4',
  chart: 'M5 20V10m7 10V4m7 16v-7',
  archive: 'M4 5h16v4H4zM5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9M10 13h4',
  trash: 'M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13',
  send: 'M21 3 3 10.5l7 2.5 2.5 7zM21 3l-11 10',
  plus: 'M12 5v14M5 12h14',
  play: 'M7 5v14l11-7z',
  lock: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3',
  layers: 'M12 3 2 8l10 5 10-5zM2 13l10 5 10-5',
  server: 'M4 4h16v6H4zM4 14h16v6H4zM8 7h.01M8 17h.01',
  inbox: 'M3 13h5l1.5 3h5l1.5-3h5M5 5h14l2 8v6H3v-6z',
  cpu: 'M7 7h10v10H7zM10 3v4m4-4v4m-4 10v4m4-4v4M3 10h4m-4 4h4m10-4h4m-4 4h4',
  external: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
} as const
export type IconName = keyof typeof ICONS

export function Icon({ name, className = 'h-4 w-4' }: { name: IconName; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={ICONS[name]} />
    </svg>
  )
}

export function BoltIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
      <path d="M13.5 2 4 14h7l-1.5 8L20 10h-7l.5-8z" fill="#FACC15" stroke="#A16207" strokeWidth="1.3" strokeLinejoin="round" />
    </svg>
  )
}

export function Spinner({ className = 'h-4 w-4' }: { className?: string }) {
  return <span className={`spinner inline-block rounded-full border-2 border-current border-r-transparent ${className}`} aria-hidden="true" />
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant
  size?: ButtonSize
  busy?: boolean
}
export function Button({ variant = 'primary', size = 'md', busy = false, className = '', children, disabled, ...rest }: ButtonProps) {
  return (
    <button className={`${buttonClass(variant, size)} ${className}`} disabled={disabled || busy} aria-busy={busy || undefined} {...rest}>
      {busy && <Spinner />}
      {children}
    </button>
  )
}

type FieldProps = InputHTMLAttributes<HTMLInputElement> & { label: string; icon?: IconName; hint?: string }
export function TextField({ label, icon, hint, className = '', ...rest }: FieldProps) {
  const id = useId()
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold text-ink">
        {label}
      </label>
      <div className="relative">
        {icon && (
          <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-muted">
            <Icon name={icon} />
          </span>
        )}
        <input id={id} className={`field ${icon ? 'pl-10' : ''}`} aria-describedby={hint ? id + '-hint' : undefined} {...rest} />
      </div>
      {hint && (
        <p id={id + '-hint'} className="mt-1 text-xs text-muted">
          {hint}
        </p>
      )}
    </div>
  )
}

export function PasswordField({ label, ...rest }: Omit<FieldProps, 'type' | 'icon' | 'hint'>) {
  const id = useId()
  const [visible, setVisible] = useState(false)
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold text-ink">
        {label}
      </label>
      <div className="relative">
        <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-muted">
          <Icon name="lock" />
        </span>
        <input id={id} type={visible ? 'text' : 'password'} className="field pl-10 pr-12" {...rest} />
        <button
          type="button"
          className="absolute inset-y-0 right-1 my-1 flex w-10 items-center justify-center rounded-lg text-muted hover:bg-cloud hover:text-ink"
          aria-label={visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
          aria-pressed={visible}
          aria-controls={id}
          onClick={() => setVisible((v) => !v)}
        >
          <Icon name={visible ? 'eyeOff' : 'eye'} className="h-5 w-5" />
        </button>
      </div>
    </div>
  )
}

export function Card({ children, className = '', as: Tag = 'section', ...rest }: { children: ReactNode; className?: string; as?: 'section' | 'div' | 'article'; 'aria-labelledby'?: string; 'aria-live'?: 'polite'; style?: CSSProperties }) {
  return (
    <Tag className={`card ${className}`} {...rest}>
      {children}
    </Tag>
  )
}

const VERDICT_STYLE: Record<string, { tone: string; icon: IconName | 'spinner' }> = {
  queued: { tone: 'bg-sky-50 text-sky-800 ring-sky-200', icon: 'clock' },
  running: { tone: 'bg-sky-50 text-sky-800 ring-sky-200', icon: 'spinner' },
  accepted: { tone: 'bg-green-50 text-green-800 ring-green-200', icon: 'check' },
  wrong_answer: { tone: 'bg-red-50 text-red-800 ring-red-200', icon: 'x' },
  runtime_error: { tone: 'bg-red-50 text-red-800 ring-red-200', icon: 'x' },
  compile_error: { tone: 'bg-amber-50 text-amber-900 ring-amber-200', icon: 'alert' },
  time_limit_exceeded: { tone: 'bg-amber-50 text-amber-900 ring-amber-200', icon: 'clock' },
  memory_limit_exceeded: { tone: 'bg-amber-50 text-amber-900 ring-amber-200', icon: 'memory' },
  output_limit_exceeded: { tone: 'bg-amber-50 text-amber-900 ring-amber-200', icon: 'alert' },
  system_error: { tone: 'bg-slate-100 text-slate-800 ring-slate-300', icon: 'info' },
}

/** Verdict/status pill: always icon + Vietnamese text, never colour alone. */
export function StatusBadge({ status, size = 'sm' }: { status: string; size?: 'sm' | 'lg' }) {
  const style = VERDICT_STYLE[status] ?? { tone: 'bg-slate-100 text-slate-800 ring-slate-300', icon: 'info' as const }
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full font-semibold ring-1 ring-inset ${style.tone} ${size === 'lg' ? 'px-3 py-1 text-base' : 'px-2.5 py-0.5 text-sm'}`}>
      {style.icon === 'spinner' ? <Spinner className="h-3.5 w-3.5" /> : <Icon name={style.icon} className="h-3.5 w-3.5" />}
      {verdictNames[status] ?? status}
    </span>
  )
}

const DIFFICULTY_STYLE: Record<string, { tone: string; dot: string }> = {
  easy: { tone: 'bg-green-50 text-green-800 ring-green-200', dot: 'bg-green-500' },
  medium: { tone: 'bg-amber-50 text-amber-900 ring-amber-200', dot: 'bg-amber-500' },
  hard: { tone: 'bg-red-50 text-red-800 ring-red-200', dot: 'bg-red-500' },
}
/** Difficulty pill: coloured dot + text (the text carries the meaning, the dot only repeats it). */
export function DifficultyBadge({ difficulty, label }: { difficulty: string; label: string }) {
  const style = DIFFICULTY_STYLE[difficulty] ?? { tone: 'bg-slate-100 text-slate-800 ring-slate-300', dot: 'bg-slate-400' }
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-sm font-semibold ring-1 ring-inset ${style.tone}`}>
      <span className={`h-2 w-2 rounded-full ${style.dot}`} aria-hidden="true" />
      {label}
    </span>
  )
}

export function ErrorBanner({ message, onRetry, tone = 'error' }: { message: string; onRetry?: () => void; tone?: 'error' | 'warning' }) {
  const styles = tone === 'error' ? 'border-red-200 bg-red-50 text-red-900' : 'border-amber-200 bg-amber-50 text-amber-950'
  return (
    <div role="alert" className={`flex flex-wrap items-start gap-3 rounded-xl border p-3 ${styles}`}>
      <Icon name={tone === 'error' ? 'alert' : 'info'} className="mt-0.5 h-5 w-5 shrink-0" />
      <p className="min-w-0 flex-1">{message}</p>
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          <Icon name="refresh" />
          Thử lại
        </Button>
      )}
    </div>
  )
}

/** Small default illustration: a single puffy cloud. */
function EmptyCloud() {
  return (
    <Scene ratio="200 / 110" className="w-40">
      <CloudPiece variant={1} className="left-0 top-0 w-full" />
    </Scene>
  )
}

export function EmptyState({ title, children, action, art, size = 'md' }: { title: string; children?: ReactNode; action?: ReactNode; art?: ReactNode; size?: 'md' | 'lg' }) {
  return (
    <div className={`flex flex-col items-center gap-2 px-4 text-center ${size === 'lg' ? 'py-8 sm:py-10' : 'py-8'}`}>
      <div className="mb-1">{art ?? <EmptyCloud />}</div>
      <p className={`font-extrabold tracking-tight text-ink ${size === 'lg' ? 'text-2xl sm:text-4xl' : 'text-xl'}`}>{title}</p>
      {children && <div className={`max-w-md text-muted ${size === 'lg' ? 'sm:text-lg' : ''}`}>{children}</div>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  )
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <span className={`skeleton block rounded-md ${className}`} aria-hidden="true" />
}

/** Page list with first/last, neighbours and gaps; total comes from the API meta. */
export function Pagination({ page, pageSize, total, onPage, disabled, label }: { page: number; pageSize: number; total: number; onPage: (page: number) => void; disabled?: boolean; label: string }) {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  if (pages <= 1) return null
  const shown = [...new Set([1, page - 1, page, page + 1, pages])].filter((p) => p >= 1 && p <= pages).sort((a, b) => a - b)
  const item = 'btn flex h-11 min-w-11 items-center justify-center rounded-xl border px-2 text-sm font-semibold shadow-sm'
  return (
    <nav aria-label={label} className="flex items-center justify-center gap-1.5">
      <button className={`${item} border-line bg-white text-ink hover:bg-cloud disabled:opacity-40`} disabled={disabled || page <= 1} onClick={() => onPage(page - 1)} aria-label="Trang trước">
        <Icon name="chevronLeft" />
      </button>
      {shown.map((p, i) => (
        <span key={p} className="flex items-center gap-1.5">
          {i > 0 && p - shown[i - 1] > 1 && <span className="px-1 text-muted" aria-hidden="true">…</span>}
          <button
            className={`${item} ${p === page ? 'btn-primary border-transparent' : 'border-line bg-white text-ink hover:bg-cloud'}`}
            aria-current={p === page ? 'page' : undefined}
            aria-label={`Trang ${p}`}
            disabled={disabled}
            onClick={() => p !== page && onPage(p)}
          >
            {p}
          </button>
        </span>
      ))}
      <button className={`${item} border-line bg-white text-ink hover:bg-cloud disabled:opacity-40`} disabled={disabled || page >= pages} onClick={() => onPage(page + 1)} aria-label="Trang sau">
        <Icon name="chevronRight" />
      </button>
    </nav>
  )
}

/** Labelled multi-line field using the same styles as TextField. */
export function TextArea({ label, hint, className = '', ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; hint?: string }) {
  const id = useId()
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold text-ink">
        {label}
      </label>
      <textarea id={id} className="field min-h-28 py-2" aria-describedby={hint ? id + '-hint' : undefined} {...rest} />
      {hint && (
        <p id={id + '-hint'} className="mt-1 text-xs text-muted">
          {hint}
        </p>
      )}
    </div>
  )
}

/** Inline two-step confirmation for destructive actions (no window.confirm: it blocks and cannot be styled). */
/** `short`: visible text when the full label (still the accessible name) is too long for a table cell. */
export function ConfirmButton({ label, short, confirmLabel, onConfirm, busy, tone, icon }: { label: string; short?: string; confirmLabel: string; onConfirm: () => void; busy?: boolean; tone?: 'danger'; icon?: IconName }) {
  const [asking, setAsking] = useState(false)
  if (!asking) {
    return (
      <Button variant={tone === 'danger' ? 'danger' : 'ghost'} size="sm" className="whitespace-nowrap" aria-label={short ? label : undefined} onClick={() => setAsking(true)}>
        {icon && <Icon name={icon} />}
        {short ?? label}
      </Button>
    )
  }
  return (
    <span className="inline-flex gap-1 whitespace-nowrap">
      <Button
        variant={tone === 'danger' ? 'danger' : 'secondary'}
        size="sm"
        busy={busy}
        onClick={() => {
          setAsking(false)
          onConfirm()
        }}
      >
        {confirmLabel}
      </Button>
      <Button variant="ghost" size="sm" onClick={() => setAsking(false)}>
        Huỷ
      </Button>
    </span>
  )
}

/**
 * Modal confirmation dialog: focus moves into the dialog, Tab stays inside, Esc or the backdrop cancels and focus
 * returns to the element that opened it.
 */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  onConfirm,
  onCancel,
  busy,
  tone = 'primary',
}: {
  open: boolean
  title: string
  children: ReactNode
  confirmLabel: string
  onConfirm: () => void
  onCancel: () => void
  busy?: boolean
  tone?: 'primary' | 'danger'
}) {
  const box = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const textId = useId()
  useEffect(() => {
    if (!open) return
    const opener = document.activeElement as HTMLElement | null
    const focusables = () => Array.from(box.current?.querySelectorAll<HTMLElement>('button:not([disabled])') ?? [])
    focusables()[0]?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onCancel()
      } else if (event.key === 'Tab') {
        const items = focusables()
        if (!items.length) return
        const first = items[0]
        const last = items[items.length - 1]
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault()
          first.focus()
        }
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      opener?.focus?.()
    }
  }, [open, onCancel])
  if (!open) return null
  return (
    <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onCancel()}>
      <div ref={box} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={textId} className="card pop w-full max-w-md p-6">
        <h2 id={titleId} className="text-xl font-extrabold text-ink">
          {title}
        </h2>
        <div id={textId} className="mt-2 text-muted">
          {children}
        </div>
        <div className="mt-6 flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={onCancel}>
            Huỷ
          </Button>
          <Button variant={tone === 'danger' ? 'danger' : 'primary'} busy={busy} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  )
}

const LANGUAGE_MARK: Record<string, { text: string; className: string }> = {
  python: { text: 'Py', className: 'bg-gradient-to-br from-[#3776ab] to-[#2b5b84] text-[#ffd43b]' },
  cpp: { text: 'C++', className: 'bg-gradient-to-br from-[#3b82f6] to-[#1d4ed8] text-white' },
  c: { text: 'C', className: 'bg-gradient-to-br from-[#60a5fa] to-[#2563eb] text-white' },
}
/** Language pill with a small lettermark (decorative) and the language name. */
export function LanguageBadge({ language, label }: { language: string; label: string }) {
  const mark = LANGUAGE_MARK[language]
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl bg-[#eef4fd] py-1 pl-1 pr-2.5 text-sm font-semibold text-ink">
      <span className={`flex h-6 min-w-6 items-center justify-center rounded-lg px-1 text-[0.65rem] font-extrabold ${mark?.className ?? 'bg-slate-400 text-white'}`} aria-hidden="true">
        {mark?.text ?? label.slice(0, 2)}
      </span>
      {label}
    </span>
  )
}
