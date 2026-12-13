/* Shared building blocks for the Work module pages (helpdesk, incidents, tasks, meeting notes, weekly reviews). */
import { useMemo, useRef, useState, useEffect, type ReactNode } from 'react'
import { Check, Search, Star, X } from 'lucide-react'
import { Avatar, Badge, type Tone } from '../../components/ui'
import { useEmployeeLookup } from '../../lib/queries'
import type { HdPriority, HdStatus, RcaSeverity, RcaStatus, WorkTaskPriority, WorkTaskStatus, WeeklyReviewStatus } from '../../lib/types/work'
import { ago, cn, fmtDate, toDate } from '../../lib/utils'
import { OTHER, hdStatusLabel, rcaStatusLabel, taskStatusLabel, useNow } from './shared'

// ---------------- Chart helpers ----------------

export interface TipRow { name: ReactNode; value: ReactNode; color?: string }
export function ChartTip({ title, rows }: { title?: ReactNode; rows: TipRow[] }) {
  if (!rows.length) return null
  return (
    <div className="card min-w-40 !bg-surface px-3 py-2 text-xs shadow-lg">
      {title && <div className="mb-1 font-semibold text-fg">{title}</div>}
      {rows.map((r, i) => (
        <div key={i} className="flex items-center justify-between gap-4 py-0.5">
          <span className="flex items-center gap-1.5 text-muted">
            {r.color && <span className="size-2 rounded-full" style={{ background: r.color }} />}{r.name}
          </span>
          <span className="font-semibold text-fg tabular">{r.value}</span>
        </div>
      ))}
    </div>
  )
}
export function LegendRow({ items }: { items: { name: string; color: string }[] }) {
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 px-4 pt-1 text-xs text-muted">
      {items.map((i) => <span key={i.name} className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: i.color }} />{i.name}</span>)}
    </div>
  )
}

// ---------------- Badges ----------------
const hdPriorityTone: Record<HdPriority, Tone> = { Low: 'gray', Medium: 'blue', High: 'amber', Critical: 'red' }
const hdStatusTone: Record<HdStatus, Tone> = { Open: 'blue', InProgress: 'violet', OnHold: 'amber', Fixed: 'green', Closed: 'gray', Invalid: 'gray' }
const taskStatusTone: Record<WorkTaskStatus, Tone> = { YetToStart: 'gray', InProgress: 'blue', HoldByClient: 'amber', HoldInternal: 'amber', Completed: 'green', Closed: 'violet' }
const taskPriorityTone: Record<WorkTaskPriority, Tone> = { General: 'gray', Important: 'amber', Critical: 'red' }
const sevTone: Record<RcaSeverity, Tone> = { High: 'red', Medium: 'amber', Low: 'blue' }
const rcaTone: Record<RcaStatus, Tone> = { YetToConclude: 'amber', Resolved: 'green', Closed: 'gray' }


export const HdPriorityBadge = ({ p }: { p: HdPriority }) => <Badge tone={hdPriorityTone[p]}>{p}</Badge>
export const HdStatusBadge = ({ s }: { s: HdStatus }) => <Badge tone={hdStatusTone[s]} dot>{hdStatusLabel(s)}</Badge>
export const TaskStatusBadge = ({ s }: { s: WorkTaskStatus }) => <Badge tone={taskStatusTone[s]} dot>{taskStatusLabel(s)}</Badge>
export const TaskPriorityBadge = ({ p }: { p: WorkTaskPriority }) => <Badge tone={taskPriorityTone[p]}>{p}</Badge>
export const SeverityBadge = ({ s }: { s: RcaSeverity }) => <Badge tone={sevTone[s]} dot>{s} severity</Badge>
export const RcaStatusBadge = ({ s }: { s: RcaStatus }) => <Badge tone={rcaTone[s]} dot>{rcaStatusLabel(s)}</Badge>
export const ReviewStatusBadge = ({ s }: { s: WeeklyReviewStatus }) => <Badge tone={s === 'Completed' ? 'green' : 'amber'} dot>{s}</Badge>


export function ProjectTag({ name, color, className }: { name: string; color?: string | null; className?: string }) {
  return (
    <span className={cn('inline-flex max-w-full items-center gap-1.5 truncate text-xs font-medium text-muted', className)}>
      <span className="size-2 shrink-0 rounded-full" style={{ background: color ?? OTHER }} />
      <span className="truncate">{name}</span>
    </span>
  )
}

/** Live SLA indicator: time left, or how long ago it was breached. */
export function SlaChip({ due, breached, resolvedAt }: { due: string; breached: boolean; resolvedAt: string | null }) {
  const { now } = useNow()
  const d = toDate(due)
  if (resolvedAt) return breached ? <Badge tone="red">SLA missed</Badge> : <Badge tone="green">Within SLA</Badge>
  if (breached) return <Badge tone="red" dot>Breached {ago(due)}</Badge>
  const hrs = d ? (d.getTime() - now.getTime()) / 3_600_000 : 0
  return <Badge tone={hrs < 2 ? 'amber' : 'gray'}>Due {ago(due)}</Badge>
}

// ---------------- Rating ----------------
export function Stars({ value, onChange, size = 'md' }: { value: number; onChange?: (v: number) => void; size?: 'sm' | 'md' | 'lg' }) {
  const [hover, setHover] = useState(0)
  const s = { sm: 'size-3.5', md: 'size-5', lg: 'size-7' }[size]
  const shown = hover || value
  return (
    <div className="inline-flex items-center gap-0.5" onMouseLeave={() => setHover(0)} role={onChange ? 'radiogroup' : 'img'} aria-label={`${value} of 5 stars`}>
      {[1, 2, 3, 4, 5].map((i) => {
        const icon = <Star className={cn(s, i <= shown ? 'fill-amber-400 text-amber-400' : 'text-slate-300 dark:text-slate-600')} />
        return onChange
          ? <button key={i} type="button" role="radio" aria-checked={value === i} aria-label={`${i} star${i > 1 ? 's' : ''}`}
              className="cursor-pointer rounded p-0.5 transition-transform hover:scale-110" onMouseEnter={() => setHover(i)} onClick={() => onChange(i)}>{icon}</button>
          : <span key={i}>{icon}</span>
      })}
    </div>
  )
}

// ---------------- Timeline ----------------
export interface TimelineItem { id: string | number; icon: ReactNode; tone?: string; actor: string; actorId?: number | null; text: ReactNode; at: string; bubble?: boolean }
export function Timeline({ items }: { items: TimelineItem[] }) {
  if (!items.length) return <p className="py-6 text-center text-sm text-muted">Nothing here yet.</p>
  return (
    <ol className="relative space-y-4 before:absolute before:top-2 before:bottom-2 before:left-[15px] before:w-px before:bg-border">
      {items.map((i) => (
        <li key={i.id} className="relative flex gap-3">
          {i.bubble
            ? <Avatar name={i.actor} id={i.actorId ?? i.actor} size="sm" className="relative z-[1]" />
            : <span className={cn('relative z-[1] grid size-8 shrink-0 place-items-center rounded-full bg-surface-2 text-muted ring-4 ring-surface [&>svg]:size-3.5', i.tone)}>{i.icon}</span>}
          <div className="min-w-0 flex-1 pt-1">
            <div className="flex flex-wrap items-baseline gap-x-2 text-xs">
              <span className="font-semibold text-fg">{i.actor}</span>
              <span className="text-muted" title={fmtDate(i.at, 'dd MMM yyyy, hh:mm a')}>{ago(i.at)}</span>
            </div>
            {i.bubble
              ? <div className="mt-1 rounded-2xl rounded-tl-sm border border-border bg-surface-2/60 px-3 py-2 text-sm whitespace-pre-wrap">{i.text}</div>
              : <div className="mt-0.5 text-sm text-muted">{i.text}</div>}
          </div>
        </li>
      ))}
    </ol>
  )
}

// ---------------- Employee pickers ----------------
/** Searchable single-employee picker built on the shared employee lookup. */
export function EmployeePicker({ value, onChange, placeholder = 'Select person', allowClear = true, restrictTo, invalid }: {
  value: number | null; onChange: (id: number | null) => void; placeholder?: string; allowClear?: boolean; restrictTo?: number[] | null; invalid?: boolean
}) {
  const { data = [] } = useEmployeeLookup()
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [open])
  const pool = useMemo(() => (restrictTo ? data.filter((e) => restrictTo.includes(e.id)) : data), [data, restrictTo])
  const list = useMemo(() => {
    const s = q.trim().toLowerCase()
    return (s ? pool.filter((e) => `${e.name} ${e.employeeCode} ${e.department}`.toLowerCase().includes(s)) : pool).slice(0, 60)
  }, [pool, q])
  const selected = data.find((e) => e.id === value)
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-invalid={invalid}
        className="flex h-10 w-full cursor-pointer items-center gap-2 rounded-xl border border-border bg-surface/90 px-3 text-left text-sm transition-colors hover:border-brand-300 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10 focus:outline-none aria-[invalid=true]:border-rose-500">
        {selected ? <><Avatar name={selected.name} id={selected.id} size="xs" /><span className="truncate">{selected.name}</span></> : <span className="text-muted/80">{placeholder}</span>}
        {allowClear && selected && (
          <span role="button" tabIndex={-1} aria-label="Clear" className="ml-auto rounded p-0.5 text-muted hover:text-fg" onClick={(e) => { e.stopPropagation(); onChange(null) }}>
            <X className="size-3.5" />
          </span>
        )}
      </button>
      {open && (
        <div className="card absolute z-50 mt-1.5 w-full min-w-60 animate-slide-up !bg-surface p-1.5 shadow-[0_20px_50px_-15px_rgb(20_10_60/0.35)]">
          <div className="relative mb-1">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted" />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people…"
              className="h-8 w-full rounded-lg border border-border bg-surface-2/60 pr-2 pl-8 text-sm focus:border-brand-400 focus:outline-none" />
          </div>
          <div className="max-h-60 overflow-y-auto">
            {list.length === 0 && <div className="px-2 py-3 text-center text-xs text-muted">No matches</div>}
            {list.map((e) => (
              <button key={e.id} type="button" onClick={() => { onChange(e.id); setOpen(false); setQ('') }}
                className={cn('flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-brand-50/70 dark:hover:bg-white/5', e.id === value && 'bg-brand-50 dark:bg-brand-500/10')}>
                <Avatar name={e.name} id={e.id} size="xs" />
                <span className="min-w-0 flex-1"><span className="block truncate">{e.name}</span><span className="block truncate text-[11px] text-muted">{e.designation} · {e.department}</span></span>
                {e.id === value && <Check className="size-4 text-brand-600" />}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

/** Multi-select chips for attendees. */
export function PeopleMultiPicker({ value, onChange }: { value: number[]; onChange: (ids: number[]) => void }) {
  const { data = [] } = useEmployeeLookup()
  const byId = useMemo(() => new Map(data.map((e) => [e.id, e])), [data])
  return (
    <div className="space-y-2">
      {value.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {value.map((id) => {
            const e = byId.get(id)
            return (
              <span key={id} className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-2/70 py-0.5 pr-1 pl-0.5 text-xs">
                <Avatar name={e?.name ?? '?'} id={id} size="xs" />{e?.name ?? `#${id}`}
                <button type="button" aria-label="Remove" className="cursor-pointer rounded-full p-0.5 text-muted hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10"
                  onClick={() => onChange(value.filter((v) => v !== id))}><X className="size-3" /></button>
              </span>
            )
          })}
        </div>
      )}
      <EmployeePicker value={null} allowClear={false} placeholder="Add attendee…" onChange={(id) => id && !value.includes(id) && onChange([...value, id])} />
    </div>
  )
}

// ---------------- Misc ----------------
export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-2 flex items-center justify-between gap-2">
      <h4 className="text-[11px] font-semibold tracking-[0.1em] text-muted uppercase">{children}</h4>
      {action}
    </div>
  )
}

export function KeyVal({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-medium text-muted">{label}</dt>
      <dd className="mt-0.5 truncate text-sm font-medium">{children}</dd>
    </div>
  )
}

