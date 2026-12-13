/* Shared building blocks for the support desk module pages. */
import { useMemo, useState, type ReactNode } from 'react'
import { X, Plus } from 'lucide-react'
import { Avatar, Badge, Select } from '../../components/ui'
import { useEmployeeLookup, useProjects } from '../../lib/queries'
import type { SupportLevel, SupportPriority, SupportStatus } from '../../lib/types/support'
import { cn } from '../../lib/utils'
import { label, LEVEL_COLORS, priorityTone, statusTone } from './helpers'

export function StatusPill({ status }: { status: SupportStatus }) {
  return <Badge tone={statusTone[status]} dot>{label(status)}</Badge>
}

export function PriorityBadge({ priority, compact }: { priority: SupportPriority; compact?: boolean }) {
  return (
    <Badge tone={priorityTone[priority]} className={cn(priority === 'Critical' && 'font-semibold')}>
      {compact ? priority[0] : priority}
    </Badge>
  )
}

export function LevelChip({ level }: { level: SupportLevel }) {
  return (
    <span className="inline-flex h-5 items-center rounded-md px-1.5 text-[11px] font-bold text-white tabular" style={{ background: LEVEL_COLORS[level] }}>
      {level}
    </span>
  )
}

export function ProductTag({ name, color, code }: { name: string; color?: string | null; code?: string }) {
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 truncate text-xs font-medium" title={name}>
      <span className="size-2 shrink-0 rounded-full" style={{ background: color ?? '#94a3b8' }} />
      <span className="truncate">{code ?? name}</span>
    </span>
  )
}

export function PersonCell({ id, name, sub }: { id?: number | null; name: string | null | undefined; sub?: ReactNode }) {
  if (!name) return <span className="text-xs text-muted italic">Unassigned</span>
  return (
    <span className="flex min-w-0 items-center gap-2">
      <Avatar id={id ?? name} name={name} size="xs" />
      <span className="min-w-0">
        <span className="block truncate text-sm">{name}</span>
        {sub && <span className="block truncate text-[11px] text-muted">{sub}</span>}
      </span>
    </span>
  )
}

/** Product (= Project) dropdown. */
export function ProductSelect({ value, onChange, allLabel, required, className }: {
  value: number | '' | null | undefined; onChange: (v: number | '') => void; allLabel?: string; required?: boolean; className?: string }) {
  const projects = useProjects()
  return (
    <Select value={value ?? ''} required={required} className={className} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : '')}>
      <option value="">{allLabel ?? 'Select product'}</option>
      {projects.data?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
    </Select>
  )
}

/** Single employee dropdown (active employees). */
export function EmployeeSelect({ value, onChange, placeholder = 'Select person', className, onlyIds }: {
  value: number | '' | null | undefined; onChange: (v: number | null) => void; placeholder?: string; className?: string; onlyIds?: number[] }) {
  const people = useEmployeeLookup()
  const list = useMemo(() => (onlyIds ? (people.data ?? []).filter((p) => onlyIds.includes(p.id)) : people.data ?? []), [people.data, onlyIds])
  return (
    <Select value={value ?? ''} className={className} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}>
      <option value="">{placeholder}</option>
      {list.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.designation}</option>)}
    </Select>
  )
}

/** Multi-employee picker: chips + an "add" dropdown. */
export function EmployeePicker({ value, onChange, placeholder = 'Add person…' }: { value: number[]; onChange: (ids: number[]) => void; placeholder?: string }) {
  const people = useEmployeeLookup()
  const [q, setQ] = useState('')
  const byId = useMemo(() => new Map((people.data ?? []).map((p) => [p.id, p])), [people.data])
  const options = (people.data ?? []).filter((p) => !value.includes(p.id) && (!q || p.name.toLowerCase().includes(q.toLowerCase()))).slice(0, 50)
  return (
    <div className="rounded-xl border border-border bg-surface/90 p-2">
      <div className="flex flex-wrap gap-1.5">
        {value.map((id) => (
          <span key={id} className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 py-0.5 pr-1 pl-0.5 text-xs font-medium text-brand-700 dark:bg-brand-500/15 dark:text-brand-200">
            <Avatar id={id} name={byId.get(id)?.name ?? '?'} size="xs" />
            {byId.get(id)?.name ?? `#${id}`}
            <button type="button" className="grid size-4 cursor-pointer place-items-center rounded-full hover:bg-brand-100 dark:hover:bg-brand-500/30" aria-label="Remove"
              onClick={() => onChange(value.filter((v) => v !== id))}><X className="size-3" /></button>
          </span>
        ))}
        {value.length === 0 && <span className="px-1 py-0.5 text-xs text-muted">No one selected</span>}
      </div>
      <div className="mt-2 flex gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter…" className="h-8 w-28 rounded-lg border border-border bg-surface px-2 text-xs focus:outline-none" />
        <select value="" onChange={(e) => { if (e.target.value) { onChange([...value, Number(e.target.value)]); setQ('') } }}
          className="h-8 min-w-0 flex-1 cursor-pointer rounded-lg border border-border bg-surface px-2 text-xs focus:outline-none">
          <option value="">{placeholder}</option>
          {options.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.department}</option>)}
        </select>
      </div>
    </div>
  )
}

/** Multi-select chips (toggle on/off). */
export function ChipGroup<T extends string>({ options, value, onChange, renderLabel, size = 'md' }: {
  options: T[]; value: T[]; onChange: (v: T[]) => void; renderLabel?: (v: T) => ReactNode; size?: 'sm' | 'md' }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const on = value.includes(o)
        return (
          <button key={o} type="button" onClick={() => onChange(on ? value.filter((v) => v !== o) : [...value, o])}
            className={cn('inline-flex cursor-pointer items-center gap-1 rounded-full border font-medium transition-all',
              size === 'sm' ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs',
              on ? 'border-brand-400 bg-brand-gradient text-white shadow-sm' : 'border-border bg-surface text-muted hover:border-brand-300 hover:text-fg')}>
            {on ? <X className="size-3" /> : <Plus className="size-3" />}
            {renderLabel ? renderLabel(o) : label(o)}
          </button>
        )
      })}
    </div>
  )
}

export interface TipRow { name: ReactNode; value: ReactNode; color?: string }
export function ChartTip({ title, rows }: { title?: ReactNode; rows: TipRow[] }) {
  if (!rows.length) return null
  return (
    <div className="card min-w-36 px-3 py-2 text-xs shadow-lg">
      {title && <div className="mb-1 font-semibold text-fg">{title}</div>}
      {rows.map((r, i) => (
        <div key={i} className="flex items-center justify-between gap-4 py-0.5">
          <span className="flex items-center gap-1.5 text-muted">
            {r.color && <span className="size-2 rounded-full" style={{ background: r.color }} />}
            {r.name}
          </span>
          <span className="font-medium text-fg tabular">{r.value}</span>
        </div>
      ))}
    </div>
  )
}

const FACES = ['😞', '🙁', '😐', '🙂', '😄']
export function FeedbackFaces({ value, onChange, size = 'md' }: { value: number | null | undefined; onChange?: (v: number) => void; size?: 'sm' | 'md' }) {
  return (
    <div className="inline-flex gap-1">
      {FACES.map((f, i) => {
        const n = i + 1
        const on = value === n
        const Tag = onChange ? 'button' : 'span'
        return (
          <Tag key={n} type={onChange ? 'button' : undefined} onClick={onChange ? () => onChange(n) : undefined} title={`${n} / 5`}
            className={cn('grid place-items-center rounded-full transition-all', size === 'sm' ? 'size-6 text-sm' : 'size-9 text-xl',
              onChange && 'cursor-pointer hover:scale-110', on ? 'bg-brand-50 ring-2 ring-brand-400 dark:bg-brand-500/20' : value ? 'opacity-35 grayscale' : 'opacity-70')}>
            {f}
          </Tag>
        )
      })}
    </div>
  )
}

/** Small bordered "key: value" row used inside drawers. */
export function Meta({ label: l, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] font-semibold tracking-wide text-muted uppercase">{l}</div>
      <div className="mt-0.5 truncate text-sm">{children ?? '—'}</div>
    </div>
  )
}

/** Gradient icon tile. */
export function IconTile({ children, from = 'from-brand-500', to = 'to-violet-600', className }: { children: ReactNode; from?: string; to?: string; className?: string }) {
  return (
    <div className={cn('grid size-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br text-white shadow-md ring-1 ring-white/25 ring-inset [&>svg]:size-5', from, to, className)}>
      {children}
    </div>
  )
}
