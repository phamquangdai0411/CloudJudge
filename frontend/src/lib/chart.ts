/** Hằng số và định dạng dùng chung cho biểu đồ (components/LineChart.tsx). */

/** Bảng màu phân loại (thứ tự cố định, đã kiểm CVD). Màu gắn với thực thể, không theo thứ hạng. */
export const SERIES_COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647']
export const OTHER = '#8a94a3'

export function formatValue(v: number | null, unit: string): string {
  if (v === null) return '—'
  const digits = Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 ? 1 : 2
  return `${v.toLocaleString('vi-VN', { maximumFractionDigits: digits })} ${unit}`
}
