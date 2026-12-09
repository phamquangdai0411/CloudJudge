// Display helpers: Vietnamese labels and units for values that come straight from the API.
export const languageNames: Record<string, string> = {
  c: 'C',
  cpp: 'C++',
  python: 'Python',
}

export const difficultyNames: Record<string, string> = {
  easy: 'Dễ',
  medium: 'Trung bình',
  hard: 'Khó',
}

export const verdictNames: Record<string, string> = {
  queued: 'Đang chờ',
  running: 'Đang chấm',
  accepted: 'Đúng',
  wrong_answer: 'Sai đáp án',
  compile_error: 'Lỗi biên dịch',
  runtime_error: 'Lỗi chạy',
  time_limit_exceeded: 'Quá thời gian',
  memory_limit_exceeded: 'Quá bộ nhớ',
  output_limit_exceeded: 'Quá đầu ra',
  system_error: 'Lỗi hệ thống',
  skipped: 'Bỏ qua',
}

const number = (value: number, digits = 1) =>
  value.toLocaleString('vi-VN', { maximumFractionDigits: digits })

/** Null means "not measured yet" and is shown as an em dash, never as 0. */
export function formatMs(ms: number | null | undefined): string {
  return ms === null || ms === undefined ? '—' : `${number(ms, 0)} ms`
}

/** Time limits: whole seconds read better ("1 giây"), anything else stays in ms. */
export function formatLimitMs(ms: number): string {
  return ms % 1000 === 0 ? `${ms / 1000} giây` : `${number(ms, 0)} ms`
}

/** The API reports KiB; values of at least 1 MiB are converted with binary units. */
export function formatKb(kb: number | null | undefined): string {
  if (kb === null || kb === undefined) return '—'
  return kb >= 1024 ? `${number(kb / 1024)} MiB` : `${number(kb, 0)} KiB`
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const date = new Date(iso)
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'medium' })
}

export function formatScore(score: number | null | undefined): string {
  return score === null || score === undefined ? '—' : number(score, 2)
}
