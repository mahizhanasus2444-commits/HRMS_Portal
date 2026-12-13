/* Shared UI kit. Every page builds from these so the portal looks and behaves consistently. */
import { forwardRef, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode,
  type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { createPortal } from 'react-dom'
import { Loader2, X, Inbox, ChevronLeft, ChevronRight } from 'lucide-react'
import { useLocation } from 'react-router'
import { cn, avatarColor, initials, humanize } from '../lib/utils'
import { routeMeta } from '../lib/nav'

// ---------------- Button ----------------
type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success' | 'outline'
type Size = 'sm' | 'md' | 'lg' | 'icon'
const variants: Record<Variant, string> = {
  primary: 'btn-shine bg-brand-gradient text-white shadow-[0_8px_20px_-8px_rgb(106_61_245/0.75),inset_0_1px_0_rgb(255_255_255/0.25)] hover:shadow-[0_12px_28px_-8px_rgb(106_61_245/0.85),inset_0_1px_0_rgb(255_255_255/0.25)] hover:brightness-110',
  secondary: 'bg-surface/80 text-fg border border-border shadow-[0_1px_2px_rgb(14_16_36/0.05)] hover:border-brand-200 hover:bg-surface dark:hover:border-brand-500/30',
  outline: 'border border-border text-fg hover:border-brand-300 hover:bg-brand-50/50 dark:hover:bg-brand-500/10',
  ghost: 'text-muted hover:bg-brand-50/70 hover:text-brand-700 dark:hover:bg-white/5 dark:hover:text-fg',
  danger: 'btn-shine bg-gradient-to-br from-rose-500 to-pink-600 text-white shadow-[0_8px_20px_-8px_rgb(225_29_72/0.7)] hover:brightness-110',
  success: 'btn-shine bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-[0_8px_20px_-8px_rgb(16_185_129/0.7)] hover:brightness-110',
}
const sizes: Record<Size, string> = { sm: 'h-8 px-3 text-xs gap-1.5', md: 'h-10 px-4 text-sm gap-2', lg: 'h-11.5 px-5 text-sm gap-2', icon: 'h-9.5 w-9.5' }

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> { variant?: Variant; size?: Size; loading?: boolean; icon?: ReactNode }
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', size = 'md', loading, icon, className, children, disabled, type = 'button', ...rest }, ref) {
  return (
    <button ref={ref} type={type} disabled={disabled || loading}
      className={cn('inline-flex shrink-0 items-center justify-center rounded-xl font-semibold transition-all duration-200 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50 cursor-pointer',
        variants[variant], sizes[size], className)} {...rest}>
      {loading ? <Loader2 className="size-4 animate-spin" /> : icon}
      {children}
    </button>
  )
})

// ---------------- Card ----------------
export function Card({ className, children, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('card', className)} {...rest}>{children}</div>
}
export function CardHeader({ title, subtitle, action, icon, className }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode; icon?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex items-start justify-between gap-3 px-5 pt-5 pb-3', className)}>
      <div className="flex min-w-0 items-center gap-3">
        {icon && <div className="grid size-9.5 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand-50 to-fuchsia-50 text-brand-600 ring-1 ring-brand-100 ring-inset dark:from-brand-500/15 dark:to-fuchsia-500/10 dark:text-brand-300 dark:ring-brand-500/20">{icon}</div>}
        <div className="min-w-0">
          <h3 className="truncate text-[15px] font-bold">{title}</h3>
          {subtitle && <p className="truncate text-xs text-muted">{subtitle}</p>}
        </div>
      </div>
      {action}
    </div>
  )
}

// ---------------- Page header ----------------
/** Premium page banner: icon + section come from the shared nav map, so every page gets them without passing props. */
export function PageHeader({ title, subtitle, actions, children, icon }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; children?: ReactNode; icon?: ReactNode }) {
  const { pathname } = useLocation()
  const meta = routeMeta(pathname)
  const ic = icon ?? meta?.item.icon
  return (
    <div className="relative mb-6 overflow-hidden rounded-3xl border border-border/70 bg-gradient-to-br from-white/90 via-brand-50/60 to-fuchsia-50/50 p-5 shadow-[0_18px_40px_-28px_rgb(60_30_160/0.45)] sm:p-6 dark:from-brand-500/[0.08] dark:via-surface/60 dark:to-fuchsia-500/[0.06]">
      <div className="pointer-events-none absolute inset-0 bg-dots opacity-60 [mask-image:radial-gradient(ellipse_at_100%_0%,black,transparent_60%)]" />
      <div className="pointer-events-none absolute -top-16 -right-10 size-56 rounded-full bg-brand-400/20 blur-3xl dark:bg-brand-500/20" />
      <div className="pointer-events-none absolute -bottom-20 left-1/3 size-48 rounded-full bg-fuchsia-300/20 blur-3xl dark:bg-fuchsia-500/10" />
      <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-4">
          {ic && <div className="grid size-13 shrink-0 place-items-center rounded-2xl bg-brand-gradient text-white shadow-[0_12px_28px_-10px_rgb(106_61_245/0.8)] ring-1 ring-white/30 ring-inset [&>svg]:size-6">{ic}</div>}
          <div className="min-w-0">
            {meta?.section && <div className="text-[11px] font-semibold tracking-[0.14em] text-brand-600/80 uppercase dark:text-brand-300/80">{meta.section}</div>}
            <h1 className="text-[26px] leading-tight font-extrabold tracking-tight sm:text-[28px]">{title}</h1>
            {subtitle && <p className="mt-0.5 text-sm text-muted">{subtitle}</p>}
            {children}
          </div>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </div>
  )
}
// ---------------- Form controls ----------------
const control = 'w-full rounded-xl border border-border bg-surface/90 px-3 shadow-[inset_0_1px_2px_rgb(14_16_36/0.04)] text-sm text-fg placeholder:text-muted/70 transition-colors focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10 focus:outline-none disabled:opacity-60 aria-[invalid=true]:border-rose-500'

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { icon?: ReactNode }>(function Input({ className, icon, ...rest }, ref) {
  if (!icon) return <input ref={ref} className={cn(control, 'h-10', className)} {...rest} />
  return (
    <div className="relative">
      <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted [&>svg]:size-4">{icon}</span>
      <input ref={ref} className={cn(control, 'h-10 pl-9.5', className)} {...rest} />
    </div>
  )
})
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...rest }, ref) {
  return <textarea ref={ref} className={cn(control, 'min-h-20 py-2', className)} {...rest} />
})
export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, children, ...rest }, ref) {
  return <select ref={ref} className={cn(control, 'h-10 cursor-pointer pr-8', className)} {...rest}>{children}</select>
})

export function Field({ label, error, hint, children, className, required }: { label: ReactNode; error?: string; hint?: ReactNode; children: ReactNode; className?: string; required?: boolean }) {
  return (
    <label className={cn('block space-y-1.5', className)}>
      <span className="text-xs font-medium text-muted">{label}{required && <span className="text-rose-500"> *</span>}</span>
      {children}
      {error ? <span className="block text-xs text-rose-600 dark:text-rose-400">{error}</span> : hint ? <span className="block text-xs text-muted">{hint}</span> : null}
    </label>
  )
}

// ---------------- Segmented control ----------------
export function Segmented<T extends string>({ value, onChange, options, size = 'md' }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; size?: 'sm' | 'md' }) {
  return (
    <div className="inline-flex rounded-xl border border-border bg-surface-2/80 p-1">
      {options.map((o) => (
        <button key={o.value} type="button" onClick={() => onChange(o.value)}
          className={cn('rounded-[10px] font-medium transition-all cursor-pointer', size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-3 py-1.5 text-sm',
            value === o.value ? 'bg-surface text-brand-700 shadow-[0_2px_8px_-2px_rgb(40_30_110/0.18)] ring-1 ring-border dark:text-brand-200' : 'text-muted hover:text-fg')}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

// ---------------- Tabs ----------------
export function Tabs<T extends string>({ value, onChange, tabs }: { value: T; onChange: (v: T) => void; tabs: { value: T; label: ReactNode; count?: number }[] }) {
  return (
    <div className="flex gap-1 overflow-x-auto border-b border-border">
      {tabs.map((t) => (
        <button key={t.value} type="button" onClick={() => onChange(t.value)}
          className={cn('relative flex items-center gap-2 px-3.5 py-2.5 text-sm font-medium whitespace-nowrap transition-colors cursor-pointer',
            value === t.value ? 'text-brand-600 dark:text-brand-300' : 'text-muted hover:text-fg')}>
          {t.label}
          {t.count !== undefined && t.count > 0 && (
            <span className={cn('rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular', value === t.value ? 'bg-brand-100 text-brand-700 dark:bg-brand-500/20 dark:text-brand-200' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300')}>{t.count}</span>
          )}
          {value === t.value && <span className="absolute inset-x-2 -bottom-px h-[3px] rounded-full bg-gradient-to-r from-brand-500 via-violet-500 to-fuchsia-500 shadow-[0_0_10px_color-mix(in_oklab,var(--brand)_60%,transparent)]" />}
        </button>
      ))}
    </div>
  )
}

// ---------------- Badges ----------------
const tones = {
  gray: 'bg-slate-100 text-slate-700 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700',
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-500/20',
  amber: 'bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-500/20',
  red: 'bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-500/10 dark:text-rose-300 dark:ring-rose-500/20',
  blue: 'bg-sky-50 text-sky-700 ring-sky-200 dark:bg-sky-500/10 dark:text-sky-300 dark:ring-sky-500/20',
  violet: 'bg-violet-50 text-violet-700 ring-violet-200 dark:bg-violet-500/10 dark:text-violet-300 dark:ring-violet-500/20',
  brand: 'bg-brand-50 text-brand-700 ring-brand-200 dark:bg-brand-500/10 dark:text-brand-300 dark:ring-brand-500/20',
}
export type Tone = keyof typeof tones
export function Badge({ tone = 'gray', children, dot, className }: { tone?: Tone; children: ReactNode; dot?: boolean; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset', tones[tone], className)}>
      {dot && <span className="size-1.5 rounded-full bg-current" />}
      {children}
    </span>
  )
}

const statusTone: Record<string, Tone> = {
  Pending: 'amber', Approved: 'green', Rejected: 'red', Cancelled: 'gray', Draft: 'gray', Submitted: 'blue',
  Present: 'green', Late: 'amber', HalfDay: 'violet', Absent: 'red', OnLeave: 'blue', Holiday: 'brand', Weekend: 'gray', NotIn: 'gray', Upcoming: 'gray',
  Active: 'green', Probation: 'blue', OnNotice: 'amber', Exited: 'gray',
  Office: 'brand', Remote: 'violet', Hybrid: 'blue',
}
export function StatusBadge({ status, label }: { status: string; label?: string }) {
  return <Badge tone={statusTone[status] ?? 'gray'} dot>{label ?? (status === 'NotIn' ? 'Not in yet' : humanize(status))}</Badge>
}

// ---------------- Avatar ----------------
export function Avatar({ name, id, size = 'md', className }: { name: string; id?: number | string; size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl'; className?: string }) {
  const s = { xs: 'size-6 text-[10px]', sm: 'size-8 text-xs', md: 'size-10 text-sm', lg: 'size-14 text-lg', xl: 'size-20 text-2xl' }[size]
  return (
    <span className={cn('inline-grid shrink-0 place-items-center rounded-full font-semibold text-white select-none ring-2 ring-surface', avatarColor(id ?? name), s, className)} title={name}>
      {initials(name)}
    </span>
  )
}
export function AvatarStack({ people, max = 5 }: { people: { id: number; name: string }[]; max?: number }) {
  return (
    <div className="flex -space-x-2">
      {people.slice(0, max).map((p) => <Avatar key={p.id} id={p.id} name={p.name} size="sm" />)}
      {people.length > max && <span className="grid size-8 place-items-center rounded-full bg-slate-200 text-xs font-semibold ring-2 ring-surface dark:bg-slate-700">+{people.length - max}</span>}
    </div>
  )
}

// ---------------- Count-up number ----------------
export function CountUp({ value, duration = 700 }: { value: number; duration?: number }) {
  const [shown, setShown] = useState(0)
  const from = useRef(0)
  useEffect(() => {
    const start = performance.now(), a = from.current
    let raf = 0
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration)
      const v = a + (value - a) * (1 - Math.pow(1 - p, 3))
      setShown(v)
      if (p < 1) raf = requestAnimationFrame(tick); else from.current = value
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value, duration])
  return <>{Number.isInteger(value) ? Math.round(shown).toLocaleString('en-IN') : shown.toFixed(1)}</>
}

// ---------------- Stat card ----------------
const statTones = {
  brand: { tile: 'from-brand-500 to-violet-600 shadow-brand-500/40', glow: 'bg-brand-500' },
  green: { tile: 'from-emerald-400 to-teal-600 shadow-emerald-500/40', glow: 'bg-emerald-500' },
  amber: { tile: 'from-amber-400 to-orange-500 shadow-amber-500/40', glow: 'bg-amber-500' },
  red: { tile: 'from-rose-500 to-pink-600 shadow-rose-500/40', glow: 'bg-rose-500' },
  blue: { tile: 'from-sky-400 to-blue-600 shadow-sky-500/40', glow: 'bg-sky-500' },
  violet: { tile: 'from-fuchsia-500 to-purple-600 shadow-fuchsia-500/40', glow: 'bg-fuchsia-500' },
}
export function Stat({ label, value, icon, hint, tone = 'brand', onClick }: { label: ReactNode; value: ReactNode; icon?: ReactNode; hint?: ReactNode; tone?: keyof typeof statTones; onClick?: () => void }) {
  const t = statTones[tone]
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag onClick={onClick} className={cn('card group relative flex items-center gap-4 overflow-hidden p-4 text-left', onClick && 'card-hover cursor-pointer')}>
      <span className={cn('pointer-events-none absolute -top-10 -right-10 size-28 rounded-full opacity-[0.13] blur-2xl transition-opacity duration-300 group-hover:opacity-25', t.glow)} />
      {icon && <div className={cn('relative grid size-11.5 shrink-0 place-items-center rounded-2xl bg-gradient-to-br text-white shadow-lg ring-1 ring-white/25 ring-inset [&>svg]:size-5', t.tile)}>{icon}</div>}
      <div className="relative min-w-0">
        <div className="text-xs font-medium text-muted">{label}</div>
        <div className="font-display mt-0.5 text-[26px] leading-tight font-extrabold tracking-tight tabular">{typeof value === 'number' ? <CountUp value={value} /> : value}</div>
        {hint && <div className="mt-0.5 truncate text-xs text-muted">{hint}</div>}
      </div>
    </Tag>
  )
}
// ---------------- Progress ----------------
export function Progress({ value, max = 100, color, className }: { value: number; max?: number; color?: string; className?: string }) {
  const pct = max <= 0 ? 0 : Math.min(100, Math.max(0, (value / max) * 100))
  return (
    <div className={cn('h-2 overflow-hidden rounded-full bg-slate-200/60 dark:bg-white/5', className)}>
      <div className="h-full rounded-full bg-gradient-to-r from-brand-500 to-fuchsia-500 transition-[width] duration-700 ease-out" style={{ width: `${pct}%`, background: color }} />
    </div>
  )
}
export function Ring({ value, max = 100, size = 64, stroke = 7, color = 'var(--color-brand-500)', children }: { value: number; max?: number; size?: number; stroke?: number; color?: string; children?: ReactNode }) {
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const pct = max <= 0 ? 0 : Math.min(1, Math.max(0, value / max))
  return (
    <div className="relative inline-grid place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className="stroke-slate-100 dark:stroke-slate-800" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} stroke={color} strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - pct)} style={{ transition: 'stroke-dashoffset 600ms ease' }} />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">{children}</div>
    </div>
  )
}

// ---------------- Feedback ----------------
export function Skeleton({ className }: { className?: string }) { return <div className={cn('skeleton', className)} /> }
export function Spinner({ className }: { className?: string }) { return <Loader2 className={cn('size-5 animate-spin text-brand-500', className)} /> }

export function EmptyState({ icon, title, description, action, className }: { icon?: ReactNode; title: ReactNode; description?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-col items-center justify-center px-6 py-12 text-center', className)}>
      <div className="mb-3 grid size-14 place-items-center rounded-2xl bg-gradient-to-br from-brand-50 to-fuchsia-50 text-brand-500 ring-1 ring-brand-100 ring-inset dark:from-brand-500/10 dark:to-fuchsia-500/10 dark:text-brand-300 dark:ring-brand-500/20 [&>svg]:size-6">{icon ?? <Inbox />}</div>
      <div className="text-sm font-semibold">{title}</div>
      {description && <div className="mt-1 max-w-sm text-sm text-muted">{description}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <EmptyState title="Something went wrong" description={error instanceof Error ? error.message : 'Please try again.'}
      action={onRetry && <Button variant="secondary" size="sm" onClick={onRetry}>Try again</Button>} />
  )
}

// ---------------- Overlay: Modal & Drawer ----------------
function useOverlay(open: boolean, onClose: () => void) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev }
  }, [open, onClose])
}

export function Modal({ open, onClose, title, description, children, footer, size = 'md' }: {
  open: boolean; onClose: () => void; title: ReactNode; description?: ReactNode; children: ReactNode; footer?: ReactNode; size?: 'sm' | 'md' | 'lg' | 'xl' }) {
  useOverlay(open, onClose)
  const titleId = useId()
  if (!open) return null
  const w = { sm: 'max-w-md', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl' }[size]
  return createPortal(
    <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto p-4">
      <div className="fixed inset-0 animate-fade-in bg-slate-950/45 backdrop-blur-sm" onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} className={cn('card relative w-full animate-slide-up !bg-surface shadow-[0_30px_80px_-20px_rgb(20_10_60/0.45)]', w)}>
        <div className="flex items-start justify-between gap-4 border-b border-border px-6 py-4">
          <div>
            <h2 id={titleId} className="text-[17px] font-bold">{title}</h2>
            {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close"><X className="size-4" /></Button>
        </div>
        <div className="max-h-[70vh] overflow-y-auto px-6 py-5">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-border px-6 py-4">{footer}</div>}
      </div>
    </div>,
    document.body,
  )
}

export function Drawer({ open, onClose, title, description, children, footer, width = 'max-w-xl' }: {
  open: boolean; onClose: () => void; title: ReactNode; description?: ReactNode; children: ReactNode; footer?: ReactNode; width?: string }) {
  useOverlay(open, onClose)
  if (!open) return null
  return createPortal(
    <div className="fixed inset-0 z-50">
      <div className="absolute inset-0 animate-fade-in bg-slate-950/45 backdrop-blur-sm" onClick={onClose} />
      <aside role="dialog" aria-modal="true" className={cn('absolute inset-y-0 right-0 flex w-full animate-slide-in-right flex-col border-l border-border bg-surface shadow-2xl', width)}>
        <div className="flex items-start justify-between gap-4 border-b border-border px-6 py-4">
          <div>
            <h2 className="text-base font-semibold">{title}</h2>
            {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close"><X className="size-4" /></Button>
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-border px-6 py-4">{footer}</div>}
      </aside>
    </div>,
    document.body,
  )
}

/** Confirmation dialog with optional comment (used for approve / reject / cancel). */
export function ConfirmDialog({ open, onClose, onConfirm, title, description, confirmLabel = 'Confirm', tone = 'primary', loading, commentLabel, commentRequired }: {
  open: boolean; onClose: () => void; onConfirm: (comment: string) => void; title: ReactNode; description?: ReactNode; confirmLabel?: string
  tone?: 'primary' | 'danger' | 'success'; loading?: boolean; commentLabel?: string; commentRequired?: boolean }) {
  const [comment, setComment] = useState('')
  useEffect(() => { if (open) setComment('') }, [open])
  return (
    <Modal open={open} onClose={onClose} title={title} description={description} size="sm"
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button variant={tone} loading={loading} disabled={commentRequired && !comment.trim()} onClick={() => onConfirm(comment.trim())}>{confirmLabel}</Button>
      </>}>
      {commentLabel ? (
        <Field label={commentLabel} required={commentRequired}>
          <Textarea autoFocus value={comment} onChange={(e) => setComment(e.target.value)} placeholder={commentRequired ? 'Required' : 'Optional'} />
        </Field>
      ) : <p className="text-sm text-muted">This action can't be undone.</p>}
    </Modal>
  )
}

// ---------------- Dropdown menu ----------------
export function Menu({ trigger, children, align = 'right', className }: { trigger: (props: { onClick: () => void; open: boolean }) => ReactNode; children: (close: () => void) => ReactNode; align?: 'left' | 'right'; className?: string }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey) }
  }, [open])
  return (
    <div ref={ref} className="relative">
      {trigger({ onClick: () => setOpen((o) => !o), open })}
      {open && (
        <div className={cn('card absolute z-40 mt-2 min-w-52 animate-slide-up !bg-surface p-1.5 shadow-[0_20px_50px_-15px_rgb(20_10_60/0.35)]', align === 'right' ? 'right-0' : 'left-0', className)}>
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  )
}
export function MenuItem({ icon, children, onClick, danger }: { icon?: ReactNode; children: ReactNode; onClick?: () => void; danger?: boolean }) {
  return (
    <button type="button" onClick={onClick}
      className={cn('flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors cursor-pointer [&>svg]:size-4',
        danger ? 'text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10' : 'hover:bg-brand-50/70 hover:text-brand-700 dark:hover:bg-white/5 dark:hover:text-fg')}>
      {icon}{children}
    </button>
  )
}

// ---------------- Table helpers ----------------
export function Table({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('overflow-x-auto', className)}><table className="w-full text-sm">{children}</table></div>
}
export function Th({ children, className }: { children?: ReactNode; className?: string }) {
  return <th className={cn('border-b border-border bg-surface-2/70 px-4 py-3 text-left text-[11px] font-semibold tracking-[0.08em] text-muted uppercase whitespace-nowrap', className)}>{children}</th>
}
export function Td({ children, className, colSpan }: { children?: ReactNode; className?: string; colSpan?: number }) {
  return <td colSpan={colSpan} className={cn('border-b border-border px-4 py-3 align-middle', className)}>{children}</td>
}

export function Pagination({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm text-muted">
      <span className="tabular">{from}–{Math.min(page * pageSize, total)} of {total}</span>
      <div className="flex items-center gap-1">
        <Button variant="ghost" size="icon" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page"><ChevronLeft className="size-4" /></Button>
        <span className="px-2 tabular">{page} / {pages}</span>
        <Button variant="ghost" size="icon" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Next page"><ChevronRight className="size-4" /></Button>
      </div>
    </div>
  )
}

/** Debounced value — used for search boxes so typing stays smooth. */
// eslint-disable-next-line react-refresh/only-export-components
export function useDebounced<T>(value: T, ms = 250) {
  const [v, setV] = useState(value)
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t) }, [value, ms])
  return v
}
