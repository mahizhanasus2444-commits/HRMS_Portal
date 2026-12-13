import { useMemo, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { addMonths, format, startOfMonth } from 'date-fns'
import { CalendarCog, CalendarDays, CalendarOff, Clock3, Coffee, Layers, Moon, Pencil, Plus, Search, Star, Trash2, Users } from 'lucide-react'
import { api, qs, type ApiError } from '../../lib/api'
import { useAction, useDepartments } from '../../lib/queries'
import { useAuth } from '../../lib/auth'
import type { Roster, Shift, ShiftAssignment } from '../../lib/types/attendance-ops'
import { cn, fmtClock, fmtDate, isoDate, toDate } from '../../lib/utils'
import {
  Badge, Button, Card, ConfirmDialog, Drawer, EmptyState, ErrorState, Field, Input, Modal, PageHeader, Segmented, Select, Skeleton, Stat, Table, Tabs, Td, Th,
  useDebounced,
} from '../../components/ui'
import { EmployeeMultiPicker, MonthNav, Notice, ShiftChip } from './components'
import { fmtMins, t5 } from './meta'

type Tab = 'roster' | 'shifts' | 'assignments'
const INVALIDATE = [['attendance-ops']]

export default function ShiftRoster() {
  const { isHr } = useAuth()
  const [params, setParams] = useSearchParams()
  const raw = params.get('tab') as Tab | null
  const tab: Tab = raw && ['roster', 'shifts', 'assignments'].includes(raw) && (raw === 'roster' || isHr) ? raw : 'roster'
  const setTab = (t: Tab) => setParams((p) => { const n = new URLSearchParams(p); n.set('tab', t); return n }, { replace: true })
  const [assign, setAssign] = useState<{ employeeIds: number[]; from?: string; to?: string } | null>(null)
  const [weekOff, setWeekOff] = useState(false)

  return (
    <div className="space-y-6">
      <PageHeader title="Shifts & roster" icon={<CalendarCog />} subtitle="Who works which shift, and when their week-offs are."
        actions={isHr && <>
          <Button variant="secondary" icon={<CalendarOff className="size-4" />} onClick={() => setWeekOff(true)}>Week-offs</Button>
          <Button icon={<Users className="size-4" />} onClick={() => setAssign({ employeeIds: [] })}>Assign shift</Button>
        </>} />
      <Card>
        <div className="px-2 sm:px-3">
          <Tabs value={tab} onChange={setTab} tabs={[
            { value: 'roster', label: 'Roster' },
            ...(isHr ? [{ value: 'shifts' as Tab, label: 'Shift master' }, { value: 'assignments' as Tab, label: 'Assignments' }] : []),
          ]} />
        </div>
        {tab === 'roster' && <RosterGrid canEdit={isHr} onCell={(id, d) => setAssign({ employeeIds: [id], from: d, to: d })} />}
        {tab === 'shifts' && <ShiftMaster />}
        {tab === 'assignments' && <Assignments />}
      </Card>
      {assign && <AssignDrawer initial={assign} onClose={() => setAssign(null)} />}
      {weekOff && <WeekOffModal onClose={() => setWeekOff(false)} />}
    </div>
  )
}

// ---------------- roster grid ----------------
function RosterGrid({ canEdit, onCell }: { canEdit: boolean; onCell: (employeeId: number, date: string) => void }) {
  const [now] = useState(() => new Date())
  const [month, setMonth] = useState(() => startOfMonth(now))
  const [dept, setDept] = useState('')
  const [search, setSearch] = useState('')
  const [onlyRostered, setOnlyRostered] = useState<'all' | 'assigned'>('all')
  const term = useDebounced(search, 250).trim()
  const depts = useDepartments()
  const y = month.getFullYear(), m = month.getMonth() + 1
  const q = useQuery({
    queryKey: ['attendance-ops', 'roster', y, m, dept, term],
    queryFn: () => api.get<Roster>(`/api/shifts/roster${qs({ year: y, month: m, departmentId: dept, search: term })}`),
    placeholderData: keepPreviousData,
  })
  const data = q.data
  const shiftMap = useMemo(() => new Map((data?.shifts ?? []).map((s) => [s.id, s])), [data])
  const holidays = useMemo(() => new Map((data?.holidays ?? []).map((h) => [h.date, h.name])), [data])
  const rows = useMemo(() => (data?.rows ?? []).filter((r) => onlyRostered === 'all' || r.cells.some((c) => c.assigned || c.overridden)), [data, onlyRostered])
  const today = isoDate(now)
  const usage = useMemo(() => {
    const counts = new Map<number, number>()
    rows.forEach((r) => r.cells.forEach((c) => { if (!c.weekOff) counts.set(c.shiftId, (counts.get(c.shiftId) ?? 0) + 1) }))
    return counts
  }, [rows])

  return (
    <div>
      <div className="flex flex-col gap-3 border-b border-border px-4 py-3 lg:flex-row lg:items-center lg:justify-between sm:px-5">
        <div className="flex flex-wrap items-center gap-2">
          <MonthNav value={month} onChange={setMonth} now={now} />
          <Select value={dept} onChange={(e) => setDept(e.target.value)} className="h-8 w-44 text-xs" aria-label="Department">
            <option value="">All departments</option>
            {(depts.data ?? []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </Select>
          <Segmented size="sm" value={onlyRostered} onChange={setOnlyRostered} options={[{ value: 'all', label: 'Everyone' }, { value: 'assigned', label: 'Rostered only' }]} />
        </div>
        <div className="w-full lg:w-56"><Input icon={<Search />} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search people…" className="h-8" aria-label="Search" /></div>
      </div>

      {/* Legend */}
      {data && (
        <div className="flex flex-wrap items-center gap-2 px-4 py-3 text-xs sm:px-5">
          {data.shifts.filter((s) => s.isActive || usage.has(s.id)).map((s) => (
            <span key={s.id} className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-2 py-1">
              <span className="grid size-4 place-items-center rounded text-[9px] font-bold text-white" style={{ background: s.color }}>{s.code[0]}</span>
              <span className="font-medium">{s.name}</span>
              <span className="text-muted tabular">{s.startTime}–{s.endTime}</span>
              {s.isDefault && <Star className="size-3 fill-amber-400 text-amber-400" />}
            </span>
          ))}
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border px-2 py-1"><span className="grid size-4 place-items-center rounded bg-slate-200 text-[9px] font-bold text-slate-500 dark:bg-slate-700 dark:text-slate-300">W</span>Week-off</span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border px-2 py-1"><span className="size-2 rounded-full bg-fuchsia-500" />Override</span>
          {canEdit && <span className="text-muted">· Click a cell to change that day</span>}
        </div>
      )}

      {q.isPending ? (
        <div className="space-y-2 p-5">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-8" />)}</div>
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState icon={<CalendarDays />} title="No one to show" description={onlyRostered === 'assigned' ? 'Nobody has a specific shift this month — everyone is on the default shift.' : 'Try another department or search.'} />
      ) : (
        <div className={cn('max-h-[70vh] overflow-auto border-t border-border transition-opacity', q.isPlaceholderData && 'opacity-60')}>
          <table className="w-max min-w-full border-separate border-spacing-0 text-xs">
            <thead>
              <tr>
                <th className="sticky top-0 left-0 z-30 min-w-52 border-b border-r border-border bg-surface-2 px-3 py-2 text-left text-[11px] font-semibold tracking-wider text-muted uppercase">Employee</th>
                {data!.days.map((d) => {
                  const dt = toDate(d)!
                  const hol = holidays.get(d)
                  const wk = dt.getDay() === 0 || dt.getDay() === 6
                  return (
                    <th key={d} title={hol} className={cn('sticky top-0 z-20 w-9 min-w-9 border-b border-border px-0.5 py-1.5 text-center font-medium',
                      hol ? 'bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-200' : wk ? 'bg-surface-2 text-muted' : 'bg-surface-2',
                      d === today && 'ring-2 ring-brand-500 ring-inset')}>
                      <div className="text-[9px] uppercase">{format(dt, 'EEEEE')}</div>
                      <div className="tabular">{format(dt, 'd')}</div>
                    </th>
                  )
                })}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="group">
                  <td className="sticky left-0 z-10 border-b border-r border-border bg-surface px-3 py-1.5 group-hover:bg-surface-2">
                    <div className="truncate text-[13px] font-medium">{r.name}</div>
                    <div className="truncate text-[11px] text-muted">{r.code} · {r.department}</div>
                  </td>
                  {r.cells.map((c, i) => {
                    const d = data!.days[i]
                    const s = shiftMap.get(c.shiftId)
                    const hol = holidays.get(d)
                    const label = c.weekOff ? 'Week-off' : hol ? `Holiday: ${hol}` : s ? `${s.name} ${s.startTime}–${s.endTime}` : ''
                    return (
                      <td key={d} className={cn('border-b border-border p-0.5 text-center', d === today && 'bg-brand-50/40 dark:bg-brand-500/5')}>
                        <button type="button" disabled={!canEdit} onClick={() => onCell(r.id, d)} title={`${r.name} · ${fmtDate(d, 'EEE dd MMM')} · ${label}${c.overridden ? ' (override)' : ''}`}
                          className={cn('relative grid h-7 w-8 place-items-center rounded-md text-[10px] font-bold transition-transform', canEdit && 'cursor-pointer hover:scale-110',
                            c.weekOff ? 'bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500' : hol ? 'bg-brand-100/70 text-brand-600 dark:bg-brand-500/20 dark:text-brand-200' : '')}
                          style={!c.weekOff && !hol && s ? { background: `color-mix(in srgb, ${s.color} ${c.assigned ? 30 : 12}%, transparent)`, color: s.color } : undefined}>
                          {c.weekOff ? 'W' : hol ? 'H' : s?.code[0]}
                          {c.overridden && <span className="absolute -top-0.5 -right-0.5 size-1.5 rounded-full bg-fuchsia-500" />}
                        </button>
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && <div className="px-5 py-3 text-xs text-muted">{rows.length} employees · lighter cells use the default shift, stronger colours are explicit assignments.</div>}
    </div>
  )
}

// ---------------- shift master ----------------
const blankShift = { name: '', code: '', startTime: '09:30', endTime: '18:30', graceMinutes: 15, breakMinutes: 60, color: '#6366f1', isDefault: false, isActive: true }

function ShiftMaster() {
  const q = useQuery({ queryKey: ['attendance-ops', 'shifts'], queryFn: () => api.get<Shift[]>('/api/shifts') })
  const [editing, setEditing] = useState<Shift | 'new' | null>(null)
  const [deleting, setDeleting] = useState<Shift | null>(null)
  const del = useAction((id: number) => api.del<{ deactivated?: boolean }>(`/api/shifts/${id}`), {
    success: (r) => (r?.deactivated ? 'Shift is in use — deactivated instead' : 'Shift deleted'), invalidate: INVALIDATE, onSuccess: () => setDeleting(null),
  })
  const list = q.data ?? []

  return (
    <div className="p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="grid flex-1 grid-cols-2 gap-3 sm:grid-cols-3 lg:max-w-2xl">
          <Stat label="Shifts" value={list.filter((s) => s.isActive).length} icon={<Layers />} />
          <Stat label="Night / cross-midnight" value={list.filter((s) => s.crossesMidnight && s.isActive).length} icon={<Moon />} tone="violet" />
          <Stat label="On non-default shift" value={list.filter((s) => !s.isDefault).reduce((a, s) => a + (s.assignedEmployees ?? 0), 0)} icon={<Users />} tone="blue" />
        </div>
        <Button icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>New shift</Button>
      </div>
      {q.isPending ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-40 rounded-2xl" />)}</div>
      ) : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : list.length === 0 ? (
        <EmptyState icon={<Clock3 />} title="No shifts yet" description="Create the general shift first; it becomes the default." action={<Button size="sm" onClick={() => setEditing('new')}>New shift</Button>} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {list.map((s) => (
            <div key={s.id} className={cn('card card-hover relative overflow-hidden p-4', !s.isActive && 'opacity-60')}>
              <span className="absolute inset-y-0 left-0 w-1.5" style={{ background: s.color }} />
              <div className="flex items-start justify-between gap-2 pl-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h4 className="truncate font-bold">{s.name}</h4>
                    <Badge tone="gray">{s.code}</Badge>
                    {s.isDefault && <Badge tone="amber"><Star className="size-3" />Default</Badge>}
                    {!s.isActive && <Badge tone="gray">Inactive</Badge>}
                  </div>
                  <div className="font-display mt-1 text-2xl font-extrabold tracking-tight tabular">{fmtClock(s.startTime)} – {fmtClock(s.endTime)}</div>
                </div>
                <div className="flex shrink-0 gap-1">
                  <Button size="icon" variant="ghost" aria-label="Edit" onClick={() => setEditing(s)}><Pencil className="size-4" /></Button>
                  {!s.isDefault && <Button size="icon" variant="ghost" aria-label="Delete" onClick={() => setDeleting(s)}><Trash2 className="size-4" /></Button>}
                </div>
              </div>
              <Timeline shift={s} />
              <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 pl-2 text-xs text-muted">
                <span className="inline-flex items-center gap-1"><Clock3 className="size-3.5" />{fmtMins(s.netMinutes)} net</span>
                <span className="inline-flex items-center gap-1"><Coffee className="size-3.5" />{s.breakMinutes}m break</span>
                <span>{s.graceMinutes}m grace</span>
                {s.crossesMidnight && <span className="inline-flex items-center gap-1 text-violet-600 dark:text-violet-300"><Moon className="size-3.5" />Crosses midnight</span>}
                <span className="inline-flex items-center gap-1"><Users className="size-3.5" />{s.assignedEmployees ?? 0} assigned</span>
              </div>
            </div>
          ))}
        </div>
      )}
      {editing && <ShiftForm shift={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      <ConfirmDialog open={!!deleting} onClose={() => setDeleting(null)} tone="danger" confirmLabel="Delete" loading={del.isPending}
        title={`Delete ${deleting?.name}?`} description="If the shift is used in the roster it will be deactivated instead." onConfirm={() => deleting && del.mutate(deleting.id)} />
    </div>
  )
}

/** 24-hour bar showing when the shift runs. */
function Timeline({ shift }: { shift: Shift }) {
  const toM = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m }
  const a = toM(shift.startTime), b = toM(shift.endTime)
  const segs = b > a ? [[a, b]] : [[a, 1440], [0, b]]
  return (
    <div className="mt-3 pl-2">
      <div className="relative h-2.5 overflow-hidden rounded-full bg-slate-100 dark:bg-white/5">
        {segs.map(([s, e], i) => <span key={i} className="absolute inset-y-0 rounded-full" style={{ left: `${(s / 1440) * 100}%`, width: `${((e - s) / 1440) * 100}%`, background: shift.color }} />)}
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-muted tabular"><span>00</span><span>06</span><span>12</span><span>18</span><span>24</span></div>
    </div>
  )
}

function ShiftForm({ shift, onClose }: { shift: Shift | null; onClose: () => void }) {
  const [f, setF] = useState(() => shift ? { ...blankShift, ...shift } : blankShift)
  const [err, setErr] = useState<ApiError | null>(null)
  const save = useAction((body: object) => (shift ? api.put(`/api/shifts/${shift.id}`, body) : api.post('/api/shifts', body)), {
    success: shift ? 'Shift updated' : 'Shift created', invalidate: INVALIDATE, onSuccess: onClose, silentError: true,
  })
  const crosses = f.endTime <= f.startTime
  const submit = (e: FormEvent) => {
    e.preventDefault()
    save.mutate({ ...f, startTime: t5(f.startTime), endTime: t5(f.endTime), graceMinutes: Number(f.graceMinutes), breakMinutes: Number(f.breakMinutes) }, { onError: setErr })
  }
  const fe = (k: string) => err?.field(k)
  return (
    <Modal open onClose={onClose} title={shift ? `Edit ${shift.name}` : 'New shift'} description="Late marks and overtime are measured against the employee's shift."
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="shift-form" loading={save.isPending}>Save</Button></>}>
      <form id="shift-form" onSubmit={submit} className="space-y-4">
        <div className="grid grid-cols-3 gap-4">
          <Field label="Name" required error={fe('name')} className="col-span-2"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required maxLength={100} /></Field>
          <Field label="Code" required error={fe('code')}><Input value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} required maxLength={20} /></Field>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Start" required error={fe('startTime')}><Input type="time" value={f.startTime} onChange={(e) => setF({ ...f, startTime: e.target.value })} required /></Field>
          <Field label="End" required error={fe('endTime')} hint={crosses ? 'Ends the next day' : undefined}><Input type="time" value={f.endTime} onChange={(e) => setF({ ...f, endTime: e.target.value })} required /></Field>
          <Field label="Grace (min)" error={fe('graceMinutes')}><Input type="number" min={0} max={120} value={f.graceMinutes} onChange={(e) => setF({ ...f, graceMinutes: Number(e.target.value) })} /></Field>
          <Field label="Break (min)" error={fe('breakMinutes')}><Input type="number" min={0} max={180} value={f.breakMinutes} onChange={(e) => setF({ ...f, breakMinutes: Number(e.target.value) })} /></Field>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <Field label="Colour" error={fe('color')}><input type="color" value={f.color} onChange={(e) => setF({ ...f, color: e.target.value })} className="h-10 w-16 cursor-pointer rounded-lg border border-border bg-surface" /></Field>
          <label className="mt-5 inline-flex cursor-pointer items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-brand-600" checked={f.isDefault} onChange={(e) => setF({ ...f, isDefault: e.target.checked })} />Default shift</label>
          <label className="mt-5 inline-flex cursor-pointer items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-brand-600" checked={f.isActive} onChange={(e) => setF({ ...f, isActive: e.target.checked })} />Active</label>
        </div>
        {crosses && <Notice tone="blue" icon={<Moon />}>This shift crosses midnight — punches after midnight count toward the start date.</Notice>}
        {err && !Object.keys(err.fieldErrors).length && <Notice tone="red">{err.message}</Notice>}
      </form>
    </Modal>
  )
}

// ---------------- assignments list ----------------
function Assignments() {
  const [dept, setDept] = useState('')
  const [search, setSearch] = useState('')
  const term = useDebounced(search, 200).trim().toLowerCase()
  const depts = useDepartments()
  const q = useQuery({ queryKey: ['attendance-ops', 'assignments', dept], queryFn: () => api.get<ShiftAssignment[]>(`/api/shifts/assignments${qs({ departmentId: dept })}`) })
  const [removing, setRemoving] = useState<ShiftAssignment | null>(null)
  const del = useAction((id: number) => api.del(`/api/shifts/assignments/${id}`), { success: 'Assignment removed', invalidate: INVALIDATE, onSuccess: () => setRemoving(null) })
  const rows = (q.data ?? []).filter((a) => !term || `${a.employee} ${a.employeeCode} ${a.shift}`.toLowerCase().includes(term))
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-5 py-3">
        <Select value={dept} onChange={(e) => setDept(e.target.value)} className="h-8 w-48 text-xs" aria-label="Department">
          <option value="">All departments</option>
          {(depts.data ?? []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </Select>
        <div className="ml-auto w-full sm:w-56"><Input icon={<Search />} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search…" className="h-8" /></div>
      </div>
      {q.isPending ? <div className="space-y-2 p-5">{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-10" />)}</div>
        : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} />
          : rows.length === 0 ? <EmptyState icon={<Users />} title="No assignments" description="Everyone is on the default shift. Use “Assign shift” to roster people." />
            : (
              <Table className="max-h-[65vh] overflow-y-auto">
                <thead className="sticky top-0 z-10"><tr><Th>Employee</Th><Th>Shift</Th><Th>From</Th><Th>To</Th><Th>Assigned by</Th><Th /></tr></thead>
                <tbody>
                  {rows.map((a) => (
                    <tr key={a.id} className="hover:bg-surface-2/60">
                      <Td><div className="font-medium">{a.employee}</div><div className="text-xs text-muted">{a.employeeCode} · {a.department}</div></Td>
                      <Td><ShiftChip name={a.shift} color={a.color} /></Td>
                      <Td className="tabular">{fmtDate(a.fromDate)}</Td>
                      <Td className="tabular">{fmtDate(a.toDate)}</Td>
                      <Td className="text-xs text-muted">{a.createdBy ?? '—'}<div>{fmtDate(a.createdAt, 'dd MMM, hh:mm a')}</div></Td>
                      <Td className="text-right"><Button size="icon" variant="ghost" aria-label="Remove" onClick={() => setRemoving(a)}><Trash2 className="size-4" /></Button></Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
      <ConfirmDialog open={!!removing} onClose={() => setRemoving(null)} tone="danger" confirmLabel="Remove" loading={del.isPending}
        title="Remove this assignment?" description={removing ? `${removing.employee} returns to their previous / default shift for ${fmtDate(removing.fromDate)} – ${fmtDate(removing.toDate)}.` : undefined}
        onConfirm={() => removing && del.mutate(removing.id)} />
    </div>
  )
}

// ---------------- assign drawer ----------------
function AssignDrawer({ initial, onClose }: { initial: { employeeIds: number[]; from?: string; to?: string }; onClose: () => void }) {
  const [now] = useState(() => new Date())
  const shifts = useQuery({ queryKey: ['attendance-ops', 'shifts'], queryFn: () => api.get<Shift[]>('/api/shifts') })
  const [ids, setIds] = useState(() => new Set(initial.employeeIds))
  const [shiftId, setShiftId] = useState<number | null>(null)
  const [from, setFrom] = useState(initial.from ?? isoDate(now))
  const [to, setTo] = useState(initial.to ?? isoDate(addMonths(startOfMonth(now), 2)))
  const [err, setErr] = useState<ApiError | null>(null)
  const [singleDayOff, setSingleDayOff] = useState(false)
  const save = useAction((body: object) => api.post<{ assigned: number }>('/api/shifts/assignments', body), {
    success: (r) => `Shift assigned to ${r.assigned} employee${r.assigned === 1 ? '' : 's'}`, invalidate: INVALIDATE, onSuccess: onClose, silentError: true,
  })
  const markOff = useAction((mode: string) => api.post('/api/shifts/week-offs', { employeeIds: [...ids], allEmployees: false, dates: [from], mode, reason: 'Set from roster' }), {
    success: 'Roster updated', invalidate: INVALIDATE, onSuccess: onClose,
  })
  const active = (shifts.data ?? []).filter((s) => s.isActive)
  const sel = active.find((s) => s.id === shiftId) ?? null
  const isSingle = initial.from && initial.from === initial.to && initial.employeeIds.length === 1

  return (
    <Drawer open onClose={onClose} title="Assign shift" description="Later assignments override earlier ones for overlapping days." width="max-w-xl"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button loading={save.isPending} disabled={!shiftId || ids.size === 0} onClick={() => save.mutate({ employeeIds: [...ids], shiftId, fromDate: from, toDate: to }, { onError: setErr })}>
          Assign to {ids.size || '…'}
        </Button></>}>
      <div className="space-y-5">
        <div>
          <div className="mb-2 text-xs font-medium text-muted">Shift</div>
          {shifts.isPending ? <Skeleton className="h-20" /> : (
            <div className="grid grid-cols-2 gap-2">
              {active.map((s) => (
                <button key={s.id} type="button" onClick={() => setShiftId(s.id)}
                  className={cn('cursor-pointer rounded-xl border p-3 text-left transition-all', shiftId === s.id ? 'border-brand-500 ring-4 ring-brand-500/10' : 'border-border hover:border-brand-300')}>
                  <div className="flex items-center gap-2 text-sm font-semibold"><span className="size-2.5 rounded-full" style={{ background: s.color }} />{s.name}</div>
                  <div className="mt-0.5 text-xs text-muted tabular">{fmtClock(s.startTime)} – {fmtClock(s.endTime)}{s.crossesMidnight && ' (+1)'}</div>
                </button>
              ))}
            </div>
          )}
          {err?.field('shiftId') && <p className="mt-1 text-xs text-rose-600">{err.field('shiftId')}</p>}
        </div>
        <div className="grid grid-cols-2 gap-4">
          <Field label="From" required error={err?.field('fromDate')}><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="To" required error={err?.field('toDate')}><Input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></Field>
        </div>
        {isSingle && (
          <div className="rounded-xl border border-dashed border-border p-3">
            <label className="flex cursor-pointer items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-brand-600" checked={singleDayOff} onChange={(e) => setSingleDayOff(e.target.checked)} />Change week-off for {fmtDate(from, 'EEE dd MMM')} instead</label>
            {singleDayOff && (
              <div className="mt-2 flex flex-wrap gap-2">
                <Button size="sm" variant="outline" loading={markOff.isPending} onClick={() => markOff.mutate('WeekOff')}>Mark as week-off</Button>
                <Button size="sm" variant="outline" loading={markOff.isPending} onClick={() => markOff.mutate('Working')}>Mark as working day</Button>
                <Button size="sm" variant="ghost" loading={markOff.isPending} onClick={() => markOff.mutate('Clear')}>Clear override</Button>
              </div>
            )}
          </div>
        )}
        <div>
          <div className="mb-2 text-xs font-medium text-muted">Employees {err?.field('employeeIds') && <span className="text-rose-600">· {err.field('employeeIds')}</span>}</div>
          <EmployeeMultiPicker value={ids} onChange={setIds} />
        </div>
        {sel && <Notice icon={<Clock3 />}>{ids.size} employee(s) will work <b>{sel.name}</b> ({fmtClock(sel.startTime)}–{fmtClock(sel.endTime)}) from {fmtDate(from)} to {fmtDate(to)}. They'll be notified.</Notice>}
        {err && !Object.keys(err.fieldErrors).length && <Notice tone="red">{err.message}</Notice>}
      </div>
    </Drawer>
  )
}

// ---------------- week-off overrides ----------------
function WeekOffModal({ onClose }: { onClose: () => void }) {
  const depts = useDepartments()
  const [mode, setMode] = useState<'WeekOff' | 'Working' | 'Clear'>('WeekOff')
  const [everyone, setEveryone] = useState(false)
  const [dept, setDept] = useState('')
  const [ids, setIds] = useState<Set<number>>(new Set())
  const [dates, setDates] = useState<string[]>([])
  const [pick, setPick] = useState('')
  const [reason, setReason] = useState('')
  const save = useAction((body: object) => api.post<{ changed: number; employees: number }>('/api/shifts/week-offs', body), {
    success: (r) => `Updated ${r.changed} day(s) for ${r.employees} employee(s)`, invalidate: INVALIDATE, onSuccess: onClose,
  })
  const addDate = () => { if (pick && !dates.includes(pick)) setDates([...dates, pick].sort()); setPick('') }
  const deptName = (depts.data ?? []).find((d) => String(d.id) === dept)?.name
  const ok = dates.length > 0 && (everyone || ids.size > 0) && (mode === 'Clear' || reason.trim().length >= 3)
  return (
    <Modal open onClose={onClose} size="lg" title="Week-off overrides" description="Mark specific dates as week-off or working — e.g. a rotating Saturday."
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button disabled={!ok} loading={save.isPending} onClick={() => save.mutate({ employeeIds: [...ids], allEmployees: everyone, departmentId: everyone && dept ? Number(dept) : null, dates, mode, reason })}>Apply</Button></>}>
      <div className="space-y-4">
        <Segmented value={mode} onChange={setMode} options={[{ value: 'WeekOff', label: 'Mark week-off' }, { value: 'Working', label: 'Mark working day' }, { value: 'Clear', label: 'Clear override' }]} />
        <div>
          <div className="mb-1.5 text-xs font-medium text-muted">Dates</div>
          <div className="flex gap-2"><Input type="date" value={pick} onChange={(e) => setPick(e.target.value)} className="w-48" /><Button variant="secondary" onClick={addDate} disabled={!pick} icon={<Plus className="size-4" />}>Add</Button></div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {dates.length === 0 ? <span className="text-xs text-muted">No dates yet.</span> : dates.map((d) => (
              <button key={d} type="button" onClick={() => setDates(dates.filter((x) => x !== d))} className="cursor-pointer" title="Remove"><Badge tone="brand">{fmtDate(d, 'EEE dd MMM')} ×</Badge></button>
            ))}
          </div>
        </div>
        <label className="inline-flex cursor-pointer items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-brand-600" checked={everyone} onChange={(e) => setEveryone(e.target.checked)} />Apply to everyone{everyone && deptName ? ` in ${deptName}` : ''}</label>
        {everyone ? (
          <Select value={dept} onChange={(e) => setDept(e.target.value)} className="w-60"><option value="">All departments</option>{(depts.data ?? []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select>
        ) : <EmployeeMultiPicker value={ids} onChange={setIds} />}
        {mode !== 'Clear' && <Field label="Reason" required><Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Rotating Saturday support" maxLength={300} /></Field>}
      </div>
    </Modal>
  )
}
