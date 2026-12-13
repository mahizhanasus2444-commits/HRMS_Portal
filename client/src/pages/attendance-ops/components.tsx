/* Shared building blocks for the AttendanceOps pages (requests, roster, HR tools, reports). */
import { useMemo, useState, type ReactNode } from 'react'
import { addMonths, format, isSameMonth, startOfMonth } from 'date-fns'
import { Check, ChevronLeft, ChevronRight, Search, Users } from 'lucide-react'
import { useEmployeeLookup } from '../../lib/queries'
import type { AttendanceRequestType } from '../../lib/types/attendance-ops'
import { typeMeta } from './meta'
import { cn } from '../../lib/utils'
import { Avatar, Button, Input, Select, Skeleton, useDebounced } from '../../components/ui'

export function TypeTile({ type, size = 'md' }: { type: AttendanceRequestType; size?: 'sm' | 'md' }) {
  const m = typeMeta(type)
  return (
    <span className={cn('grid shrink-0 place-items-center rounded-xl bg-gradient-to-br text-white shadow-md ring-1 ring-white/25 ring-inset', m.tile,
      size === 'sm' ? 'size-8 [&>svg]:size-4' : 'size-10 [&>svg]:size-5')}>{m.icon}</span>
  )
}

export function TypePill({ type }: { type: AttendanceRequestType }) {
  const m = typeMeta(type)
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium" style={{ background: `color-mix(in srgb, ${m.color} 15%, transparent)` }}>
      <span className="size-1.5 rounded-full" style={{ background: m.color }} />{m.label}
    </span>
  )
}

// ---------------- month navigator ----------------
export function MonthNav({ value, onChange, now }: { value: Date; onChange: (d: Date) => void; now: Date }) {
  return (
    <div className="flex items-center gap-1">
      <Button variant="ghost" size="icon" aria-label="Previous month" onClick={() => onChange(addMonths(value, -1))}><ChevronLeft className="size-4" /></Button>
      <span className="min-w-24 text-center text-sm font-semibold" aria-live="polite">{format(value, 'MMM yyyy')}</span>
      <Button variant="ghost" size="icon" aria-label="Next month" onClick={() => onChange(addMonths(value, 1))}><ChevronRight className="size-4" /></Button>
      {!isSameMonth(value, now) && <Button variant="ghost" size="sm" onClick={() => onChange(startOfMonth(now))}>This month</Button>}
    </div>
  )
}

// ---------------- employee pickers ----------------
export function EmployeeSelect({ value, onChange, placeholder = 'Select employee…', allowAll, ids, className, invalid }: {
  value: number | null; onChange: (id: number | null) => void; placeholder?: string; allowAll?: string; ids?: Set<number> | null; className?: string; invalid?: boolean
}) {
  const q = useEmployeeLookup()
  const list = useMemo(() => (q.data ?? []).filter((e) => !ids || ids.has(e.id)), [q.data, ids])
  return (
    <Select value={value ?? ''} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)} className={className} aria-invalid={invalid} disabled={q.isPending}>
      <option value="">{q.isPending ? 'Loading…' : allowAll ?? placeholder}</option>
      {list.map((e) => <option key={e.id} value={e.id}>{e.name} · {e.employeeCode} · {e.department}</option>)}
    </Select>
  )
}

/** Searchable multi-select checklist of employees. */
export function EmployeeMultiPicker({ value, onChange, departmentFilter, max = 260 }: { value: Set<number>; onChange: (s: Set<number>) => void; departmentFilter?: string; max?: number }) {
  const q = useEmployeeLookup()
  const [search, setSearch] = useState('')
  const term = useDebounced(search, 150).trim().toLowerCase()
  const list = useMemo(() => (q.data ?? [])
    .filter((e) => !departmentFilter || e.department === departmentFilter)
    .filter((e) => !term || `${e.name} ${e.employeeCode} ${e.department} ${e.designation}`.toLowerCase().includes(term)), [q.data, term, departmentFilter])
  const allVisible = list.length > 0 && list.every((e) => value.has(e.id))
  const toggle = (id: number) => { const n = new Set(value); if (n.has(id)) n.delete(id); else n.add(id); onChange(n) }
  const toggleAll = () => { const n = new Set(value); list.forEach((e) => (allVisible ? n.delete(e.id) : n.add(e.id))); onChange(n) }
  return (
    <div className="overflow-hidden rounded-xl border border-border">
      <div className="flex items-center gap-2 border-b border-border bg-surface-2/60 p-2">
        <div className="flex-1"><Input icon={<Search />} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search people…" className="h-8" aria-label="Search employees" /></div>
        <Button size="sm" variant="ghost" onClick={toggleAll} disabled={list.length === 0}>{allVisible ? 'Clear' : 'All'}</Button>
      </div>
      <div className="flex items-center justify-between px-3 py-1.5 text-xs text-muted">
        <span className="inline-flex items-center gap-1"><Users className="size-3.5" />{list.length} shown</span>
        <span className="font-medium text-fg tabular">{value.size} selected</span>
      </div>
      <ul className="max-h-64 overflow-y-auto">
        {q.isPending ? Array.from({ length: 5 }, (_, i) => <li key={i} className="px-3 py-2"><Skeleton className="h-6" /></li>) : list.slice(0, max).map((e) => {
          const on = value.has(e.id)
          return (
            <li key={e.id}>
              <button type="button" onClick={() => toggle(e.id)}
                className={cn('flex w-full cursor-pointer items-center gap-2.5 px-3 py-1.5 text-left text-sm transition-colors', on ? 'bg-brand-50/70 dark:bg-brand-500/10' : 'hover:bg-surface-2')}>
                <span className={cn('grid size-4 shrink-0 place-items-center rounded border', on ? 'border-brand-600 bg-brand-600 text-white' : 'border-border')}>{on && <Check className="size-3" />}</span>
                <Avatar name={e.name} id={e.id} size="xs" />
                <span className="min-w-0 flex-1 truncate">{e.name}</span>
                <span className="shrink-0 text-xs text-muted">{e.department}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

// ---------------- small UI ----------------
export function MiniStat({ label, value, tone }: { label: ReactNode; value: ReactNode; tone?: 'amber' | 'red' | 'green' | 'violet' }) {
  return (
    <div className="rounded-xl bg-surface-2/80 px-3 py-2">
      <div className="text-[11px] text-muted">{label}</div>
      <div className={cn('text-base font-bold tabular', tone === 'amber' && 'text-amber-600 dark:text-amber-400', tone === 'red' && 'text-rose-600 dark:text-rose-400',
        tone === 'green' && 'text-emerald-600 dark:text-emerald-400', tone === 'violet' && 'text-violet-600 dark:text-violet-400')}>{value}</div>
    </div>
  )
}

export function Notice({ tone = 'blue', children, icon }: { tone?: 'blue' | 'amber' | 'red' | 'green'; children: ReactNode; icon?: ReactNode }) {
  const tones = {
    blue: 'border-sky-200 bg-sky-50/80 text-sky-800 dark:border-sky-500/20 dark:bg-sky-500/10 dark:text-sky-200',
    amber: 'border-amber-200 bg-amber-50/80 text-amber-800 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-200',
    red: 'border-rose-200 bg-rose-50/80 text-rose-800 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-200',
    green: 'border-emerald-200 bg-emerald-50/80 text-emerald-800 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-200',
  }
  return <div className={cn('flex items-start gap-2 rounded-xl border px-3 py-2 text-xs [&>svg]:mt-px [&>svg]:size-4 [&>svg]:shrink-0', tones[tone])}>{icon}<div>{children}</div></div>
}

export function ShiftChip({ name, color, className }: { name: string; color: string; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap', className)} style={{ background: `color-mix(in srgb, ${color} 16%, transparent)` }}>
      <span className="size-1.5 rounded-full" style={{ background: color }} />{name}
    </span>
  )
}
