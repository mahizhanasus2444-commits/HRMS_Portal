import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { addDays, format } from 'date-fns'
import { toast } from 'sonner'
import {
  AlarmClock, ChevronLeft, ChevronRight, Download, Home, Palmtree, Pencil, Search, UserCheck, UserX, Users, X,
} from 'lucide-react'
import {
  Avatar, Button, Card, EmptyState, ErrorState, Field, Input, Modal, PageHeader, Ring, Select, Skeleton, Stat, StatusBadge,
  Table, Td, Textarea, Th, useDebounced,
} from '../components/ui'
import { api, qs, type ApiError } from '../lib/api'
import { useAuth } from '../lib/auth'
import { useAction, useDepartments } from '../lib/queries'
import type { AttendanceBoard, BoardRow } from '../lib/types'
import { cn, fmtDate, fmtTime, isoDate, minutesToHm, toDate } from '../lib/utils'

type Filter = 'all' | 'present' | 'late' | 'leave' | 'remote' | 'notin'
type CorrectionStatus = 'Present' | 'Late' | 'HalfDay' | 'Absent' | 'OnLeave' | 'Holiday' | 'Weekend'
const CORRECTION_STATUSES: { value: CorrectionStatus; label: string }[] = [
  { value: 'Present', label: 'Present' }, { value: 'Late', label: 'Late' }, { value: 'HalfDay', label: 'Half day' },
  { value: 'Absent', label: 'Absent' }, { value: 'OnLeave', label: 'On leave' }, { value: 'Holiday', label: 'Holiday' },
  { value: 'Weekend', label: 'Weekend' },
]

const matches = (r: BoardRow, f: Filter) => {
  switch (f) {
    case 'present': return r.status === 'Present' || r.status === 'Late' || r.status === 'HalfDay'
    case 'late': return r.status === 'Late'
    case 'leave': return r.status === 'OnLeave'
    case 'remote': return r.workMode === 'Remote'
    case 'notin': return r.status === 'NotIn' || r.status === 'Absent'
    default: return true
  }
}

function useNow(intervalMs: number) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), intervalMs)
    return () => clearInterval(t)
  }, [intervalMs])
  return now
}

export default function TeamAttendance() {
  const { isHr } = useAuth()
  const now = useNow(30_000)
  const todayIso = isoDate(now)
  const [date, setDate] = useState(todayIso)
  const [dept, setDept] = useState('')
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [editing, setEditing] = useState<BoardRow | null>(null)
  const [exporting, setExporting] = useState(false)
  const q = useDebounced(search.trim().toLowerCase(), 200)
  const isToday = date === todayIso

  const departments = useDepartments()
  const { data, isPending, isFetching, error, refetch } = useQuery({
    queryKey: ['attendance', 'board', date, dept],
    queryFn: () => api.get<AttendanceBoard>(`/api/attendance/board${qs({ date, departmentId: dept })}`),
    placeholderData: keepPreviousData,
    refetchInterval: isToday ? 60_000 : false,
  })

  const rows = useMemo(() => {
    if (!data) return []
    return data.rows.filter((r) => matches(r, filter) && (!q || r.name.toLowerCase().includes(q) || r.employeeCode.toLowerCase().includes(q)
      || r.department.toLowerCase().includes(q)))
  }, [data, filter, q])

  const shiftDay = (n: number) => {
    const d = addDays(toDate(date)!, n)
    if (isoDate(d) <= todayIso) setDate(isoDate(d))
  }

  const exportMonth = async () => {
    const d = toDate(date)!
    setExporting(true)
    try {
      await api.download(`/api/attendance/export${qs({ year: d.getFullYear(), month: d.getMonth() + 1 })}`, 'attendance.csv')
      toast.success(`Exported ${format(d, 'MMMM yyyy')} attendance`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Export failed')
    } finally {
      setExporting(false)
    }
  }

  const expected = data ? data.total - data.onLeave : 0
  const rate = data && expected > 0 ? Math.round((data.present / expected) * 100) : 0
  const chips: { value: Filter; label: string; count: number }[] = data ? [
    { value: 'all', label: 'All', count: data.total },
    { value: 'present', label: 'Present', count: data.present },
    { value: 'late', label: 'Late', count: data.late },
    { value: 'leave', label: 'On leave', count: data.onLeave },
    { value: 'remote', label: 'Remote', count: data.remote },
    { value: 'notin', label: isToday ? 'Not in' : 'Absent', count: data.notIn },
  ] : []

  const workedFor = (r: BoardRow) => {
    const i = toDate(r.clockIn)
    if (!i) return null
    const o = toDate(r.clockOut)
    if (o) return { mins: (o.getTime() - i.getTime()) / 60000, live: false }
    return isToday ? { mins: (now.getTime() - i.getTime()) / 60000, live: true } : null
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Who's in" subtitle={isHr ? 'Company-wide attendance at a glance.' : 'Your team\'s attendance at a glance.'}
        actions={isHr && (
          <Button variant="secondary" icon={<Download className="size-4" />} loading={exporting} onClick={exportMonth}>
            Export {format(toDate(date)!, 'MMM')}
          </Button>
        )} />

      {/* Toolbar */}
      <Card className="flex flex-col gap-3 p-3 md:flex-row md:items-center">
        <div className="flex items-center gap-1.5">
          <Button variant="ghost" size="icon" aria-label="Previous day" onClick={() => shiftDay(-1)}><ChevronLeft className="size-4" /></Button>
          <Input type="date" aria-label="Date" value={date} max={todayIso} className="w-40 tabular"
            onChange={(e) => e.target.value && setDate(e.target.value > todayIso ? todayIso : e.target.value)} />
          <Button variant="ghost" size="icon" aria-label="Next day" disabled={isToday} onClick={() => shiftDay(1)}><ChevronRight className="size-4" /></Button>
          <Button variant="ghost" size="sm" disabled={isToday} onClick={() => setDate(todayIso)}>Today</Button>
        </div>
        <div className="flex flex-1 flex-col gap-3 sm:flex-row">
          {isHr && (
            <Select aria-label="Department" value={dept} onChange={(e) => setDept(e.target.value)} className="sm:w-52">
              <option value="">All departments</option>
              {departments.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </Select>
          )}
          <div className="relative flex-1">
            <Input icon={<Search />} placeholder="Search by name, code or department" aria-label="Search people" value={search}
              onChange={(e) => setSearch(e.target.value)} className={cn(search && 'pr-9')} />
            {search && (
              <button type="button" aria-label="Clear search" onClick={() => setSearch('')}
                className="absolute top-1/2 right-2 grid size-6 -translate-y-1/2 place-items-center rounded-md text-muted hover:bg-surface-2 hover:text-fg cursor-pointer">
                <X className="size-3.5" />
              </button>
            )}
          </div>
        </div>
      </Card>

      {/* KPIs */}
      {isPending ? (
        <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
          <Skeleton className="h-44 rounded-2xl" />
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[76px] rounded-2xl" />)}</div>
        </div>
      ) : data && (
        <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
          <Card className="flex items-center gap-5 p-5">
            <Ring value={rate} size={104} stroke={10} color={rate >= 85 ? 'var(--color-emerald-500)' : rate >= 60 ? 'var(--color-amber-500)' : 'var(--color-rose-500)'}>
              <div>
                <div className="text-xl font-semibold tabular">{rate}%</div>
                <div className="text-[10px] text-muted uppercase">present</div>
              </div>
            </Ring>
            <div className="min-w-0 space-y-1 text-sm">
              <div className="font-semibold">{fmtDate(date, 'EEE, d MMM')}</div>
              <div className="text-muted"><span className="font-medium text-fg tabular">{data.present}</span> of <span className="tabular">{expected}</span> expected in</div>
              {data.onLeave > 0 && <div className="text-xs text-muted tabular">{data.onLeave} on leave excluded</div>}
            </div>
          </Card>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Stat label="Headcount" value={data.total} icon={<Users />} tone="brand" onClick={() => setFilter('all')} />
            <Stat label="Present" value={data.present} icon={<UserCheck />} tone="green" hint={`${data.late} late`} onClick={() => setFilter('present')} />
            <Stat label="On leave" value={data.onLeave} icon={<Palmtree />} tone="blue" onClick={() => setFilter('leave')} />
            <Stat label={isToday ? 'Not in yet' : 'Absent'} value={data.notIn} icon={<UserX />} tone="red" hint={`${data.remote} working remote`} onClick={() => setFilter('notin')} />
          </div>
        </div>
      )}

      {/* Board */}
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3" role="group" aria-label="Filter by status">
          {isPending ? Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-8 w-20 rounded-full" />) : chips.map((c) => (
            <button key={c.value} type="button" aria-pressed={filter === c.value} onClick={() => setFilter(c.value)}
              className={cn('inline-flex h-8 items-center gap-2 rounded-full border px-3 text-sm font-medium transition-colors cursor-pointer',
                filter === c.value ? 'border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-200' : 'border-border text-muted hover:bg-surface-2 hover:text-fg')}>
              {c.label}
              <span className={cn('rounded-full px-1.5 text-xs tabular', filter === c.value ? 'bg-brand-600 text-white' : 'bg-surface-2 text-muted')}>{c.count}</span>
            </button>
          ))}
          {isFetching && !isPending && <span className="ml-auto size-1.5 animate-pulse rounded-full bg-brand-500" aria-label="Refreshing" />}
        </div>

        {error && !data ? <ErrorState error={error} onRetry={() => refetch()} />
          : isPending ? (
            <div className="divide-y divide-border">
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i} className="flex items-center gap-3 px-4 py-3">
                  <Skeleton className="size-8 rounded-full" /><Skeleton className="h-4 w-40" /><Skeleton className="ml-auto h-4 w-24" />
                </div>
              ))}
            </div>
          ) : !data?.rows.length ? (
            <EmptyState icon={<Users />} title="No one to show" description={dept ? 'No active employees in this department on this date.' : 'There are no people in your scope for this date.'} />
          ) : !rows.length ? (
            <EmptyState icon={<Search />} title="No matches" description="Try a different name or status filter."
              action={<Button variant="secondary" size="sm" onClick={() => { setSearch(''); setFilter('all') }}>Clear filters</Button>} />
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Employee</Th>
                  <Th className="hidden md:table-cell">Department</Th>
                  <Th>Status</Th>
                  <Th>In</Th>
                  <Th>Out</Th>
                  <Th className="text-right">Hours</Th>
                  <Th className="hidden sm:table-cell">Mode</Th>
                  {isHr && <Th className="text-right"><span className="sr-only">Actions</span></Th>}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const w = workedFor(r)
                  return (
                    <tr key={r.id} className="transition-colors hover:bg-surface-2/60">
                      <Td>
                        <Link to={`/people/${r.id}`} className="group flex min-w-0 items-center gap-3">
                          <Avatar name={r.name} id={r.id} size="sm" />
                          <div className="min-w-0">
                            <div className="truncate font-medium group-hover:text-brand-600 dark:group-hover:text-brand-300">{r.name}</div>
                            <div className="truncate text-xs text-muted">{r.designation} · <span className="tabular">{r.employeeCode}</span></div>
                          </div>
                        </Link>
                      </Td>
                      <Td className="hidden text-muted md:table-cell">{r.department}</Td>
                      <Td>
                        <div className="flex flex-col items-start gap-0.5">
                          <StatusBadge status={r.status} label={r.status === 'NotIn' ? 'Not in yet' : undefined} />
                          {r.leaveType && <span className="text-xs text-muted">{r.leaveType}</span>}
                        </div>
                      </Td>
                      <Td className="tabular whitespace-nowrap">
                        {r.clockIn ? <span className={cn(r.status === 'Late' && 'text-amber-600 dark:text-amber-400')}>{fmtTime(r.clockIn)}</span> : <span className="text-muted">—</span>}
                      </Td>
                      <Td className="tabular whitespace-nowrap">{r.clockOut ? fmtTime(r.clockOut) : <span className="text-muted">—</span>}</Td>
                      <Td className="text-right tabular whitespace-nowrap">
                        {w ? (
                          <span className={cn('inline-flex items-center gap-1.5 font-medium', w.live && 'text-emerald-600 dark:text-emerald-400')}>
                            {w.live && <span className="size-1.5 animate-pulse rounded-full bg-emerald-500" aria-label="Clocked in now" />}
                            {minutesToHm(w.mins)}
                          </span>
                        ) : <span className="text-muted">—</span>}
                      </Td>
                      <Td className="hidden sm:table-cell">{r.workMode ? <StatusBadge status={r.workMode} /> : <span className="text-muted">—</span>}</Td>
                      {isHr && (
                        <Td className="text-right">
                          <Button variant="ghost" size="sm" icon={<Pencil className="size-3.5" />} onClick={() => setEditing(r)} aria-label={`Edit attendance for ${r.name}`}>
                            <span className="hidden lg:inline">Edit</span>
                          </Button>
                        </Td>
                      )}
                    </tr>
                  )
                })}
              </tbody>
            </Table>
          )}
        {data && rows.length > 0 && (
          <div className="flex items-center justify-between px-4 py-3 text-xs text-muted">
            <span className="tabular">Showing {rows.length} of {data.total}</span>
            <span className="hidden items-center gap-3 sm:flex">
              <span className="inline-flex items-center gap-1"><AlarmClock className="size-3.5" />Grace until 9:45 AM</span>
              <span className="inline-flex items-center gap-1"><Home className="size-3.5" />{data.remote} remote</span>
            </span>
          </div>
        )}
      </Card>

      {isHr && <CorrectionModal row={editing} date={date} onClose={() => setEditing(null)} />}
    </div>
  )
}

// ---------------------------------------------------------------- HR correction

const toHm = (v: string | null) => {
  const d = toDate(v)
  return d ? format(d, 'HH:mm') : ''
}

function CorrectionModal({ row, date, onClose }: { row: BoardRow | null; date: string; onClose: () => void }) {
  const [clockIn, setClockIn] = useState('')
  const [clockOut, setClockOut] = useState('')
  const [status, setStatus] = useState<CorrectionStatus>('Present')
  const [notes, setNotes] = useState('')
  const [errors, setErrors] = useState<Record<string, string | undefined>>({})
  const [loadedFor, setLoadedFor] = useState<BoardRow | null>(null)

  // Reset the form whenever a different row is opened (state adjustment during render, no effect needed).
  if (row && row !== loadedFor) {
    setLoadedFor(row)
    setClockIn(toHm(row.clockIn))
    setClockOut(toHm(row.clockOut))
    setStatus((CORRECTION_STATUSES.some((s) => s.value === row.status) ? row.status : row.clockIn ? 'Present' : 'Absent') as CorrectionStatus)
    setNotes('')
    setErrors({})
  } else if (!row && loadedFor) {
    setLoadedFor(null)
  }

  const save = useAction(
    (body: { date: string; clockIn: string | null; clockOut: string | null; status: CorrectionStatus; notes: string | null }) =>
      api.put(`/api/attendance/${row!.id}`, body),
    { success: `Attendance updated for ${row?.name ?? 'employee'}`, invalidate: [['attendance'], ['dashboard']], onSuccess: onClose },
  )

  const needsTimes = status === 'Present' || status === 'Late' || status === 'HalfDay'
  const submit = () => {
    const errs: Record<string, string | undefined> = {}
    if (needsTimes && !clockIn) errs.clockIn = 'Clock-in is required for this status.'
    if (clockOut && !clockIn) errs.clockIn = 'Add a clock-in time before clock-out.'
    if (clockIn && clockOut && clockOut <= clockIn) errs.clockOut = 'Clock-out must be after clock-in.'
    setErrors(errs)
    if (Object.values(errs).some(Boolean)) return
    save.mutate(
      { date, clockIn: clockIn ? `${clockIn}:00` : null, clockOut: clockOut ? `${clockOut}:00` : null, status, notes: notes.trim() || null },
      { onError: (e: ApiError) => setErrors({ clockIn: e.field('clockIn'), clockOut: e.field('clockOut'), date: e.field('date'), status: e.field('status') }) },
    )
  }

  const preview = clockIn && clockOut && clockOut > clockIn
    ? minutesToHm((Number(clockOut.slice(0, 2)) * 60 + Number(clockOut.slice(3, 5))) - (Number(clockIn.slice(0, 2)) * 60 + Number(clockIn.slice(3, 5))))
    : null

  return (
    <Modal open={!!row} onClose={onClose} title="Correct attendance"
      description={row ? <>{row.name} · {fmtDate(date, 'EEEE, d MMM yyyy')}</> : undefined}
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button loading={save.isPending} onClick={submit}>Save correction</Button>
      </>}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit() }}>
        {errors.date && <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">{errors.date}</p>}
        <Field label="Status" required error={errors.status}>
          <Select value={status} onChange={(e) => setStatus(e.target.value as CorrectionStatus)}>
            {CORRECTION_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Clock in" required={needsTimes} error={errors.clockIn}>
            <Input type="time" value={clockIn} aria-invalid={!!errors.clockIn} onChange={(e) => setClockIn(e.target.value)} className="tabular" />
          </Field>
          <Field label="Clock out" error={errors.clockOut} hint={preview ? `${preview} worked` : 'Leave empty if still working'}>
            <Input type="time" value={clockOut} aria-invalid={!!errors.clockOut} onChange={(e) => setClockOut(e.target.value)} className="tabular" />
          </Field>
        </div>
        <Field label="Reason / notes" hint="Recorded in the audit log. The employee is notified of the change.">
          <Textarea value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Forgot to clock out — confirmed with manager" />
        </Field>
        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </Modal>
  )
}
