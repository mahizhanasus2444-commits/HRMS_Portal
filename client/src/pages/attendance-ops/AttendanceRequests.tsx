import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { addDays, format, startOfMonth } from 'date-fns'
import { AlarmClockCheck, CalendarRange, ClipboardList, Hourglass, Info, Plus, Scale, ShieldCheck, Sunrise, TriangleAlert, X } from 'lucide-react'
import { api, qs, type ApiError } from '../../lib/api'
import { useAction } from '../../lib/queries'
import type { AttendanceRequest, AttendanceRequestMeta, AttendanceRequestType, MyAttendanceRequests, ResolvedShift } from '../../lib/types/attendance-ops'
import { ago, cn, fmtClock, fmtDate, isoDate } from '../../lib/utils'
import {
  Badge, Button, Card, CardHeader, ConfirmDialog, Drawer, EmptyState, ErrorState, Field, Input, PageHeader, Segmented, Select, Skeleton, Stat, StatusBadge, Tabs, Textarea,
} from '../../components/ui'
import { MiniStat, MonthNav, Notice, ShiftChip, TypeTile } from './components'
import { REQUEST_TYPES, fmtMins, hm, requestDetail, t5, toMin, typeMeta } from './meta'

const INVALIDATE = [['attendance-ops'], ['approvals'], ['attendance'], ['dashboard']]
type Filter = 'All' | AttendanceRequestType

export default function AttendanceRequests() {
  const [params, setParams] = useSearchParams()
  const [now] = useState(() => new Date())
  const [month, setMonth] = useState(() => startOfMonth(now))
  const [filter, setFilter] = useState<Filter>('All')
  const [status, setStatus] = useState('All')
  const [drawer, setDrawer] = useState<AttendanceRequestType | null>(null)
  const [cancelling, setCancelling] = useState<AttendanceRequest | null>(null)

  // Deep link: /attendance/requests?new=LateComing
  const wanted = params.get('new') as AttendanceRequestType | null
  if (wanted && !drawer) setDrawer(REQUEST_TYPES.some((t) => t.value === wanted) ? wanted : 'OnDuty')
  useEffect(() => {
    if (!wanted) return
    setParams((p) => { const n = new URLSearchParams(p); n.delete('new'); return n }, { replace: true })
  }, [wanted, setParams])

  const y = month.getFullYear(), m = month.getMonth() + 1
  const q = useQuery({
    queryKey: ['attendance-ops', 'mine', y, m],
    queryFn: () => api.get<MyAttendanceRequests>(`/api/attendance-requests/mine${qs({ year: y, month: m })}`),
    placeholderData: keepPreviousData,
  })
  const cancel = useAction((id: number) => api.post(`/api/attendance-requests/${id}/cancel`), {
    success: 'Request cancelled', invalidate: INVALIDATE, onSuccess: () => setCancelling(null),
  })

  const items = useMemo(() => (q.data?.items ?? []).filter((i) => (filter === 'All' || i.type === filter) && (status === 'All' || i.status === status)), [q.data, filter, status])
  const c = q.data?.counters
  const late = q.data?.late

  return (
    <div className="space-y-6">
      <PageHeader title="Attendance requests" icon={<ClipboardList />}
        subtitle="On duty, late coming, late sitting and missed punches — raised by you, approved by your manager."
        actions={<Button icon={<Plus className="size-4" />} onClick={() => setDrawer('OnDuty')}>New request</Button>} />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {REQUEST_TYPES.map((t) => {
          const key = ({ OnDuty: 'onDuty', LateComing: 'lateComing', LateSitting: 'lateSitting', MissedPunch: 'missedPunch' } as const)[t.value]
          return (
            <Stat key={t.value} label={`${t.label} · ${format(month, 'MMM')}`} value={q.isPending ? '–' : c?.[key] ?? 0} icon={t.icon}
              tone={t.value === 'OnDuty' ? 'blue' : t.value === 'LateComing' ? 'amber' : t.value === 'LateSitting' ? 'violet' : 'green'}
              hint={t.hint} onClick={() => setDrawer(t.value)} />
          )
        })}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="My requests" icon={<CalendarRange className="size-4" />}
            subtitle={q.isFetching && !q.isPending ? 'Updating…' : `${q.data?.items.length ?? 0} in ${format(month, 'MMMM')} · ${c?.pending ?? 0} pending`}
            action={<MonthNav value={month} onChange={setMonth} now={now} />} />
          <div className="flex flex-wrap items-center gap-2 border-y border-border px-5 py-2.5">
            <Segmented size="sm" value={filter} onChange={setFilter} options={[{ value: 'All', label: 'All' }, ...REQUEST_TYPES.map((t) => ({ value: t.value, label: t.label }))]} />
            <Select value={status} onChange={(e) => setStatus(e.target.value)} className="h-8 w-36 text-xs" aria-label="Status">
              {['All', 'Pending', 'Approved', 'Rejected', 'Cancelled'].map((s) => <option key={s} value={s}>{s === 'All' ? 'Any status' : s}</option>)}
            </Select>
          </div>
          <div className="p-5">
            {q.isPending ? (
              <div className="space-y-2">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-20 rounded-xl" />)}</div>
            ) : q.isError ? (
              <ErrorState error={q.error} onRetry={() => q.refetch()} />
            ) : items.length === 0 ? (
              <EmptyState icon={<Hourglass />} title={filter === 'All' && status === 'All' ? `No requests in ${format(month, 'MMMM')}` : 'Nothing matches these filters'}
                description="Were you on a client visit, late, or did you forget to punch? Raise a request and your manager will be notified."
                action={<Button size="sm" icon={<Plus className="size-4" />} onClick={() => setDrawer(filter === 'All' ? 'OnDuty' : filter)}>New request</Button>} />
            ) : (
              <ul className={cn('divide-y divide-border overflow-hidden rounded-xl border border-border transition-opacity', q.isPlaceholderData && 'opacity-60')}>
                {items.map((r) => (
                  <li key={r.id} className="flex animate-fade-in gap-3 p-4 hover:bg-surface-2/60">
                    <TypeTile type={r.type} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold">{typeMeta(r.type).label}</span>
                        <span className="text-sm text-muted">{fmtDate(r.date, 'EEE, dd MMM')}</span>
                        <StatusBadge status={r.status} />
                        <span className="ml-auto text-xs text-muted" title={fmtDate(r.createdAt, 'dd MMM yyyy, hh:mm a')}>{ago(r.createdAt)}</span>
                      </div>
                      <div className="mt-1 text-sm tabular">{requestDetail(r)}</div>
                      {r.type === 'OnDuty' && r.purpose && <div className="text-xs text-muted">{r.purpose}</div>}
                      {r.type === 'LateSitting' && r.task && <div className="text-xs text-muted">Task: {r.task}</div>}
                      <p className="mt-1 line-clamp-2 text-sm text-muted">{r.reason}</p>
                      {(r.approver || r.approverComment) && r.status !== 'Pending' && (
                        <div className="mt-1.5 text-xs text-muted">
                          {r.approver && <>by <span className="font-medium text-fg">{r.approver}</span> {r.actionedAt && `· ${ago(r.actionedAt)}`}</>}
                          {r.approverComment && <p className="mt-1 rounded-lg bg-surface-2 px-2.5 py-1.5 text-fg italic">"{r.approverComment}"</p>}
                        </div>
                      )}
                    </div>
                    {r.status === 'Pending' && (
                      <Button size="sm" variant="ghost" icon={<X className="size-3.5" />} onClick={() => setCancelling(r)} className="self-start">Cancel</Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Late marks" icon={<AlarmClockCheck className="size-4" />} subtitle={`${format(month, 'MMMM yyyy')} · every 3 = ½ day`} />
            <div className="space-y-4 px-5 pb-5">
              {q.isPending ? <Skeleton className="h-24" /> : (
                <>
                  <div className="grid grid-cols-4 gap-2">
                    <MiniStat label="Late" value={late?.late ?? 0} tone={late && late.late > 0 ? 'amber' : undefined} />
                    <MiniStat label="Waived" value={late?.waived ?? 0} tone="green" />
                    <MiniStat label="Late leave" value={late?.lateLeave ?? 0} tone={late && late.lateLeave > 0 ? 'red' : undefined} />
                    <MiniStat label="Residual" value={late?.residual ?? 0} />
                  </div>
                  {late && late.residual === 2 && <Notice tone="amber" icon={<TriangleAlert />}>One more late arrival this month will count as half a day.</Notice>}
                  {(q.data?.lateDays.length ?? 0) === 0 ? (
                    <p className="rounded-xl bg-emerald-50/70 px-3 py-2 text-sm text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">No late arrivals — nice!</p>
                  ) : (
                    <ul className="space-y-1.5">
                      {q.data!.lateDays.map((d) => (
                        <li key={d.date} className="flex items-center gap-2 rounded-lg bg-surface-2/70 px-2.5 py-1.5 text-sm">
                          <span className="w-24 text-muted">{fmtDate(d.date, 'EEE, dd MMM')}</span>
                          <span className="tabular">{d.in ?? '—'}</span>
                          <span className="text-xs text-amber-600 tabular dark:text-amber-400">+{fmtMins(d.lateBy)}</span>
                          <span className="ml-auto">{d.waived ? <Badge tone="green">Waived</Badge> : <Badge tone="amber">Counted</Badge>}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </div>
          </Card>
          <Card className="p-5">
            <div className="flex items-center gap-2 text-sm font-semibold"><Scale className="size-4 text-brand-500" />How it works</div>
            <ul className="mt-2 space-y-1.5 text-xs text-muted">
              <li>• <b className="text-fg">On duty</b> approved → the day is marked present.</li>
              <li>• <b className="text-fg">Late coming</b> approved → that late mark is waived.</li>
              <li>• <b className="text-fg">Late sitting</b> needs ≥ 90 min past shift end; next-day reporting by shift start + 90 min.</li>
              <li>• <b className="text-fg">Missed punch</b> approved → the punch is added to your attendance.</li>
            </ul>
          </Card>
        </div>
      </div>

      {drawer && <RequestDrawer initial={drawer} onClose={() => setDrawer(null)} />}

      <ConfirmDialog open={!!cancelling} onClose={() => setCancelling(null)} tone="danger" confirmLabel="Cancel request" loading={cancel.isPending}
        title="Cancel this request?" description={cancelling ? `${typeMeta(cancelling.type).label} for ${fmtDate(cancelling.date, 'EEE, dd MMM')}.` : undefined}
        onConfirm={() => cancelling && cancel.mutate(cancelling.id)} />
    </div>
  )
}

// ---------------- create drawer ----------------
function RequestDrawer({ initial, onClose }: { initial: AttendanceRequestType; onClose: () => void }) {
  const [now] = useState(() => new Date())
  const today = isoDate(now)
  const [type, setType] = useState<AttendanceRequestType>(initial)
  const [date, setDate] = useState(initial === 'MissedPunch' || initial === 'LateSitting' ? isoDate(addDays(now, -1)) : today)
  const [f, setF] = useState({
    fromTime: '10:00', toTime: '17:00', place: '', purpose: '',
    expectedArrival: '10:30', informedAt: format(now, 'HH:mm'),
    workedTill: '21:00', nextDayReporting: '10:30', task: '', reasonCategory: '',
    missingPunch: 'Out' as 'In' | 'Out', actualTime: '18:30', reason: '',
  })
  const [serverErr, setServerErr] = useState<ApiError | null>(null)
  const set = (k: keyof typeof f, v: string) => { setF((x) => ({ ...x, [k]: v })); setServerErr(null) }

  const meta = useQuery({ queryKey: ['attendance-ops', 'meta'], queryFn: () => api.get<AttendanceRequestMeta>('/api/attendance-requests/meta'), staleTime: Infinity })
  const shift = useQuery({ queryKey: ['attendance-ops', 'resolve', date], queryFn: () => api.get<ResolvedShift>(`/api/shifts/resolve${qs({ date })}`), enabled: !!date })
  const nextDate = date ? isoDate(addDays(new Date(`${date}T00:00`), 1)) : ''
  const next = useQuery({
    queryKey: ['attendance-ops', 'resolve', nextDate],
    queryFn: () => api.get<ResolvedShift>(`/api/shifts/resolve${qs({ date: nextDate })}`),
    enabled: !!date && type === 'LateSitting',
  })
  const s = shift.data?.shift

  // Client-side hint for the late-sitting rule (server re-validates).
  const sitHint = useMemo(() => {
    if (type !== 'LateSitting' || !s) return null
    const end = toMin(s.endTime) + (s.crossesMidnight ? 1440 : 0)
    let till = toMin(f.workedTill)
    if (till <= toMin(s.startTime) || (s.crossesMidnight && till < 1440)) till += 1440
    const extra = till - end
    const min = meta.data?.lateSittingMinMinutes ?? 90
    const nextStart = next.data?.shift.startTime ?? s.startTime
    const limit = toMin(nextStart) + (meta.data?.nextDayGraceMinutes ?? 90)
    return { extra, ok: extra >= min, min, limit, nextOk: toMin(f.nextDayReporting) <= limit }
  }, [type, s, f.workedTill, f.nextDayReporting, meta.data, next.data])

  const create = useAction((body: object) => api.post<{ id: number }>('/api/attendance-requests', body), {
    success: (_, v) => `${typeMeta((v as { type: AttendanceRequestType }).type).label} request sent for approval`, invalidate: INVALIDATE, onSuccess: onClose, silentError: true,
  })
  const err = (k: string) => serverErr?.field(k)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const body = {
      type, date, reason: f.reason.trim(),
      ...(type === 'OnDuty' && { fromTime: t5(f.fromTime), toTime: t5(f.toTime), place: f.place, purpose: f.purpose }),
      ...(type === 'LateComing' && { expectedArrival: t5(f.expectedArrival), informedAt: t5(f.informedAt) }),
      ...(type === 'LateSitting' && { workedTill: t5(f.workedTill), nextDayReporting: t5(f.nextDayReporting), task: f.task, reasonCategory: f.reasonCategory || null }),
      ...(type === 'MissedPunch' && { missingPunch: f.missingPunch, actualTime: t5(f.actualTime) }),
    }
    create.mutate(body, { onError: (x) => setServerErr(x) })
  }

  const maxDate = type === 'OnDuty' ? isoDate(addDays(now, 60)) : type === 'LateComing' ? isoDate(addDays(now, 14)) : today
  const minDate = isoDate(addDays(now, -30))

  return (
    <Drawer open onClose={onClose} title="New attendance request" description="Your reporting manager will be notified." width="max-w-xl"
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button type="submit" form="att-req-form" loading={create.isPending} icon={<ShieldCheck className="size-4" />}>Submit for approval</Button>
      </>}>
      <div className="-mx-6 -mt-5 mb-5 px-4">
        <Tabs value={type} onChange={(t) => { setType(t); setServerErr(null) }} tabs={REQUEST_TYPES.map((t) => ({ value: t.value, label: t.label }))} />
      </div>
      <form id="att-req-form" onSubmit={submit} className="space-y-4">
        <div className="flex items-start gap-3 rounded-2xl bg-surface-2/70 p-3">
          <TypeTile type={type} />
          <div className="min-w-0 text-sm">
            <div className="font-semibold">{typeMeta(type).label}</div>
            <div className="text-xs text-muted">{typeMeta(type).hint}</div>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Date" required error={err('date')}>
            <Input type="date" value={date} min={minDate} max={maxDate} onChange={(e) => { setDate(e.target.value); setServerErr(null) }} required aria-invalid={!!err('date')} />
          </Field>
          <div className="space-y-1.5">
            <span className="text-xs font-medium text-muted">Your shift that day</span>
            <div className="flex h-10 items-center gap-2">
              {shift.isPending ? <Skeleton className="h-6 w-40" /> : s ? (
                <>
                  <ShiftChip name={s.name} color={s.color} />
                  <span className="text-sm tabular">{fmtClock(s.startTime)} – {fmtClock(s.endTime)}</span>
                  {shift.data?.weekOff && <Badge tone="gray">Week-off</Badge>}
                  {shift.data?.holiday && <Badge tone="brand">{shift.data.holiday}</Badge>}
                </>
              ) : <span className="text-sm text-muted">—</span>}
            </div>
          </div>
        </div>

        {type === 'OnDuty' && (
          <>
            <div className="grid grid-cols-2 gap-4">
              <Field label="From" required error={err('fromTime')}><Input type="time" value={f.fromTime} onChange={(e) => set('fromTime', e.target.value)} required /></Field>
              <Field label="To" required error={err('toTime')}><Input type="time" value={f.toTime} onChange={(e) => set('toTime', e.target.value)} required /></Field>
            </div>
            <Field label="Place / client" required error={err('place')}><Input value={f.place} maxLength={200} onChange={(e) => set('place', e.target.value)} placeholder="e.g. Client office — Andheri" required /></Field>
            <Field label="Purpose" required error={err('purpose')}><Input value={f.purpose} maxLength={500} onChange={(e) => set('purpose', e.target.value)} placeholder="Requirement workshop, deployment, audit…" required /></Field>
          </>
        )}

        {type === 'LateComing' && (
          <>
            <div className="grid grid-cols-2 gap-4">
              <Field label="Expected arrival" required error={err('expectedArrival')} hint={s ? `Grace until ${fmtClock(minToHm(toMin(s.startTime) + s.graceMinutes))}` : undefined}>
                <Input type="time" value={f.expectedArrival} onChange={(e) => set('expectedArrival', e.target.value)} required />
              </Field>
              <Field label="Informed manager at" required error={err('informedAt')}><Input type="time" value={f.informedAt} onChange={(e) => set('informedAt', e.target.value)} required /></Field>
            </div>
            <Notice icon={<Sunrise />}>Approved late-coming requests are waived and don't count toward the 3-lates = ½ day rule.</Notice>
          </>
        )}

        {type === 'LateSitting' && (
          <>
            <div className="grid grid-cols-2 gap-4">
              <Field label="Worked till" required error={err('workedTill')}><Input type="time" value={f.workedTill} onChange={(e) => set('workedTill', e.target.value)} required /></Field>
              <Field label="Next-day reporting" required error={err('nextDayReporting')} hint={sitHint ? `By ${fmtClock(minToHm(sitHint.limit))}` : undefined}>
                <Input type="time" value={f.nextDayReporting} onChange={(e) => set('nextDayReporting', e.target.value)} required />
              </Field>
            </div>
            {sitHint && (
              <Notice tone={sitHint.ok && sitHint.nextOk ? 'green' : 'amber'} icon={sitHint.ok && sitHint.nextOk ? <ShieldCheck /> : <TriangleAlert />}>
                {sitHint.extra > 0 ? `${fmtMins(sitHint.extra)} beyond shift end.` : 'Ends before your shift end.'}{' '}
                {!sitHint.ok && `Needs at least ${sitHint.min} min beyond shift end. `}
                {!sitHint.nextOk && `Next-day reporting must be by ${fmtClock(minToHm(sitHint.limit))}.`}
              </Notice>
            )}
            <Field label="Reason" required error={err('reasonCategory')}>
              <Select value={f.reasonCategory} onChange={(e) => set('reasonCategory', e.target.value)} required>
                <option value="">Select a reason…</option>
                {(meta.data?.lateSittingReasons ?? []).map((r) => <option key={r} value={r}>{r}</option>)}
              </Select>
            </Field>
            <Field label="Task worked on" required error={err('task')}><Input value={f.task} maxLength={500} onChange={(e) => set('task', e.target.value)} placeholder="e.g. Production hotfix for release 4.2" required /></Field>
          </>
        )}

        {type === 'MissedPunch' && (
          <div className="grid grid-cols-2 gap-4">
            <Field label="Missing punch" required error={err('missingPunch')}>
              <Segmented value={f.missingPunch} onChange={(v) => set('missingPunch', v)} options={[{ value: 'In', label: 'Clock in' }, { value: 'Out', label: 'Clock out' }]} />
            </Field>
            <Field label="Actual time" required error={err('actualTime')}><Input type="time" value={f.actualTime} onChange={(e) => set('actualTime', e.target.value)} required /></Field>
          </div>
        )}

        <Field label={type === 'LateSitting' ? 'Details' : 'Reason'} required error={err('reason')} hint={`${f.reason.trim().length}/1000`}>
          <Textarea value={f.reason} maxLength={1000} onChange={(e) => set('reason', e.target.value)} required minLength={5}
            placeholder={type === 'LateComing' ? 'e.g. Train delayed by 40 minutes' : type === 'MissedPunch' ? 'e.g. Biometric device was not responding' : 'A short explanation for your manager'} />
        </Field>
        {serverErr && !Object.keys(serverErr.fieldErrors).length && <Notice tone="red" icon={<Info />}>{serverErr.message}</Notice>}
        {serverErr && Object.keys(serverErr.fieldErrors).length > 0 && !['date', 'reason', 'fromTime', 'toTime', 'place', 'purpose', 'expectedArrival', 'informedAt', 'workedTill', 'nextDayReporting', 'task', 'reasonCategory', 'missingPunch', 'actualTime'].some((k) => err(k)) && (
          <Notice tone="red" icon={<Info />}>{serverErr.message}</Notice>
        )}
        <p className="text-xs text-muted">Requests for dates older than 30 days must be raised with HR. Shown hours: {hm(s?.startTime)}–{hm(s?.endTime)}.</p>
      </form>
    </Drawer>
  )
}

const minToHm = (n: number) => { const v = ((n % 1440) + 1440) % 1440; return `${String(Math.floor(v / 60)).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}` }
