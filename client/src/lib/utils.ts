import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'
import { format, formatDistanceToNowStrict, parseISO } from 'date-fns'

export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs))

/** Parses API dates: "2026-12-10" (DateOnly) as a local date, ISO date-times as instants. */
export function toDate(v: string | Date | null | undefined): Date | null {
  if (!v) return null
  if (v instanceof Date) return v
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) {
    const [y, m, d] = v.split('-').map(Number)
    return new Date(y, m - 1, d)
  }
  // Server DateTimes are UTC; add Z if missing so the browser converts to local time.
  return parseISO(/[zZ]|[+-]\d{2}:?\d{2}$/.test(v) ? v : v + 'Z')
}

export const fmtDate = (v: string | Date | null | undefined, pattern = 'dd MMM yyyy') => {
  const d = toDate(v)
  return d ? format(d, pattern) : '—'
}
export const fmtTime = (v: string | Date | null | undefined) => {
  const d = toDate(v)
  return d ? format(d, 'hh:mm a') : '—'
}
/** "15:30:00" → "3:30 PM" */
export const fmtClock = (t: string | null | undefined) => {
  if (!t) return '—'
  const [h, m] = t.split(':').map(Number)
  return format(new Date(2000, 0, 1, h, m), 'h:mm a')
}
export const ago = (v: string | Date | null | undefined) => {
  const d = toDate(v)
  return d ? formatDistanceToNowStrict(d, { addSuffix: true }) : ''
}
/** Local yyyy-MM-dd (for DateOnly API params). */
export const isoDate = (d: Date) => format(d, 'yyyy-MM-dd')

export function minutesToHm(mins: number | null | undefined) {
  const m = Math.max(0, Math.round(mins ?? 0))
  const h = Math.floor(m / 60)
  return h ? `${h}h ${String(m % 60).padStart(2, '0')}m` : `${m}m`
}

export function initials(name: string) {
  const parts = name.trim().split(/\s+/)
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase()
}

const AVATAR_COLORS = ['bg-indigo-500', 'bg-sky-500', 'bg-emerald-500', 'bg-amber-500', 'bg-rose-500', 'bg-violet-500', 'bg-teal-500', 'bg-fuchsia-500', 'bg-orange-500', 'bg-cyan-600']
export function avatarColor(seed: string | number) {
  const s = String(seed)
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0
  return AVATAR_COLORS[h % AVATAR_COLORS.length]
}

export const greeting = () => {
  const h = new Date().getHours()
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}

export const plural = (n: number, word: string, pluralWord = word + 's') => `${n} ${n === 1 ? word : pluralWord}`

/** Splits PascalCase enum values for display: "OnNotice" → "On notice". */
export const humanize = (s: string | null | undefined) =>
  s ? s.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase()).replace(/ (\w)/g, (_, c: string) => ' ' + c.toLowerCase()) : ''
