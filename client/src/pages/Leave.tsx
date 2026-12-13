import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  addDays, addMonths, differenceInCalendarDays, eachDayOfInterval, endOfMonth, endOfWeek, format, isSameMonth, isToday, isWeekend,
  startOfMonth, startOfWeek,
} from 'date-fns'
import {
  CalendarDays, CalendarPlus, CalendarRange, ChevronLeft, ChevronRight, History, Info, PartyPopper, Plane, TreePalm, TriangleAlert, Users,
} from 'lucide-react'
import { api, qs, type ApiError } from '../lib/api'
import { useAction, useDepartments } from '../lib/queries'
import { useAuth } from '../lib/auth'
import type { HalfDaySession, Holiday, LeaveBalance, LeaveCalendar, LeaveRequest, RequestStatus } from '../lib/types'
import { ago, cn, fmtDate, isoDate, toDate } from '../lib/utils'
import {
  Avatar, Badge, Button, Card, ConfirmDialog, EmptyState, ErrorState, Field, Input, Modal, PageHeader, Ring, Segmented, Select,
  Skeleton, StatusBadge, Tabs, Textarea,
} from '../components/ui'

// ---------------- helpers ----------------
type Tab = 'requests' | 'calendar' | 'holidays'
const TABS: Tab[] = ['requests', 'calendar', 'holidays']

const fmtDays = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1))
const dayWord = (n: number) => `${fmtDays(n)} ${n === 1 ? 'day' : 'days'}`
/** Translucent version of any CSS colour (works for hex, rgb, named colours). */
const tint = (c: string, pct: number) => `color-mix(in srgb, ${c} ${pct}%, transparent)`
const hatch = (c: string) => `repeating-linear-gradient(135deg, ${tint(c, 22)} 0 5px, transparent 5px 10px)`

const thisYear = new Date().getFullYear()
const YEARS = [thisYear + 1, thisYear, thisYear - 1, thisYear - 2]

/** Current moment, captured once per mount (keeps render pure). */
function useNow() { const [now] = useState(() => new Date()); return now }

const useHolidays = (year: number) =>
  useQuery({ queryKey: ['holidays', year], queryFn: () => api.get<Holiday[]>(`/api/holidays${qs({ year })}`), staleTime: 5 * 60_000 })

function dateRangeLabel(from: string, to: string) {
  if (from === to) return fmtDate(from, 'EEE, dd MMM yyyy')
  const f = toDate(from)!, t = toDate(to)!
  if (f.getFullYear() === t.getFullYear()) {
    if (f.getMonth() === t.getMonth()) return `${format(f, 'dd')} – ${format(t, 'dd MMM yyyy')}`
    return `${format(f, 'dd MMM')} – ${format(t, 'dd MMM yyyy')}`
  }
  return `${fmtDate(from)} – ${fmtDate(to)}`
}

const halfLabel = (h: HalfDaySession) => (h === 'FirstHalf' ? 'First half' : h === 'SecondHalf' ? 'Second half' : '')

/** Mirrors the server's WorkCalendar: weekends and mandatory holidays are skipped; half-days count 0.5 on a weekday. */
function workingDays(from: string, to: string, half: HalfDaySession, holidays: Holiday[]) {
  const f = toDate(from), t = toDate(to)
  const empty = { days: 0, weekends: 0, holidays: [] as Holiday[] }
  if (!f || !t || t < f) return empty
  if (half !== 'None') return { days: from === to && !isWeekend(f) ? 0.5 : 0, weekends: isWeekend(f) ? 1 : 0, holidays: [] }
  const mandatory = new Map(holidays.filter((h) => !h.isOptional).map((h) => [h.date, h]))
  let days = 0, weekends = 0
  const hit: Holiday[] = []
  const span = Math.min(differenceInCalendarDays(t, f), 400)
  for (let i = 0; i <= span; i++) {
    const d = addDays(f, i)
    if (isWeekend(d)) { weekends++; continue }
    const h = mandatory.get(isoDate(d))
    if (h) { hit.push(h); continue }
    days++
  }
  return { days, weekends, holidays: hit }
}

// ---------------- page ----------------
export default function Leave() {
  const [params, setParams] = useSearchParams()
  const [applyOpen, setApplyOpen] = useState(false)
  const tabParam = params.get('tab') as Tab | null
  const tab: Tab = tabParam && TABS.includes(tabParam) ? tabParam : 'requests'

  // ?apply=1 (from dashboard quick actions) opens the form once, then the param is cleared.
  const wantsApply = params.get('apply') === '1'
  if (wantsApply && !applyOpen) setApplyOpen(true)
  useEffect(() => {
    if (wantsApply) setParams((p) => { const n = new URLSearchParams(p); n.delete('apply'); return n }, { replace: true })
  }, [wantsApply, setParams])

  const setTab = (t: Tab) => setParams((p) => { const n = new URLSearchParams(p); n.set('tab', t); return n }, { replace: true })

  return (
    <div className="space-y-6">
      <PageHeader title="Leave" subtitle="Track your balances, apply for time off and see who's away."
        actions={<Button icon={<CalendarPlus className="size-4" />} onClick={() => setApplyOpen(true)}>Apply leave</Button>} />

      <BalanceCards onApply={() => setApplyOpen(true)} />

      <Card>
        <div className="px-2 sm:px-3">
          <Tabs value={tab} onChange={setTab} tabs={[
            { value: 'requests', label: 'My requests' },
            { value: 'calendar', label: 'Team calendar' },
            { value: 'holidays', label: 'Holidays' },
          ]} />
        </div>
        <div className="p-4 sm:p-5">
          {tab === 'requests' && <MyRequests onApply={() => setApplyOpen(true)} />}
          {tab === 'calendar' && <TeamCalendar />}
          {tab === 'holidays' && <HolidayList />}
        </div>
      </Card>

      {applyOpen && <ApplyLeaveModal onClose={() => setApplyOpen(false)} />}
    </div>
  )
}

// ---------------- balances ----------------
const useBalances = () => useQuery({ queryKey: ['leave', 'balances'], queryFn: () => api.get<LeaveBalance[]>('/api/leave/balances') })

function BalanceCards({ onApply }: { onApply: () => void }) {
  const q = useBalances()
  if (q.isPending) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-40 rounded-2xl" />)}
      </div>
    )
  }
  if (q.isError) return <Card><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card>
  if (q.data.length === 0) {
    return <Card><EmptyState icon={<TreePalm />} title="No leave types configured" description="HR hasn't set up any leave types yet." /></Card>
  }
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {q.data.map((b) => <BalanceCard key={b.leaveTypeId} b={b} onApply={onApply} />)}
    </div>
  )
}

function BalanceCard({ b, onApply }: { b: LeaveBalance; onApply: () => void }) {
  const total = b.allocated + b.carriedForward
  const pct = (n: number) => (total > 0 ? Math.min(100, (n / total) * 100) : 0)
  return (
    <Card className="group relative overflow-hidden p-5 transition hover:-translate-y-0.5 hover:shadow-md">
      <span className="absolute inset-x-0 top-0 h-1" style={{ background: b.color }} aria-hidden />
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="size-2.5 shrink-0 rounded-full" style={{ background: b.color }} aria-hidden />
            <h3 className="truncate text-sm font-semibold">{b.name}</h3>
          </div>
          <div className="mt-0.5 text-xs text-muted">{b.code} · {b.isPaid ? 'Paid' : 'Unpaid'}{b.allowHalfDay ? ' · Half-day allowed' : ''}</div>
        </div>
        {b.unlimited && <Badge tone="gray">Unlimited</Badge>}
      </div>

      {b.unlimited ? (
        <div className="mt-4">
          <div className="text-3xl font-semibold tracking-tight">∞</div>
          <p className="mt-1 text-xs text-muted">Unlimited / unpaid — salary is deducted per day taken.</p>
          <p className="mt-2 text-xs tabular">
            <span className="font-medium">{dayWord(b.used)}</span> <span className="text-muted">taken</span>
            {b.pending > 0 && <> · <span className="font-medium">{dayWord(b.pending)}</span> <span className="text-muted">pending</span></>}
          </p>
        </div>
      ) : (
        <div className="mt-4 flex items-center gap-4">
          <Ring value={b.available} max={total} size={78} stroke={8} color={b.color}>
            <div>
              <div className="text-xl leading-none font-semibold tabular">{fmtDays(b.available)}</div>
              <div className="mt-0.5 text-[10px] text-muted">available</div>
            </div>
          </Ring>
          <div className="min-w-0 flex-1 space-y-2.5">
            <div className="flex h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800" role="img"
              aria-label={`${fmtDays(b.used)} used, ${fmtDays(b.pending)} pending of ${fmtDays(total)} days`}>
              <div className="h-full transition-[width] duration-500" style={{ width: `${pct(b.used)}%`, background: b.color }} />
              <div className="h-full transition-[width] duration-500" style={{ width: `${pct(b.pending)}%`, background: hatch(b.color), backgroundColor: tint(b.color, 35) }} />
            </div>
            <dl className="grid grid-cols-3 gap-1 text-xs">
              <div><dt className="text-muted">Used</dt><dd className="font-medium tabular">{fmtDays(b.used)}</dd></div>
              <div><dt className="text-muted">Pending</dt><dd className="font-medium tabular">{fmtDays(b.pending)}</dd></div>
              <div><dt className="text-muted">Total</dt><dd className="font-medium tabular">{fmtDays(total)}</dd></div>
            </dl>
          </div>
        </div>
      )}

      <div className="mt-3 flex min-h-5 items-center justify-between gap-2">
        {b.carriedForward > 0
          ? <p className="flex items-center gap-1 text-xs text-muted"><History className="size-3.5" />Includes {dayWord(b.carriedForward)} carried forward</p>
          : <span />}
        <button type="button" onClick={onApply}
          className="cursor-pointer text-xs font-medium text-brand-600 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 dark:text-brand-300">
          Apply →
        </button>
      </div>
    </Card>
  )
}

// ---------------- apply modal ----------------
function ApplyLeaveModal({ onClose }: { onClose: () => void }) {
  const balances = useBalances()
  const now = useNow()
  const today = isoDate(now)
  const [typeId, setTypeId] = useState<number | null>(null)
  const [from, setFrom] = useState(today)
  const [to, setTo] = useState(today)
  const [half, setHalf] = useState<HalfDaySession>('None')
  const [reason, setReason] = useState('')
  const [local, setLocal] = useState<Record<string, string>>({})

  const list = useMemo(() => balances.data ?? [], [balances.data])
  const defaultId = (list.find((b) => b.unlimited || b.available > 0) ?? list[0])?.leaveTypeId ?? null
  const selectedId = typeId ?? defaultId
  const type = list.find((b) => b.leaveTypeId === selectedId)

  const halfAllowed = !!type?.allowHalfDay && from === to
  const effHalf: HalfDaySession = halfAllowed ? half : 'None'
  const fromYear = toDate(from)?.getFullYear() ?? thisYear
  const holidays = useHolidays(fromYear)
  const calc = useMemo(() => workingDays(from, to, effHalf, holidays.data ?? []), [from, to, effHalf, holidays.data])
  const after = type && !type.unlimited ? type.available - calc.days : null
  const crossesYear = toDate(to)?.getFullYear() !== fromYear

  const m = useAction((body: object) => api.post<{ id: number; days: number }>('/api/leave/requests', body), {
    success: (r) => `Leave request submitted for ${dayWord(r.days)}. Your manager has been notified.`,
    invalidate: [['leave'], ['dashboard'], ['approvals']],
    onSuccess: onClose,
    silentError: true,
  })
  const err = (k: string) => local[k] ?? m.error?.field(k)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const v: Record<string, string> = {}
    if (!selectedId) v.leaveTypeId = 'Select a leave type.'
    if (!from) v.fromDate = 'Pick a start date.'
    if (!to) v.toDate = 'Pick an end date.'
    else if (to < from) v.toDate = 'End date must be on or after the start date.'
    else if (crossesYear) v.toDate = 'Split leave that crosses the year end into two requests.'
    if (reason.trim().length < 3) v.reason = 'Please give a short reason.'
    setLocal(v)
    if (Object.keys(v).length) return
    m.mutate({ leaveTypeId: selectedId, fromDate: from, toDate: to, halfDay: effHalf, reason: reason.trim() }, {
      onError: (e: ApiError) => { if (!Object.keys(e.fieldErrors).length) toast.error(e.message) },
    })
  }

  const clearErr = (k: string) => { if (local[k]) setLocal(({ [k]: _drop, ...rest }) => rest) }

  return (
    <Modal open onClose={onClose} size="lg" title="Apply for leave" description="Your manager will be notified and can approve or reject the request."
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button type="submit" form="apply-leave" loading={m.isPending} disabled={balances.isPending}>Submit request</Button>
      </>}>
      {balances.isPending ? (
        <div className="space-y-4"><Skeleton className="h-10" /><Skeleton className="h-10" /><Skeleton className="h-24" /></div>
      ) : balances.isError ? (
        <ErrorState error={balances.error} onRetry={() => balances.refetch()} />
      ) : (
        <form id="apply-leave" onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
          <Field label="Leave type" required className="sm:col-span-2" error={err('leaveTypeId')}>
            <Select value={selectedId ?? ''} aria-invalid={!!err('leaveTypeId')}
              onChange={(e) => { setTypeId(Number(e.target.value)); clearErr('leaveTypeId') }}>
              {list.map((b) => (
                <option key={b.leaveTypeId} value={b.leaveTypeId}>
                  {b.name} — {b.unlimited ? 'unlimited (unpaid)' : `${fmtDays(b.available)} day${b.available === 1 ? '' : 's'} available`}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="From" required error={err('fromDate')}>
            <Input type="date" value={from} min={isoDate(addDays(now, -30))} aria-invalid={!!err('fromDate')}
              onChange={(e) => { const v = e.target.value; setFrom(v); if (v && (to < v || !to)) setTo(v); clearErr('fromDate') }} />
          </Field>
          <Field label="To" required error={err('toDate')}>
            <Input type="date" value={to} min={from} aria-invalid={!!err('toDate')}
              onChange={(e) => { setTo(e.target.value); clearErr('toDate') }} />
          </Field>

          {halfAllowed && (
            <div className="sm:col-span-2">
              <div className="mb-1.5 text-xs font-medium text-muted">Duration</div>
              <Segmented value={half} onChange={setHalf} options={[
                { value: 'None', label: 'Full day' },
                { value: 'FirstHalf', label: 'First half' },
                { value: 'SecondHalf', label: 'Second half' },
              ]} />
              {err('halfDay') && <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">{err('halfDay')}</p>}
            </div>
          )}

          {/* Live preview */}
          <div className="rounded-xl border border-border bg-surface-2 p-4 sm:col-span-2" aria-live="polite">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="text-xs font-medium text-muted">This request</div>
                <div className="mt-0.5 text-2xl font-semibold tracking-tight tabular">
                  {holidays.isPending ? <Skeleton className="h-7 w-24" /> : dayWord(calc.days)}
                </div>
                <div className="mt-0.5 text-xs text-muted">
                  {effHalf !== 'None' ? `${halfLabel(effHalf)} on ${fmtDate(from, 'EEE, dd MMM')}` : 'Working days, excluding weekends & holidays'}
                </div>
              </div>
              {type && (
                <div className="text-right">
                  <div className="text-xs font-medium text-muted">Balance after</div>
                  {after === null
                    ? <div className="mt-0.5 text-sm font-medium">Unpaid · no limit</div>
                    : <div className={cn('mt-0.5 text-2xl font-semibold tracking-tight tabular', after < 0 && 'text-rose-600 dark:text-rose-400')}>
                        {fmtDays(after)}<span className="ml-1 text-xs font-normal text-muted">of {fmtDays(type.available)}</span>
                      </div>}
                </div>
              )}
            </div>
            {(calc.weekends > 0 || calc.holidays.length > 0) && effHalf === 'None' && (
              <p className="mt-3 flex items-start gap-1.5 text-xs text-muted">
                <Info className="mt-px size-3.5 shrink-0" />
                <span>
                  Skipping {calc.weekends > 0 && `${calc.weekends} weekend day${calc.weekends === 1 ? '' : 's'}`}
                  {calc.weekends > 0 && calc.holidays.length > 0 && ' and '}
                  {calc.holidays.length > 0 && `${calc.holidays.length} holiday${calc.holidays.length === 1 ? '' : 's'} (${calc.holidays.map((h) => h.name).join(', ')})`}.
                </span>
              </p>
            )}
            {!holidays.isPending && calc.days === 0 && from && to && to >= from && (
              <Warn tone="amber">The selected dates fall on weekends or holidays only — no leave is needed.</Warn>
            )}
            {after !== null && after < 0 && (
              <Warn tone="red">Insufficient balance: you have {dayWord(type!.available)} of {type!.name} but this request needs {dayWord(calc.days)}. Consider Loss of Pay for the rest.</Warn>
            )}
            {type?.unlimited && calc.days > 0 && <Warn tone="amber">{type.name} is unpaid — {dayWord(calc.days)} will be deducted from salary.</Warn>}
          </div>

          <Field label="Reason" required className="sm:col-span-2" error={err('reason')}>
            <Textarea value={reason} maxLength={500} aria-invalid={!!err('reason')} placeholder="E.g. Family function, medical appointment…"
              onChange={(e) => { setReason(e.target.value); clearErr('reason') }} />
          </Field>
          <p className="-mt-2 text-xs text-muted sm:col-span-2">The server recalculates days authoritatively when you submit.</p>
        </form>
      )}
    </Modal>
  )
}

function Warn({ tone, children }: { tone: 'amber' | 'red'; children: React.ReactNode }) {
  return (
    <p className={cn('mt-3 flex items-start gap-1.5 rounded-lg px-2.5 py-2 text-xs',
      tone === 'red' ? 'bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300' : 'bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300')}>
      <TriangleAlert className="mt-px size-3.5 shrink-0" />
      <span>{children}</span>
    </p>
  )
}

// ---------------- my requests ----------------
function MyRequests({ onApply }: { onApply: () => void }) {
  const [year, setYear] = useState(thisYear)
  const [status, setStatus] = useState<RequestStatus | ''>('')
  const [cancelling, setCancelling] = useState<LeaveRequest | null>(null)
  const q = useQuery({
    queryKey: ['leave', 'requests', year, status],
    queryFn: () => api.get<LeaveRequest[]>(`/api/leave/requests${qs({ year, status })}`),
    placeholderData: keepPreviousData,
  })
  const cancel = useAction((id: number) => api.post(`/api/leave/requests/${id}/cancel`), {
    success: 'Leave request cancelled', invalidate: [['leave'], ['dashboard'], ['approvals']], onSuccess: () => setCancelling(null),
  })
  const today = isoDate(useNow())
  const canCancel = (r: LeaveRequest) => r.status === 'Pending' || (r.status === 'Approved' && r.fromDate > today)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Select aria-label="Year" value={year} onChange={(e) => setYear(Number(e.target.value))} className="w-28">
          {YEARS.map((y) => <option key={y} value={y}>{y}</option>)}
        </Select>
        <Select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value as RequestStatus | '')} className="w-40">
          <option value="">All statuses</option>
          {(['Pending', 'Approved', 'Rejected', 'Cancelled'] as const).map((s) => <option key={s} value={s}>{s}</option>)}
        </Select>
        {q.isFetching && !q.isPending && <span className="text-xs text-muted">Updating…</span>}
      </div>

      {q.isPending ? (
        <div className="space-y-2">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-20 rounded-xl" />)}</div>
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : q.data.length === 0 ? (
        <EmptyState icon={<Plane />} title={status ? `No ${status.toLowerCase()} requests in ${year}` : `No leave requests in ${year}`}
          description="Time off you apply for will show up here with its approval status."
          action={<Button size="sm" icon={<CalendarPlus className="size-4" />} onClick={onApply}>Apply leave</Button>} />
      ) : (
        <ul className={cn('divide-y divide-border overflow-hidden rounded-xl border border-border transition-opacity', q.isPlaceholderData && 'opacity-60')}>
          {q.data.map((r) => (
            <li key={r.id} className="relative flex flex-col gap-3 bg-surface py-3.5 pr-4 pl-5 transition-colors hover:bg-surface-2 sm:flex-row sm:items-center">
              <span className="absolute inset-y-0 left-0 w-1" style={{ background: r.color }} aria-hidden />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold">{r.leaveType}</span>
                  <StatusBadge status={r.status} />
                  {r.halfDay !== 'None' && <Badge tone="violet">{halfLabel(r.halfDay)}</Badge>}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                  <span className="inline-flex items-center gap-1"><CalendarRange className="size-3.5" />{dateRangeLabel(r.fromDate, r.toDate)}</span>
                  <span className="font-medium text-fg tabular">{dayWord(r.days)}</span>
                  <span>Applied {ago(r.createdAt)}</span>
                </div>
                <p className="mt-1 line-clamp-2 text-sm text-muted" title={r.reason}>{r.reason}</p>
                {(r.approver || r.approverComment) && r.status !== 'Pending' && (
                  <p className="mt-1.5 text-xs">
                    <span className="text-muted">{r.status === 'Cancelled' ? 'Cancelled' : r.status} {r.approver && <>by <span className="font-medium text-fg">{r.approver}</span></>}{r.actionedAt && ` · ${ago(r.actionedAt)}`}</span>
                    {r.approverComment && <span className="mt-1 block rounded-lg bg-surface-2 px-2.5 py-1.5 text-fg italic">"{r.approverComment}"</span>}
                  </p>
                )}
                {r.status === 'Pending' && r.approver && <p className="mt-1.5 text-xs text-muted">Waiting for <span className="font-medium text-fg">{r.approver}</span></p>}
              </div>
              {canCancel(r) && (
                <Button variant="outline" size="sm" className="self-start sm:self-center" onClick={() => setCancelling(r)}>Cancel</Button>
              )}
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog open={!!cancelling} onClose={() => setCancelling(null)} tone="danger" confirmLabel="Cancel request" loading={cancel.isPending}
        title="Cancel this leave request?"
        description={cancelling ? `${cancelling.leaveType} · ${dateRangeLabel(cancelling.fromDate, cancelling.toDate)} (${dayWord(cancelling.days)}). The days go back to your balance.` : undefined}
        onConfirm={() => cancelling && cancel.mutate(cancelling.id)} />
    </div>
  )
}

// ---------------- team calendar ----------------
type CalLeave = LeaveCalendar['leaves'][number]
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

function TeamCalendar() {
  const { isHr } = useAuth()
  const [month, setMonth] = useState(() => startOfMonth(new Date()))
  const [dept, setDept] = useState<number | ''>('')
  const [dayOpen, setDayOpen] = useState<string | null>(null)
  const departments = useDepartments()
  const year = month.getFullYear(), m = month.getMonth() + 1
  const q = useQuery({
    queryKey: ['leave', 'calendar', year, m, isHr ? dept : ''],
    queryFn: () => api.get<LeaveCalendar>(`/api/leave/calendar${qs({ year, month: m, departmentId: isHr ? dept : '' })}`),
    placeholderData: keepPreviousData,
  })

  const { byDay, holidayByDay, people } = useMemo(() => {
    const byDay = new Map<string, CalLeave[]>()
    const holidayByDay = new Map<string, Holiday>()
    const people = new Set<number>()
    if (!q.data) return { byDay, holidayByDay, people }
    for (const h of q.data.holidays) holidayByDay.set(h.date, h)
    const ms = startOfMonth(month), me = endOfMonth(month)
    for (const l of q.data.leaves) {
      const f = toDate(l.fromDate)!, t = toDate(l.toDate)!
      const start = f < ms ? ms : f, end = t > me ? me : t
      if (end < start) continue
      for (const d of eachDayOfInterval({ start, end })) {
        const k = isoDate(d)
        if (isWeekend(d)) continue
        const h = holidayByDay.get(k)
        if (h && !h.isOptional) continue
        people.add(l.employeeId)
        const arr = byDay.get(k) ?? []
        arr.push(l)
        byDay.set(k, arr)
      }
    }
    for (const arr of byDay.values()) arr.sort((a, b) => a.employee.localeCompare(b.employee))
    return { byDay, holidayByDay, people }
  }, [q.data, month])

  const days = eachDayOfInterval({ start: startOfWeek(month, { weekStartsOn: 1 }), end: endOfWeek(endOfMonth(month), { weekStartsOn: 1 }) })
  const agenda = days.filter((d) => isSameMonth(d, month) && (byDay.has(isoDate(d)) || holidayByDay.has(isoDate(d))))
  const now = useNow()
  const isCurrent = isSameMonth(month, now)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" aria-label="Previous month" onClick={() => setMonth((d) => addMonths(d, -1))}><ChevronLeft className="size-4" /></Button>
          <h3 className="min-w-36 text-center text-base font-semibold" aria-live="polite">{format(month, 'MMMM yyyy')}</h3>
          <Button variant="ghost" size="icon" aria-label="Next month" onClick={() => setMonth((d) => addMonths(d, 1))}><ChevronRight className="size-4" /></Button>
          {!isCurrent && <Button variant="ghost" size="sm" onClick={() => setMonth(startOfMonth(now))}>Today</Button>}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {q.data && (
            <span className="inline-flex items-center gap-1.5 text-xs text-muted">
              <Users className="size-3.5" /><span className="tabular">{people.size}</span> {people.size === 1 ? 'person' : 'people'} away this month
            </span>
          )}
          {isHr && (
            <Select aria-label="Department" value={dept} onChange={(e) => setDept(e.target.value ? Number(e.target.value) : '')} className="w-48">
              <option value="">All departments</option>
              {departments.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </Select>
          )}
        </div>
      </div>

      {q.isPending ? (
        <Skeleton className="h-[480px] rounded-xl" />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <div className={cn('transition-opacity', q.isPlaceholderData && 'opacity-60')}>
          {/* Desktop month grid */}
          <div className="hidden overflow-hidden rounded-xl border border-border md:block">
            <div className="grid grid-cols-7 border-b border-border bg-surface-2">
              {WEEKDAYS.map((w, i) => <div key={w} className={cn('px-2 py-2 text-xs font-medium text-muted', i >= 5 && 'opacity-70')}>{w}</div>)}
            </div>
            <div className="grid grid-cols-7">
              {days.map((d, i) => {
                const k = isoDate(d)
                const inMonth = isSameMonth(d, month)
                const list = inMonth ? byDay.get(k) ?? [] : []
                const hol = inMonth ? holidayByDay.get(k) : undefined
                const shown = list.slice(0, 3)
                return (
                  <div key={k} className={cn('min-h-28 border-border p-1.5', i % 7 !== 6 && 'border-r', i < days.length - 7 && 'border-b',
                    !inMonth && 'bg-surface-2/60', inMonth && isWeekend(d) && 'bg-surface-2',
                    hol && !hol.isOptional && 'bg-brand-50/70 dark:bg-brand-500/10')}>
                    <div className="mb-1 flex items-center justify-between gap-1">
                      <span className={cn('grid size-6 place-items-center rounded-full text-xs tabular',
                        !inMonth ? 'text-muted/50' : isToday(d) ? 'bg-brand-600 font-semibold text-white' : isWeekend(d) ? 'text-muted' : 'font-medium')}>
                        {format(d, 'd')}
                      </span>
                    </div>
                    {hol && (
                      <div className="mb-1 flex items-center gap-1 truncate text-[11px] font-medium text-brand-700 dark:text-brand-300" title={hol.name}>
                        <PartyPopper className="size-3 shrink-0" /><span className="truncate">{hol.name}{hol.isOptional ? ' (optional)' : ''}</span>
                      </div>
                    )}
                    <div className="space-y-1">
                      {shown.map((l) => <LeaveChip key={l.id} l={l} />)}
                      {list.length > 3 && (
                        <button type="button" onClick={() => setDayOpen(k)}
                          className="w-full cursor-pointer rounded-md px-1.5 py-0.5 text-left text-[11px] font-medium text-muted hover:bg-slate-100 hover:text-fg dark:hover:bg-slate-800">
                          +{list.length - 3} more
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          {/* Mobile agenda */}
          <div className="md:hidden">
            {agenda.length === 0 ? (
              <EmptyState icon={<CalendarDays />} title="Nobody's away" description={`No leave or holidays in ${format(month, 'MMMM')}.`} />
            ) : (
              <ul className="space-y-2">
                {agenda.map((d) => {
                  const k = isoDate(d)
                  const hol = holidayByDay.get(k)
                  return (
                    <li key={k} className="flex gap-3 rounded-xl border border-border p-3">
                      <div className={cn('grid w-11 shrink-0 place-items-center rounded-lg py-1 text-center', isToday(d) ? 'bg-brand-600 text-white' : 'bg-surface-2')}>
                        <div className="text-[10px] uppercase opacity-80">{format(d, 'EEE')}</div>
                        <div className="text-lg leading-none font-semibold tabular">{format(d, 'd')}</div>
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        {hol && <div className="flex items-center gap-1 text-xs font-medium text-brand-700 dark:text-brand-300"><PartyPopper className="size-3.5" />{hol.name}{hol.isOptional ? ' (optional)' : ''}</div>}
                        {(byDay.get(k) ?? []).map((l) => <LeaveChip key={l.id} l={l} showType />)}
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted">
            <span className="inline-flex items-center gap-1.5"><span className="h-3 w-5 rounded-sm bg-brand-500/70" />Approved</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-3 w-5 rounded-sm border border-dashed border-brand-500" style={{ background: hatch('var(--color-brand-500)') }} />Pending</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-3 w-5 rounded-sm bg-brand-50 ring-1 ring-brand-200 dark:bg-brand-500/10 dark:ring-brand-500/30" />Holiday</span>
            <span className="inline-flex items-center gap-1.5">½ = half day</span>
          </div>
        </div>
      )}

      <Modal open={!!dayOpen} onClose={() => setDayOpen(null)} size="sm" title={dayOpen ? fmtDate(dayOpen, 'EEEE, dd MMMM') : ''}
        description={dayOpen ? `${byDay.get(dayOpen)?.length ?? 0} people on leave` : undefined}>
        <ul className="space-y-2">
          {(dayOpen ? byDay.get(dayOpen) ?? [] : []).map((l) => (
            <li key={l.id} className="flex items-center gap-3">
              <Avatar name={l.employee} id={l.employeeId} size="sm" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{l.employee}</div>
                <div className="truncate text-xs text-muted">{l.department} · {dateRangeLabel(l.fromDate, l.toDate)}</div>
              </div>
              <div className="text-right">
                <Badge className="ring-0" tone="gray"><span className="size-1.5 rounded-full" style={{ background: l.color }} />{l.leaveType}</Badge>
                {l.status === 'Pending' && <div className="mt-0.5 text-[11px] text-amber-600 dark:text-amber-400">Pending</div>}
              </div>
            </li>
          ))}
        </ul>
      </Modal>
    </div>
  )
}

function LeaveChip({ l, showType }: { l: CalLeave; showType?: boolean }) {
  const pending = l.status === 'Pending'
  const title = `${l.employee} · ${l.leaveType}${l.halfDay !== 'None' ? ` (${halfLabel(l.halfDay)})` : ''}${pending ? ' · pending approval' : ''}`
  return (
    <div title={title}
      className={cn('flex items-center gap-1 truncate rounded-md border-l-[3px] px-1.5 py-0.5 text-[11px] font-medium text-fg', pending && 'border-dashed opacity-80')}
      style={{ borderLeftColor: l.color, background: pending ? hatch(l.color) : tint(l.color, 18) }}>
      <span className="truncate">{l.employee}</span>
      {l.halfDay !== 'None' && <span className="shrink-0 text-muted">½</span>}
      {showType && <span className="ml-auto shrink-0 text-muted">{l.leaveType}{pending ? ' · pending' : ''}</span>}
    </div>
  )
}

// ---------------- holidays ----------------
function HolidayList() {
  const [year, setYear] = useState(thisYear)
  const q = useHolidays(year)
  const now = useNow()
  const today = isoDate(now)
  const nextId = q.data?.find((h) => h.date >= today)?.id

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Select aria-label="Year" value={year} onChange={(e) => setYear(Number(e.target.value))} className="w-28">
          {YEARS.map((y) => <option key={y} value={y}>{y}</option>)}
        </Select>
        {q.data && (
          <span className="text-xs text-muted tabular">
            {q.data.filter((h) => !h.isOptional).length} public · {q.data.filter((h) => h.isOptional).length} optional
          </span>
        )}
      </div>
      {q.isPending ? (
        <div className="grid gap-2 sm:grid-cols-2">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-16 rounded-xl" />)}</div>
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : q.data.length === 0 ? (
        <EmptyState icon={<PartyPopper />} title={`No holidays published for ${year}`} description="HR will publish the holiday calendar here." />
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2">
          {q.data.map((h) => {
            const d = toDate(h.date)!
            const past = h.date < today
            const next = h.id === nextId
            const inDays = differenceInCalendarDays(d, now)
            return (
              <li key={h.id} className={cn('flex items-center gap-3 rounded-xl border p-3 transition-colors',
                next ? 'border-brand-300 bg-brand-50/60 dark:border-brand-500/40 dark:bg-brand-500/10' : 'border-border', past && 'opacity-55')}>
                <div className={cn('grid w-12 shrink-0 place-items-center rounded-lg py-1.5 text-center', next ? 'bg-brand-600 text-white' : 'bg-surface-2')}>
                  <div className="text-[10px] font-medium uppercase opacity-80">{format(d, 'MMM')}</div>
                  <div className="text-lg leading-none font-semibold tabular">{format(d, 'dd')}</div>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{h.name}</div>
                  <div className="text-xs text-muted">{format(d, 'EEEE')}{isWeekend(d) && ' · falls on a weekend'}</div>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  {h.isOptional && <Badge tone="violet">Optional</Badge>}
                  {next && <Badge tone="brand">{inDays === 0 ? 'Today' : inDays === 1 ? 'Tomorrow' : `In ${inDays} days`}</Badge>}
                </div>
              </li>
            )
          })}
        </ul>
      )}
      <p className="flex items-center gap-1.5 text-xs text-muted"><Info className="size-3.5" />Optional holidays are not deducted automatically — apply leave if you take one.</p>
    </div>
  )
}

