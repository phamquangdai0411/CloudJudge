// Class names shared by components and by links that must look like buttons.
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'
export type ButtonSize = 'sm' | 'md' | 'lg'

/** Shared button classes, also used by links styled as buttons. */
export function buttonClass(variant: ButtonVariant = 'primary', size: ButtonSize = 'md') {
  const base = 'btn inline-flex items-center justify-center gap-2 font-semibold disabled:cursor-not-allowed'
  const sizes = { sm: 'min-h-9 rounded-xl px-3 text-sm', md: 'min-h-11 rounded-2xl px-5', lg: 'min-h-13 rounded-2xl px-7 text-lg' }
  const variants = {
    primary: 'btn-primary',
    secondary: 'btn-secondary',
    ghost: 'text-ink hover:bg-brand-soft/60 disabled:text-muted/60',
    danger: 'btn-danger',
  }
  return `${base} ${sizes[size]} ${variants[variant]}`
}
