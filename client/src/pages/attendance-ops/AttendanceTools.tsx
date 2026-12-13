import { useMemo, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { addDays, startOfMonth } from 'date-fns'
import { AlarmClockOff, CalendarX2, ClipboardPen, Eraser, FileClock, Fingerprint, History, LogOut, Search, ShieldCheck, Wrench } from 'lucide-react'
import { api, qs, type ApiError } from '../../lib/api'
import { useAction, useDepartments, useLeaveTypes } from '../../lib/queries'
import type { LateDaysResult, MissingLeaveRow, NoOutPunchRow, PunchLookup } from '../../lib/types/attendance-ops'
import { cn, fmtDate, fmtTime, isoDate, minutesToHm } from '../../lib/utils'
import {
  Avatar, Badge, Button, Card, EmptyState, ErrorState, Field, Input, Modal, PageHeader, Segmented, Select, Skeleton, StatusBadge, Table, Tabs, Td, Textarea, Th, useDebounced,
} from '../../components/ui'
import { EmployeeSelect, MiniStat, Notice, ShiftChip } from './components'
import { fmtMins, hm, t5 } from './meta'

type Tab = 'no-out' | 'missing-leave' | 'manual' | 'omit-late' | 'punch'
const TABS: { value: Tab; label: string }[] = [
  { value: 'no-out', label: 'No out-punch' }, { value: 'missing-leave', label: 'Missing leave' }, { value: 'manual', label: 'Manual leave entry' },
  { value: 'omit-late', label: 'Omit late' }, { value: 'punch', label: 'Punch correction' },
]
const INVALIDATE = [['attendance-ops'], ['attendance'], ['leave'], ['permissions'], ['dashboard']]

export default function AttendanceTools() {
  const [params, setParams] = useSearchParams()
  const raw = params.get('tab') as Tab | null
  const tab: Tab = raw && TABS.some((t) => t.value === raw) ? raw : 'no-out'
  const setTab = (t: Tab) => setParams((p) => { const n = new URLSearchParams(p); n.set('tab', t); return n }, { replace: true })
  return (
    <div className="space-y-6">
      <PageHeader title="Attendance tools" icon={<Wrench />} subtitle="Fix punches, fill missing leave and waive late marks — every change is audit-logged." />
      <Card>
        <div className="px-2 sm:px-3"><Tabs value={tab} onChange={setTab} tabs={TABS} /></div>
        {tab === 'no-out' && <NoOutPunch />}
        {tab === 'missing-leave' && <MissingLeave />}
        {tab === 'manual' && <ManualEntry />}
        {tab === 'omit-late' && <OmitLate />}
        {tab === 'punch' && <PunchCorrection />}
      </Card>
    </div>
  )
}

function Toolbar({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-wrap items-end gap-3 border-b border-border px-4 py-3 sm:px-5">{children}</div>
}
function DeptSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const depts = useDepartments()
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)} className="h-9 w-44 text-xs" aria-label="Department">
      <option value="">All departments</option>
      {(depts.data ?? []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
    </Select>
  )
}
function useSelection() {
  const [sel, setSel] = useState<Set<string>>(new Set())
  const toggle = (k: string) => setSel((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n })
  return { sel, setSel, toggle }
}

// =============== No out-punch ===============
function NoOutPunch() {
  const [now] = useState(() => new Date())
  const [from, setFrom] = useState(isoDate(addDays(now, -45)))
  const [to, setTo] = useState(isoDate(addDays(now, -1)))
  const [dept, setDept] = useState('')
  const [search, setSearch] = useState('')
  const term = useDebounced(search, 200).trim().toLowerCase()
  const q = useQuery({ queryKey: ['attendance-ops', 'no-out', from, to, dept], queryFn: () => api.get<NoOutPunchRow[]>(`/api/attendance-tools/no-out-punch${qs({ from, to, departmentId: dept })}`), placeholderData: keepPreviousData })
  const { sel, setSel, toggle } = useSelection()
  const [dialog, setDialog] = useState<NoOutPunchRow[] | null>(null)
  const rows = (q.data ?? []).filter((r) => !term || `${r.employee} ${r.employeeCode} ${r.department}`.toLowerCase().includes(term))
  const all = rows.length > 0 && rows.every((r) => sel.has(String(r.id)))

  return (
    <div>
      <Toolbar>
        <Field label="From"><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 w-40" /></Field>
        <Field label="To"><Input type="date" value={to} max={isoDate(addDays(now, -1))} onChange={(e) => setTo(e.target.value)} className="h-9 w-40" /></Field>
        <DeptSelect value={dept} onChange={setDept} />
        <div className="w-full sm:w-52"><Input icon={<Search />} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search…" className="h-9" /></div>
        <div className="ml-auto">{sel.size > 0 && <Button size="sm" icon={<LogOut className="size-3.5" />} onClick={() => setDialog(rows.filter((r) => sel.has(String(r.id))))}>Fix selected ({sel.size})</Button>}</div>
      </Toolbar>
      {q.isPending ? <ListSkeleton /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : rows.length === 0 ? (
        <EmptyState icon={<ShieldCheck />} title="No missing out-punches" description="Everyone who clocked in also clocked out in this period." />
      ) : (
        <Table className="max-h-[65vh] overflow-y-auto">
          <thead className="sticky top-0 z-10"><tr>
            <Th className="w-10"><input type="checkbox" className="size-4 accent-brand-600" checked={all} onChange={() => setSel(all ? new Set() : new Set(rows.map((r) => String(r.id))))} aria-label="Select all" /></Th>
            <Th>Date</Th><Th>Employee</Th><Th>Shift</Th><Th>Clock in</Th><Th>Status</Th><Th>Notes</Th><Th />
          </tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className={cn('hover:bg-surface-2/60', sel.has(String(r.id)) && 'bg-brand-50/50 dark:bg-brand-500/5')}>
                <Td><input type="checkbox" className="size-4 accent-brand-600" checked={sel.has(String(r.id))} onChange={() => toggle(String(r.id))} aria-label={`Select ${r.employee}`} /></Td>
                <Td className="whitespace-nowrap">{fmtDate(r.date, 'EEE, dd MMM')}</Td>
                <Td><EmpCell name={r.employee} id={r.employeeId} sub={`${r.employeeCode} · ${r.department}`} /></Td>
                <Td><ShiftChip name={r.shift} color={r.color} /> <span className="text-xs text-muted">ends {r.shiftEnd}</span></Td>
                <Td className="tabular">{fmtTime(r.clockIn)}</Td>
                <Td><StatusBadge status={r.status} /></Td>
                <Td className="max-w-48 truncate text-xs text-muted" >{r.notes ?? '—'}</Td>
                <Td className="text-right"><Button size="sm" variant="outline" onClick={() => setDialog([r])}>Fix</Button></Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      {dialog && <NoOutDialog rows={dialog} onClose={() => setDialog(null)} onDone={() => { setSel(new Set()); setDialog(null) }} />}
    </div>
  )
}

function NoOutDialog({ rows, onClose, onDone }: { rows: NoOutPunchRow[]; onClose: () => void; onDone: () => void }) {
  const [mode, setMode] = useState<'out' | 'half'>('out')
  const [out, setOut] = useState(rows.length === 1 ? rows[0].shiftEnd : '18:30')
  const [reason, setReason] = useState('')
  const save = useAction((b: object) => api.post<{ updated: number }>('/api/attendance-tools/no-out-punch/resolve', b), {
    success: (r) => `Updated ${r.updated} record(s)`, invalidate: INVALIDATE, onSuccess: onDone,
  })
  return (
    <Modal open onClose={onClose} size="sm" title={rows.length === 1 ? `Fix out-punch · ${rows[0].employee}` : `Fix ${rows.length} out-punches`}
      description={rows.length === 1 ? `${fmtDate(rows[0].date, 'EEE, dd MMM yyyy')} · in at ${fmtTime(rows[0].clockIn)}` : 'The same action applies to every selected record.'}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button loading={save.isPending} disabled={reason.trim().length < 3} onClick={() => save.mutate({ recordIds: rows.map((r) => r.id), outTime: mode === 'out' ? t5(out) : null, markHalfDay: mode === 'half', reason })}>Save</Button></>}>
      <div className="space-y-4">
        <Segmented value={mode} onChange={setMode} options={[{ value: 'out', label: 'Set out time' }, { value: 'half', label: 'Mark half day' }]} />
        {mode === 'out' ? <Field label="Out time" hint="Times earlier than the in-time are treated as the next day."><Input type="time" value={out} onChange={(e) => setOut(e.target.value)} /></Field>
          : <Notice tone="amber">Out-time is set to 4 hours after the in-punch and the day is marked half day.</Notice>}
        <Field label="Reason" required><Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Confirmed with manager — left at shift end" /></Field>
      </div>
    </Modal>
  )
}

// =============== Missing leave ===============
function MissingLeave() {
  const [now] = useState(() => new Date())
  const [from, setFrom] = useState(isoDate(startOfMonth(addDays(startOfMonth(now), -1))))
  const [to, setTo] = useState(isoDate(addDays(now, -1)))
  const [dept, setDept] = useState('')
  const [search, setSearch] = useState('')
  const term = useDebounced(search, 200).trim().toLowerCase()
  const q = useQuery({
    queryKey: ['attendance-ops', 'missing-leave', from, to, dept],
    queryFn: () => api.get<{ from: string; to: string; rows: MissingLeaveRow[] }>(`/api/attendance-tools/missing-leave${qs({ from, to, departmentId: dept })}`),
    placeholderData: keepPreviousData,
  })
  const [applying, setApplying] = useState<{ employeeId: number; employee: string; dates: string[] } | null>(null)
  const { sel, setSel, toggle } = useSelection()
  const groups = useMemo(() => {
    const m = new Map<number, { employeeId: number; employee: string; code: string; department: string; rows: MissingLeaveRow[] }>()
    for (const r of q.data?.rows ?? []) {
      if (term && !`${r.employee} ${r.employeeCode} ${r.department}`.toLowerCase().includes(term)) continue
      const g = m.get(r.employeeId) ?? { employeeId: r.employeeId, employee: r.employee, code: r.employeeCode, department: r.department, rows: [] }
      g.rows.push(r)
      m.set(r.employeeId, g)
    }
    return [...m.values()].sort((a, b) => b.rows.length - a.rows.length)
  }, [q.data, term])
  const key = (r: MissingLeaveRow) => `${r.employeeId}|${r.date}`

  return (
    <div>
      <Toolbar>
        <Field label="From"><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 w-40" /></Field>
        <Field label="To"><Input type="date" value={to} max={isoDate(addDays(now, -1))} onChange={(e) => setTo(e.target.value)} className="h-9 w-40" /></Field>
        <DeptSelect value={dept} onChange={setDept} />
        <div className="w-full sm:w-52"><Input icon={<Search />} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search…" className="h-9" /></div>
        <div className="ml-auto text-xs text-muted">{q.data && `${q.data.rows.length} unaccounted day(s) · ${groups.length} people`}</div>
      </Toolbar>
      {q.isPending ? <ListSkeleton /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : groups.length === 0 ? (
        <EmptyState icon={<ShieldCheck />} title="No unaccounted absences" description="Every working day has attendance, leave or on-duty in this range." />
      ) : (
        <ul className={cn('divide-y divide-border', q.isPlaceholderData && 'opacity-60')}>
          {groups.map((g) => {
            const picked = g.rows.filter((r) => sel.has(key(r)))
            return (
              <li key={g.employeeId} className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-start sm:px-5">
                <div className="sm:w-60"><EmpCell name={g.employee} id={g.employeeId} sub={`${g.code} · ${g.department}`} /></div>
                <div className="flex flex-1 flex-wrap gap-1.5">
                  {g.rows.map((r) => (
                    <button key={r.date} type="button" onClick={() => toggle(key(r))}
                      className={cn('cursor-pointer rounded-lg border px-2 py-1 text-xs tabular transition-colors', sel.has(key(r)) ? 'border-rose-400 bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-200' : 'border-border hover:border-rose-300')}>
                      {fmtDate(r.date, 'EEE dd MMM')}
                    </button>
                  ))}
                </div>
                <div className="flex shrink-0 gap-2">
                  <Button size="sm" variant="ghost" onClick={() => setSel((s) => { const n = new Set(s); g.rows.forEach((r) => n.add(key(r))); return n })}>All</Button>
                  <Button size="sm" icon={<CalendarX2 className="size-3.5" />} onClick={() => setApplying({ employeeId: g.employeeId, employee: g.employee, dates: (picked.length ? picked : g.rows).map((r) => r.date) })}>
                    Apply leave ({picked.length || g.rows.length})
                  </Button>
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {applying && <ApplyMissingLeave target={applying} onClose={() => setApplying(null)} onDone={() => { setSel(new Set()); setApplying(null) }} />}
    </div>
  )
}

function ApplyMissingLeave({ target, onClose, onDone }: { target: { employeeId: number; employee: string; dates: string[] }; onClose: () => void; onDone: () => void }) {
  const types = useLeaveTypes()
  const [typeId, setTypeId] = useState('')
  const [half, setHalf] = useState('None')
  const [reason, setReason] = useState('Absent without applying leave')
  const [err, setErr] = useState<ApiError | null>(null)
  const save = useAction((b: object) => api.post<{ applied: number; skipped: number }>('/api/attendance-tools/missing-leave', b), {
    success: (r) => `Applied leave for ${r.applied} day(s)${r.skipped ? ` · ${r.skipped} skipped` : ''}`, invalidate: INVALIDATE, onSuccess: onDone, silentError: true,
  })
  const active = (types.data ?? []).filter((t) => t.isActive)
  const lop = active.find((t) => t.code === 'LOP')
  const effType = typeId || (lop ? String(lop.id) : '')
  const sel = active.find((t) => String(t.id) === effType)
  return (
    <Modal open onClose={onClose} title={`Apply leave · ${target.employee}`} description={`${target.dates.length} day(s): ${target.dates.map((d) => fmtDate(d, 'dd MMM')).join(', ')}`}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button loading={save.isPending} disabled={!effType} onClick={() => save.mutate({ employeeId: target.employeeId, dates: target.dates, leaveTypeId: Number(effType), halfDay: half, reason }, { onError: setErr })}>Apply as approved</Button></>}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <Field label="Leave type" required error={err?.field('leaveTypeId')}>
            <Select value={effType} onChange={(e) => { setTypeId(e.target.value); setErr(null) }}><option value="">Select…</option>{active.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select>
          </Field>
          <Field label="Duration" error={err?.field('halfDay')}>
            <Select value={half} onChange={(e) => setHalf(e.target.value)} disabled={sel && !sel.allowHalfDay}><option value="None">Full day</option><option value="FirstHalf">First half</option><option value="SecondHalf">Second half</option></Select>
          </Field>
        </div>
        <Field label="Reason" required error={err?.field('reason')}><Textarea value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        <Notice>The leave is created as <b>approved by you</b> and deducted from the employee's balance. If the balance is insufficient, use Loss of Pay.</Notice>
        {err && !Object.keys(err.fieldErrors).length && <Notice tone="red">{err.message}</Notice>}
      </div>
    </Modal>
  )
}

// =============== Manual leave / permission entry ===============
function ManualEntry() {
  const [now] = useState(() => new Date())
  const types = useLeaveTypes()
  const [kind, setKind] = useState<'Leave' | 'Permission'>('Leave')
  const [emp, setEmp] = useState<number | null>(null)
  const [f, setF] = useState({ leaveTypeId: '', fromDate: isoDate(now), toDate: isoDate(now), halfDay: 'None', date: isoDate(now), fromTime: '09:30', toTime: '11:30', permissionType: 'Personal', reason: '' })
  const [err, setErr] = useState<ApiError | null>(null)
  const set = (k: keyof typeof f, v: string) => { setF((x) => ({ ...x, [k]: v })); setErr(null) }
  const save = useAction((b: object) => api.post<{ kind: string; days?: number; minutes?: number }>('/api/attendance-tools/manual-entry', b), {
    success: (r) => (r.kind === 'Leave' ? `Leave recorded (${r.days} day${r.days === 1 ? '' : 's'})` : `Permission recorded (${minutesToHm(r.minutes)})`), invalidate: INVALIDATE, silentError: true,
    onSuccess: () => setF((x) => ({ ...x, reason: '' })),
  })
  const active = (types.data ?? []).filter((t) => t.isActive)
  const sel = active.find((t) => String(t.id) === f.leaveTypeId)
  const mins = (() => { const [a, b] = [f.fromTime, f.toTime].map((t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m }); return b - a })()
  const fe = (k: string) => err?.field(k)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    save.mutate(kind === 'Leave'
      ? { employeeId: emp, kind, leaveTypeId: Number(f.leaveTypeId) || null, fromDate: f.fromDate, toDate: f.halfDay !== 'None' ? f.fromDate : f.toDate, halfDay: f.halfDay, reason: f.reason }
      : { employeeId: emp, kind, date: f.date, fromTime: t5(f.fromTime), toTime: t5(f.toTime), permissionType: f.permissionType, halfDay: 'None', reason: f.reason }, { onError: setErr })
  }
  return (
    <div className="grid gap-6 p-5 lg:grid-cols-5">
      <form onSubmit={submit} className="space-y-4 lg:col-span-3">
        <Segmented value={kind} onChange={(k) => { setKind(k); setErr(null) }} options={[{ value: 'Leave', label: 'Leave' }, { value: 'Permission', label: 'Permission' }]} />
        <Field label="Employee" required error={fe('employeeId')}><EmployeeSelect value={emp} onChange={(v) => { setEmp(v); setErr(null) }} invalid={!!fe('employeeId')} /></Field>
        {kind === 'Leave' ? (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Leave type" required error={fe('leaveTypeId')}>
                <Select value={f.leaveTypeId} onChange={(e) => set('leaveTypeId', e.target.value)} required><option value="">Select…</option>{active.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select>
              </Field>
              <Field label="Duration" error={fe('halfDay')}>
                <Select value={f.halfDay} onChange={(e) => set('halfDay', e.target.value)} disabled={sel && !sel.allowHalfDay}>
                  <option value="None">Full day(s)</option><option value="FirstHalf">0.5 day — first half</option><option value="SecondHalf">0.5 day — second half</option>
                </Select>
              </Field>
              <Field label="From" required error={fe('fromDate')}><Input type="date" value={f.fromDate} onChange={(e) => set('fromDate', e.target.value)} required /></Field>
              <Field label="To" error={fe('toDate')}><Input type="date" value={f.halfDay !== 'None' ? f.fromDate : f.toDate} min={f.fromDate} disabled={f.halfDay !== 'None'} onChange={(e) => set('toDate', e.target.value)} /></Field>
            </div>
          </>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Date" required error={fe('date')}><Input type="date" value={f.date} onChange={(e) => set('date', e.target.value)} required /></Field>
            <Field label="Type">
              <Select value={f.permissionType} onChange={(e) => set('permissionType', e.target.value)}>
                <option value="Personal">Personal</option><option value="Official">Official</option><option value="LateArrival">Late arrival</option><option value="EarlyExit">Early exit</option>
              </Select>
            </Field>
            <Field label="From" required error={fe('fromTime')}><Input type="time" value={f.fromTime} onChange={(e) => set('fromTime', e.target.value)} required /></Field>
            <Field label="To" required error={fe('toTime')} hint={mins > 0 ? `${minutesToHm(mins)}${mins > 120 ? ' — max 2h' : ''}` : undefined}><Input type="time" value={f.toTime} onChange={(e) => set('toTime', e.target.value)} required /></Field>
          </div>
        )}
        <Field label="Reason" required error={fe('reason')} hint={`${f.reason.trim().length} characters · more than 10 required`}>
          <Textarea value={f.reason} onChange={(e) => set('reason', e.target.value)} placeholder="e.g. Employee called in sick, informed HR by phone" />
        </Field>
        {err && !Object.keys(err.fieldErrors).length && <Notice tone="red">{err.message}</Notice>}
        <Button type="submit" loading={save.isPending} disabled={!emp || f.reason.trim().length <= 10 || (kind === 'Permission' && (mins <= 0 || mins > 120))} icon={<ClipboardPen className="size-4" />}>
          Record {kind.toLowerCase()} as approved
        </Button>
      </form>
      <div className="space-y-3 lg:col-span-2">
        <Notice icon={<FileClock />}>Entries made here are saved as <b>Approved</b> with you as the approver and the employee is notified.</Notice>
        <Notice tone="amber">Leave respects the employee's balance (Loss of Pay is always allowed) and roster week-offs. Permission is limited to 2 hours per entry.</Notice>
        {emp && <EmployeeMonth employeeId={emp} />}
      </div>
    </div>
  )
}

function EmployeeMonth({ employeeId }: { employeeId: number }) {
  const [now] = useState(() => new Date())
  const q = useQuery({
    queryKey: ['leave', 'balances', employeeId],
    queryFn: () => api.get<{ leaveTypeId: number; name: string; color: string; available: number; unlimited: boolean }[]>(`/api/leave/balances${qs({ employeeId, year: now.getFullYear() })}`),
  })
  return (
    <div className="rounded-2xl border border-border p-3">
      <div className="mb-2 text-xs font-semibold text-muted">Balance · {now.getFullYear()}</div>
      {q.isPending ? <Skeleton className="h-16" /> : (
        <div className="grid grid-cols-2 gap-2">
          {(q.data ?? []).map((b) => (
            <div key={b.leaveTypeId} className="flex items-center gap-2 rounded-lg bg-surface-2/70 px-2.5 py-1.5 text-xs">
              <span className="size-2 rounded-full" style={{ background: b.color }} /><span className="flex-1 truncate">{b.name}</span><b className="tabular">{b.unlimited ? '∞' : b.available}</b>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// =============== Omit late ===============
function OmitLate() {
  const [now] = useState(() => new Date())
  const [emp, setEmp] = useState<number | null>(null)
  const [from, setFrom] = useState(isoDate(startOfMonth(now)))
  const [to, setTo] = useState(isoDate(now))
  const [reason, setReason] = useState('')
  const q = useQuery({
    queryKey: ['attendance-ops', 'late-days', emp, from, to],
    queryFn: () => api.get<LateDaysResult>(`/api/attendance-tools/late-days${qs({ employeeId: emp, from, to })}`), enabled: !!emp,
  })
  const { sel, setSel, toggle } = useSelection()
  const save = useAction((b: object) => api.post<{ added: number }>('/api/attendance-tools/waivers', b), {
    success: (r) => `Waived ${r.added} late arrival(s)`, invalidate: INVALIDATE, onSuccess: () => { setSel(new Set()); setReason('') },
  })
  const undo = useAction((id: number) => api.del(`/api/attendance-tools/waivers/${id}`), { success: 'Waiver removed', invalidate: INVALIDATE })
  const days = q.data?.days ?? []
  const open = days.filter((d) => !d.waived)
  return (
    <div>
      <Toolbar>
        <Field label="Employee" className="w-full sm:w-80"><EmployeeSelect value={emp} onChange={(v) => { setEmp(v); setSel(new Set()) }} /></Field>
        <Field label="From"><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-10 w-40" /></Field>
        <Field label="To"><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-10 w-40" /></Field>
      </Toolbar>
      {!emp ? <EmptyState icon={<AlarmClockOff />} title="Pick an employee" description="Their late arrivals in the date range will be listed here; tick days to waive them." />
        : q.isPending ? <ListSkeleton /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : (
          <div className="grid gap-6 p-5 lg:grid-cols-3">
            <div className="lg:col-span-2">
              {days.length === 0 ? <EmptyState icon={<ShieldCheck />} title="No late arrivals" description="Nothing to waive in this range." /> : (
                <div className="overflow-hidden rounded-xl border border-border">
                  <Table>
                    <thead><tr>
                      <Th className="w-10"><input type="checkbox" className="size-4 accent-brand-600" disabled={open.length === 0} checked={open.length > 0 && open.every((d) => sel.has(d.date))}
                        onChange={() => setSel(open.every((d) => sel.has(d.date)) ? new Set() : new Set(open.map((d) => d.date)))} aria-label="Select all" /></Th>
                      <Th>Date</Th><Th>Shift</Th><Th>In</Th><Th>Late by</Th><Th>Status</Th>
                    </tr></thead>
                    <tbody>
                      {days.map((d) => (
                        <tr key={d.date} className={cn(sel.has(d.date) && 'bg-brand-50/50 dark:bg-brand-500/5')}>
                          <Td>{!d.waived && <input type="checkbox" className="size-4 accent-brand-600" checked={sel.has(d.date)} onChange={() => toggle(d.date)} aria-label={`Select ${d.date}`} />}</Td>
                          <Td className="whitespace-nowrap">{fmtDate(d.date, 'EEE, dd MMM')}</Td>
                          <Td className="text-xs">{d.shift} · {d.shiftStart}</Td>
                          <Td className="tabular">{d.in}</Td>
                          <Td className="font-medium text-amber-600 tabular dark:text-amber-400">{fmtMins(d.lateBy)}</Td>
                          <Td>
                            {d.waived ? (
                              <div className="flex items-center gap-2">
                                <Badge tone="green" className="max-w-48 truncate">{d.waiverSource ?? 'Waived'}</Badge>
                                {d.waiverId && <Button size="sm" variant="ghost" icon={<Eraser className="size-3.5" />} onClick={() => undo.mutate(d.waiverId!)} title={d.waiverReason ?? ''}>Undo</Button>}
                              </div>
                            ) : <Badge tone="amber">Counted</Badge>}
                          </Td>
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                </div>
              )}
            </div>
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-2">
                <MiniStat label="Late" value={q.data!.summary.late} tone="amber" />
                <MiniStat label="Waived" value={q.data!.summary.waived} tone="green" />
                <MiniStat label="Late leave (days)" value={q.data!.summary.lateLeave} tone="red" />
                <MiniStat label="Residual late" value={q.data!.summary.residual} />
              </div>
              <Field label="Reason for waiving" required><Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Office shuttle delayed" /></Field>
              <Button className="w-full" disabled={sel.size === 0 || reason.trim().length < 5} loading={save.isPending} icon={<AlarmClockOff className="size-4" />}
                onClick={() => save.mutate({ employeeId: emp, dates: [...sel], reason })}>Waive {sel.size || ''} late mark{sel.size === 1 ? '' : 's'}</Button>
              <p className="text-xs text-muted">Every 3 un-waived late arrivals in a month count as ½ day of late leave.</p>
            </div>
          </div>
        )}
    </div>
  )
}

// =============== Punch correction ===============
function PunchCorrection() {
  const [now] = useState(() => new Date())
  const [emp, setEmp] = useState<number | null>(null)
  const [date, setDate] = useState(isoDate(addDays(now, -1)))
  const q = useQuery({ queryKey: ['attendance-ops', 'punch', emp, date], queryFn: () => api.get<PunchLookup>(`/api/attendance-tools/punch${qs({ employeeId: emp, date })}`), enabled: !!emp && !!date })
  return (
    <div>
      <Toolbar>
        <Field label="Employee" className="w-full sm:w-80"><EmployeeSelect value={emp} onChange={setEmp} /></Field>
        <Field label="Date"><Input type="date" value={date} max={isoDate(now)} onChange={(e) => setDate(e.target.value)} className="h-10 w-44" /></Field>
      </Toolbar>
      {!emp ? <EmptyState icon={<Fingerprint />} title="Search an employee and date" description="View and correct their in / out punches. A reason is required and the change is audit-logged." />
        : q.isPending ? <ListSkeleton /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : <PunchEditor key={`${emp}-${date}`} data={q.data} />}
    </div>
  )
}

function PunchEditor({ data }: { data: PunchLookup }) {
  const r = data.record
  const [cin, setCin] = useState(r?.in?.slice(0, 5) ?? hm(data.shift.startTime))
  const [cout, setCout] = useState(r?.out?.slice(0, 5) ?? '')
  const [mode, setMode] = useState(r?.workMode ?? (data.employee.workMode === 'Remote' ? 'Remote' : 'Office'))
  const [reason, setReason] = useState('')
  const [err, setErr] = useState<ApiError | null>(null)
  const save = useAction((b: object) => api.put('/api/attendance-tools/punch', b), { success: 'Punches corrected', invalidate: INVALIDATE, silentError: true, onSuccess: () => setReason('') })
  const clear = useAction(() => api.put('/api/attendance-tools/punch', { employeeId: data.employee.id, date: data.date, clockIn: null, clockOut: null, reason }), {
    success: 'Attendance record cleared', invalidate: INVALIDATE, silentError: true,
  })
  return (
    <div className="grid gap-6 p-5 lg:grid-cols-5">
      <div className="space-y-4 lg:col-span-3">
        <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-surface-2/70 p-4">
          <Avatar name={data.employee.name} id={data.employee.id} />
          <div className="min-w-0 flex-1">
            <div className="font-semibold">{data.employee.name}</div>
            <div className="text-xs text-muted">{data.employee.employeeCode} · {data.employee.department} · {fmtDate(data.date, 'EEEE, dd MMM yyyy')}</div>
          </div>
          <ShiftChip name={`${data.shift.name} ${data.shift.startTime}–${data.shift.endTime}`} color={data.shift.color} />
          {data.weekOff && <Badge tone="gray">Week-off</Badge>}
          {data.holiday && <Badge tone="brand">{data.holiday}</Badge>}
          {data.leave && <Badge tone="blue">{data.leave.type}{data.leave.halfDay !== 'None' ? ' (half)' : ''}</Badge>}
        </div>
        <div className="grid grid-cols-3 gap-3">
          <MiniStat label="Current in" value={r?.in ?? '—'} />
          <MiniStat label="Current out" value={r?.out ?? '—'} tone={r && !r.out ? 'amber' : undefined} />
          <MiniStat label="Status" value={r ? <StatusBadge status={r.status} /> : <span className="text-sm text-muted">No record</span>} />
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Clock in" required error={err?.field('clockIn')}><Input type="time" value={cin} onChange={(e) => setCin(e.target.value)} /></Field>
          <Field label="Clock out" error={err?.field('clockOut')} hint="Leave empty if still missing"><Input type="time" value={cout} onChange={(e) => setCout(e.target.value)} /></Field>
          <Field label="Work mode"><Select value={mode} onChange={(e) => setMode(e.target.value)}><option>Office</option><option>Remote</option><option>Hybrid</option></Select></Field>
        </div>
        <Field label="Reason" required error={err?.field('reason')}><Textarea value={reason} onChange={(e) => { setReason(e.target.value); setErr(null) }} placeholder="e.g. Biometric device down — verified with CCTV log" /></Field>
        {err && !Object.keys(err.fieldErrors).length && <Notice tone="red">{err.message}</Notice>}
        <div className="flex flex-wrap gap-2">
          <Button loading={save.isPending} disabled={!cin || reason.trim().length < 5} icon={<ShieldCheck className="size-4" />}
            onClick={() => save.mutate({ employeeId: data.employee.id, date: data.date, clockIn: t5(cin), clockOut: cout ? t5(cout) : null, workMode: mode, reason }, { onError: setErr })}>Save correction</Button>
          {r && <Button variant="outline" loading={clear.isPending} disabled={reason.trim().length < 5} onClick={() => clear.mutate(undefined, { onError: setErr })}>Clear record (mark absent)</Button>}
        </div>
      </div>
      <div className="lg:col-span-2">
        <div className="mb-2 flex items-center gap-2 text-sm font-semibold"><History className="size-4 text-brand-500" />Change history</div>
        {data.history.length === 0 ? <p className="rounded-xl bg-surface-2/70 px-3 py-2 text-sm text-muted">No corrections for this day yet.</p> : (
          <ol className="space-y-2">
            {data.history.map((h, i) => (
              <li key={i} className="rounded-xl border border-border p-2.5 text-xs">
                <div className="flex justify-between gap-2"><Badge tone="violet">{h.action}</Badge><span className="text-muted">{fmtDate(h.at, 'dd MMM, hh:mm a')}</span></div>
                <p className="mt-1 break-words text-muted">{h.details}</p>
              </li>
            ))}
          </ol>
        )}
        {r?.notes && <p className="mt-3 text-xs text-muted">Note on record: <span className="italic">{r.notes}</span></p>}
        <p className="mt-3 text-xs text-muted">Worked: {r ? minutesToHm(r.workedMinutes) : '—'}</p>
      </div>
    </div>
  )
}

// =============== shared bits ===============
function EmpCell({ name, id, sub }: { name: string; id: number; sub: string }) {
  return (
    <div className="flex items-center gap-2.5">
      <Avatar name={name} id={id} size="sm" />
      <div className="min-w-0"><div className="truncate text-sm font-medium">{name}</div><div className="truncate text-xs text-muted">{sub}</div></div>
    </div>
  )
}
function ListSkeleton() {
  return <div className="space-y-2 p-5">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-11" />)}</div>
}
