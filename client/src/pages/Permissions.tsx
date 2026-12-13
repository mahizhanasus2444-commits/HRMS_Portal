import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { addDays, addMonths, format, isSameMonth, isWeekend, startOfMonth } from 'date-fns'
import { Briefcase, ChevronLeft, ChevronRight, Clock, Hourglass, Info, LogOut, Plus, ShieldCheck, Sunrise, Timer, TriangleAlert, User } from 'lucide-react'
import { api, qs, type ApiError } from '../lib/api'
import { useAction } from '../lib/queries'
import type { Holiday, MyPermissions, PermissionRequest, PermissionType } from '../lib/types'
import { ago, cn, fmtClock, fmtDate, isoDate, minutesToHm, toDate } from '../lib/utils'
import {
  Badge, Button, Card, CardHeader, ConfirmDialog, EmptyState, ErrorState, Field, Input, Modal, PageHeader, Ring, Select, Skeleton, StatusBadge, Textarea,
} from '../components/ui'

// Company rules (server/appsettings.json → Company). The server re-validates everything.
const SHIFT_START = '09:30'
const SHIFT_END = '18:30'
const WINDOW_START = '08:30' // shift start − 1h
const WINDOW_END = '19:30' // shift end + 1h
const DEFAULT_LIMIT = 240
const DEFAULT_MAX = 120

const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m }
const fromMin = (n: number) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`
const TIME_OPTIONS = (() => {
  const out: string[] = []
  for (let n = toMin(WINDOW_START); n <= toMin(WINDOW_END); n += 15) out.push(fromMin(n))
  return out
})()
const clampTime = (n: number) => fromMin(Math.min(toMin(WINDOW_END), Math.max(toMin(WINDOW_START), n)))

const TYPES: { value: PermissionType; label: string; hint: string; icon: ReactNode }[] = [
  { value: 'Personal', label: 'Personal', hint: 'A personal errand during the day', icon: <User className="size-4" /> },
  { value: 'Official', label: 'Official', hint: "Work-related (client visit, bank…). Doesn't count toward your limit", icon: <Briefcase className="size-4" /> },
  { value: 'LateArrival', label: 'Late arrival', hint: `Starting after ${fmtClock(SHIFT_START)}`, icon: <Sunrise className="size-4" /> },
  { value: 'EarlyExit', label: 'Early exit', hint: `Leaving before ${fmtClock(SHIFT_END)}`, icon: <LogOut className="size-4" /> },
]
const typeLabel = (t: PermissionType) => TYPES.find((x) => x.value === t)?.label ?? t

function useNow() { const [now] = useState(() => new Date()); return now }

const useMine = (year: number, month: number) => useQuery({
  queryKey: ['permissions', 'mine', year, month],
  queryFn: () => api.get<MyPermissions>(`/api/permissions/mine${qs({ year, month })}`),
  placeholderData: keepPreviousData,
})

function usageColor(used: number, limit: number) {
  const p = limit > 0 ? used / limit : 0
  return p >= 0.9 ? '#f43f5e' : p >= 0.6 ? '#f59e0b' : '#10b981'
}

// ---------------- page ----------------
export default function Permissions() {
  const [params, setParams] = useSearchParams()
  const now = useNow()
  const [month, setMonth] = useState(() => startOfMonth(now))
  const [open, setOpen] = useState(false)
  const [cancelling, setCancelling] = useState<PermissionRequest | null>(null)

  const wantsApply = params.get('apply') === '1'
  if (wantsApply && !open) setOpen(true)
  useEffect(() => {
    if (wantsApply) setParams((p) => { const n = new URLSearchParams(p); n.delete('apply'); return n }, { replace: true })
  }, [wantsApply, setParams])

  const y = month.getFullYear(), m = month.getMonth() + 1
  const q = useMine(y, m)
  const cancel = useAction((id: number) => api.post(`/api/permissions/${id}/cancel`), {
    success: 'Permission cancelled', invalidate: [['permissions'], ['dashboard'], ['approvals']], onSuccess: () => setCancelling(null),
  })

  const today = isoDate(now)
  const canCancel = (p: PermissionRequest) => p.status === 'Pending' || (p.status === 'Approved' && p.date >= today)
  const isCurrent = isSameMonth(month, now)
  const used = q.data?.usedMinutes ?? 0
  const limit = q.data?.limitMinutes ?? DEFAULT_LIMIT
  const remaining = Math.max(0, limit - used)
  const items = q.data?.items ?? []
  const pending = items.filter((i) => i.status === 'Pending').length
  const official = items.filter((i) => i.type === 'Official' && (i.status === 'Approved' || i.status === 'Pending')).reduce((s, i) => s + i.minutes, 0)

  return (
    <div className="space-y-6">
      <PageHeader title="Permissions" subtitle="Short time off during the work day — late arrivals, early exits and errands."
        actions={<Button icon={<Plus className="size-4" />} onClick={() => setOpen(true)}>Request permission</Button>} />

      {/* Usage header */}
      <Card className="p-5">
        {q.isPending ? (
          <div className="flex items-center gap-5"><Skeleton className="size-24 rounded-full" /><div className="flex-1 space-y-2"><Skeleton className="h-5 w-48" /><Skeleton className="h-4 w-72" /></div></div>
        ) : (
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
            <Ring value={used} max={limit} size={104} stroke={10} color={usageColor(used, limit)}>
              <div>
                <div className="text-xl leading-none font-semibold tabular">{minutesToHm(used)}</div>
                <div className="mt-1 text-[11px] text-muted">of {minutesToHm(limit)}</div>
              </div>
            </Ring>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium text-muted">{format(month, 'MMMM yyyy')}</div>
              <div className="mt-0.5 text-2xl font-semibold tracking-tight">
                <span className="tabular">{minutesToHm(remaining)}</span> <span className="text-base font-normal text-muted">remaining</span>
              </div>
              <p className="mt-1 text-sm text-muted">
                {remaining === 0 ? "You've used this month's allowance. Official permissions are still allowed." : `You can still take up to ${minutesToHm(Math.min(remaining, q.data?.maxPerRequest ?? DEFAULT_MAX))} in one request.`}
              </p>
            </div>
            <dl className="grid grid-cols-3 gap-3 sm:w-80">
              <MiniStat label="Requests" value={items.length} />
              <MiniStat label="Pending" value={pending} />
              <MiniStat label="Official" value={minutesToHm(official)} />
            </dl>
          </div>
        )}
      </Card>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Requests */}
        <Card className="lg:col-span-2">
          <CardHeader title="My requests" icon={<Clock className="size-4" />} subtitle={q.isFetching && !q.isPending ? 'Updating…' : `${items.length} in ${format(month, 'MMMM')}`}
            action={
              <div className="flex items-center gap-1">
                <Button variant="ghost" size="icon" aria-label="Previous month" onClick={() => setMonth((d) => addMonths(d, -1))}><ChevronLeft className="size-4" /></Button>
                <span className="min-w-24 text-center text-sm font-medium" aria-live="polite">{format(month, 'MMM yyyy')}</span>
                <Button variant="ghost" size="icon" aria-label="Next month" onClick={() => setMonth((d) => addMonths(d, 1))}><ChevronRight className="size-4" /></Button>
                {!isCurrent && <Button variant="ghost" size="sm" onClick={() => setMonth(startOfMonth(now))}>Today</Button>}
              </div>
            } />
          <div className="px-5 pb-5">
            {q.isPending ? (
              <div className="space-y-2">{Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-20 rounded-xl" />)}</div>
            ) : q.isError ? (
              <ErrorState error={q.error} onRetry={() => q.refetch()} />
            ) : items.length === 0 ? (
              <EmptyState icon={<Hourglass />} title={`No permissions in ${format(month, 'MMMM')}`}
                description="Need to step out for a bit? Request a permission instead of a half-day."
                action={<Button size="sm" icon={<Plus className="size-4" />} onClick={() => setOpen(true)}>Request permission</Button>} />
            ) : (
              <ul className={cn('divide-y divide-border overflow-hidden rounded-xl border border-border transition-opacity', q.isPlaceholderData && 'opacity-60')}>
                {items.map((p) => {
                  const d = toDate(p.date)!
                  return (
                    <li key={p.id} className="flex flex-col gap-3 bg-surface p-3.5 transition-colors hover:bg-surface-2 sm:flex-row sm:items-center">
                      <div className="flex min-w-0 flex-1 gap-3">
                        <div className="grid w-12 shrink-0 place-items-center self-start rounded-lg bg-surface-2 py-1.5 text-center">
                          <div className="text-[10px] font-medium text-muted uppercase">{format(d, 'EEE')}</div>
                          <div className="text-lg leading-none font-semibold tabular">{format(d, 'dd')}</div>
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold tabular">{fmtClock(p.fromTime)} – {fmtClock(p.toTime)}</span>
                            <span className="text-xs font-medium text-muted tabular">{minutesToHm(p.minutes)}</span>
                            <StatusBadge status={p.status} />
                            <Badge tone={p.type === 'Official' ? 'blue' : 'gray'}>{typeLabel(p.type)}</Badge>
                          </div>
                          <p className="mt-1 line-clamp-2 text-sm text-muted" title={p.reason}>{p.reason}</p>
                          <p className="mt-1 text-xs text-muted">
                            Requested {ago(p.createdAt)}
                            {p.status === 'Pending' && p.approver && <> · waiting for <span className="font-medium text-fg">{p.approver}</span></>}
                            {p.status !== 'Pending' && p.approver && <> · {p.status.toLowerCase()} by <span className="font-medium text-fg">{p.approver}</span></>}
                          </p>
                          {p.approverComment && <p className="mt-1.5 rounded-lg bg-surface-2 px-2.5 py-1.5 text-xs italic">"{p.approverComment}"</p>}
                        </div>
                      </div>
                      {canCancel(p) && <Button variant="outline" size="sm" className="self-start sm:self-center" onClick={() => setCancelling(p)}>Cancel</Button>}
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </Card>

        {/* Policy */}
        <Card className="h-fit">
          <CardHeader title="Permission policy" icon={<ShieldCheck className="size-4" />} subtitle="How short-duration permissions work" />
          <ul className="space-y-3 px-5 pb-5 text-sm">
            <PolicyItem icon={<Timer />}>Up to <b>{minutesToHm(q.data?.maxPerRequest ?? DEFAULT_MAX)}</b> per request, in 15-minute steps (minimum 15m).</PolicyItem>
            <PolicyItem icon={<Hourglass />}><b>{minutesToHm(limit)}</b> per calendar month across Personal, Late arrival and Early exit.</PolicyItem>
            <PolicyItem icon={<Briefcase />}><b>Official</b> permissions don't count toward the monthly limit.</PolicyItem>
            <PolicyItem icon={<Clock />}>Within working hours: {fmtClock(WINDOW_START)} – {fmtClock(WINDOW_END)} (shift {fmtClock(SHIFT_START)} – {fmtClock(SHIFT_END)}), on working days only.</PolicyItem>
            <PolicyItem icon={<Info />}>Raise it up to 7 days after the date. Need longer? <Link to="/leave?apply=1" className="font-medium text-brand-600 hover:underline dark:text-brand-300">Apply half-day leave</Link>.</PolicyItem>
          </ul>
        </Card>
      </div>

      {open && <RequestModal onClose={() => setOpen(false)} />}

      <ConfirmDialog open={!!cancelling} onClose={() => setCancelling(null)} tone="danger" confirmLabel="Cancel permission" loading={cancel.isPending}
        title="Cancel this permission?"
        description={cancelling ? `${fmtDate(cancelling.date, 'EEE, dd MMM')} · ${fmtClock(cancelling.fromTime)} – ${fmtClock(cancelling.toTime)} (${minutesToHm(cancelling.minutes)}). The time goes back to your monthly allowance.` : undefined}
        onConfirm={() => cancelling && cancel.mutate(cancelling.id)} />
    </div>
  )
}

function MiniStat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded-xl bg-surface-2 px-3 py-2">
      <dt className="text-[11px] text-muted">{label}</dt>
      <dd className="text-base font-semibold tabular">{value}</dd>
    </div>
  )
}

function PolicyItem({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <li className="flex gap-2.5">
      <span className="mt-0.5 shrink-0 text-muted [&>svg]:size-4">{icon}</span>
      <span className="text-muted [&_b]:font-semibold [&_b]:text-fg">{children}</span>
    </li>
  )
}

// ---------------- request modal ----------------
function defaultStart(now: Date) {
  const n = now.getHours() * 60 + now.getMinutes()
  const next = Math.ceil(n / 15) * 15
  return next >= toMin(SHIFT_START) && next <= toMin(SHIFT_END) - 60 ? fromMin(next) : '16:30'
}

function RequestModal({ onClose }: { onClose: () => void }) {
  const now = useNow()
  const [date, setDate] = useState(() => isoDate(now))
  const [from, setFrom] = useState(() => defaultStart(now))
  const [to, setTo] = useState(() => clampTime(toMin(defaultStart(now)) + 60))
  const [type, setType] = useState<PermissionType>('Personal')
  const [reason, setReason] = useState('')
  const [local, setLocal] = useState<Record<string, string>>({})

  const d = toDate(date)
  const usage = useMine(d?.getFullYear() ?? now.getFullYear(), (d?.getMonth() ?? now.getMonth()) + 1)
  const holidays = useQuery({
    queryKey: ['holidays', d?.getFullYear() ?? now.getFullYear()],
    queryFn: () => api.get<Holiday[]>(`/api/holidays${qs({ year: d?.getFullYear() ?? now.getFullYear() })}`),
    staleTime: 5 * 60_000,
  })

  const minutes = toMin(to) - toMin(from)
  const max = usage.data?.maxPerRequest ?? DEFAULT_MAX
  const limit = usage.data?.limitMinutes ?? DEFAULT_LIMIT
  const used = usage.data?.usedMinutes ?? 0
  const counts = type !== 'Official'
  const leftAfter = limit - used - (counts ? Math.max(0, minutes) : 0)
  const holiday = useMemo(() => holidays.data?.find((h) => h.date === date && !h.isOptional), [holidays.data, date])

  const durationError = minutes <= 0 ? 'End time must be after the start time.'
    : minutes < 15 ? 'Minimum permission is 15 minutes.'
    : minutes > max ? `A single permission can't exceed ${minutesToHm(max)}. Apply for half-day leave instead.` : null
  const dayError = d && isWeekend(d) ? `${format(d, 'EEEE')} is a weekend — pick a working day.` : holiday ? `${holiday.name} is a holiday.` : null
  const limitError = counts && minutes > 0 && !usage.isPending && leftAfter < 0
    ? `Over the monthly limit: only ${minutesToHm(Math.max(0, limit - used))} left in ${format(d ?? now, 'MMMM')}. Shorten it or choose Official if it's work-related.` : null

  const m = useAction((body: object) => api.post<{ id: number; minutes: number }>('/api/permissions', body), {
    success: (r) => `Permission requested for ${minutesToHm(r.minutes)}. Your manager has been notified.`,
    invalidate: [['permissions'], ['dashboard'], ['approvals']],
    onSuccess: onClose,
    silentError: true,
  })
  const err = (k: string) => local[k] ?? m.error?.field(k)

  const setDuration = (mins: number) => {
    if (type === 'EarlyExit') { setTo(SHIFT_END); setFrom(clampTime(toMin(SHIFT_END) - mins)) }
    else setTo(clampTime(toMin(from) + mins))
    setLocal({})
  }
  const pickType = (t: PermissionType) => {
    setType(t)
    const dur = Math.max(15, Math.min(max, minutes > 0 ? minutes : 60))
    if (t === 'LateArrival') { setFrom(SHIFT_START); setTo(clampTime(toMin(SHIFT_START) + dur)) }
    if (t === 'EarlyExit') { setTo(SHIFT_END); setFrom(clampTime(toMin(SHIFT_END) - dur)) }
  }
  const changeFrom = (v: string) => {
    // Keep the chosen duration when the start moves.
    const dur = minutes > 0 ? minutes : 60
    setFrom(v)
    setTo(clampTime(toMin(v) + dur))
    setLocal({})
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const v: Record<string, string> = {}
    if (!date) v.date = 'Pick a date.'
    if (durationError) v.toTime = durationError
    if (reason.trim().length < 3) v.reason = 'Please give a short reason.'
    setLocal(v)
    if (Object.keys(v).length) return
    m.mutate({ date, fromTime: `${from}:00`, toTime: `${to}:00`, type, reason: reason.trim() }, {
      onError: (e: ApiError) => { if (!Object.keys(e.fieldErrors).length) toast.error(e.message) },
    })
  }

  return (
    <Modal open onClose={onClose} size="lg" title="Request permission" description="Short time away during your working day."
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button type="submit" form="request-permission" loading={m.isPending}>Submit request</Button>
      </>}>
      <form id="request-permission" onSubmit={submit} className="space-y-4" noValidate>
        <fieldset>
          <legend className="mb-1.5 text-xs font-medium text-muted">Type</legend>
          <div className="grid gap-2 sm:grid-cols-2" role="radiogroup">
            {TYPES.map((t) => (
              <button key={t.value} type="button" role="radio" aria-checked={type === t.value} onClick={() => pickType(t.value)}
                className={cn('flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 text-left transition-colors',
                  type === t.value ? 'border-brand-500 bg-brand-50/70 ring-4 ring-brand-500/10 dark:bg-brand-500/10' : 'border-border hover:bg-surface-2')}>
                <span className={cn('mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg', type === t.value ? 'bg-brand-600 text-white' : 'bg-surface-2 text-muted')}>{t.icon}</span>
                <span className="min-w-0">
                  <span className="block text-sm font-medium">{t.label}</span>
                  <span className="block text-xs text-muted">{t.hint}</span>
                </span>
              </button>
            ))}
          </div>
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Date" required error={err('date') ?? dayError ?? undefined}>
            <Input type="date" value={date} min={isoDate(addDays(now, -7))} max={isoDate(addDays(now, 60))} aria-invalid={!!(err('date') ?? dayError)}
              onChange={(e) => { setDate(e.target.value); setLocal({}) }} />
          </Field>
          <Field label="From" required error={err('fromTime')}>
            <Select value={from} onChange={(e) => changeFrom(e.target.value)} aria-invalid={!!err('fromTime')}>
              {TIME_OPTIONS.slice(0, -1).map((t) => <option key={t} value={t}>{fmtClock(t)}</option>)}
            </Select>
          </Field>
          <Field label="To" required error={err('toTime')}>
            <Select value={to} onChange={(e) => { setTo(e.target.value); setLocal({}) }} aria-invalid={!!err('toTime')}>
              {TIME_OPTIONS.slice(1).map((t) => <option key={t} value={t}>{fmtClock(t)}</option>)}
            </Select>
          </Field>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted">Quick duration:</span>
          {[30, 60, 90, 120].filter((n) => n <= max).map((n) => (
            <button key={n} type="button" onClick={() => setDuration(n)}
              className={cn('cursor-pointer rounded-full border px-3 py-1 text-xs font-medium tabular transition-colors',
                minutes === n ? 'border-brand-500 bg-brand-600 text-white' : 'border-border hover:bg-surface-2')}>
              {minutesToHm(n).replace(' 00m', '')}
            </button>
          ))}
        </div>

        {/* Live summary */}
        <div className="rounded-xl border border-border bg-surface-2 p-4" aria-live="polite">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <div className="text-xs font-medium text-muted">Duration</div>
              <div className={cn('text-2xl font-semibold tracking-tight tabular', durationError && 'text-rose-600 dark:text-rose-400')}>
                {minutes > 0 ? minutesToHm(minutes) : '—'}
              </div>
              <div className="text-xs text-muted tabular">{fmtClock(from)} – {fmtClock(to)}</div>
            </div>
            <div className="text-right">
              <div className="text-xs font-medium text-muted">Left this month after</div>
              {usage.isPending ? <Skeleton className="mt-1 ml-auto h-7 w-20" /> : (
                <div className={cn('text-2xl font-semibold tracking-tight tabular', counts && leftAfter < 0 && 'text-rose-600 dark:text-rose-400')}>
                  {minutesToHm(Math.max(0, leftAfter))}
                </div>
              )}
              <div className="text-xs text-muted">{counts ? `of ${minutesToHm(limit)}` : "Official — doesn't count"}</div>
            </div>
          </div>
          {!usage.isPending && (
            <div className="mt-3 flex h-2 overflow-hidden rounded-full bg-slate-200/70 dark:bg-slate-800">
              <div className="h-full bg-slate-400 dark:bg-slate-500" style={{ width: `${Math.min(100, (used / limit) * 100)}%` }} />
              {counts && minutes > 0 && (
                <div className={cn('h-full transition-[width] duration-300', leftAfter < 0 ? 'bg-rose-500' : 'bg-brand-500')}
                  style={{ width: `${Math.min(100 - Math.min(100, (used / limit) * 100), (minutes / limit) * 100)}%` }} />
              )}
            </div>
          )}
          {durationError && !err('toTime') && <Warn tone="red">{durationError}</Warn>}
          {!durationError && limitError && <Warn tone="red">{limitError}</Warn>}
          {type === 'Official' && <p className="mt-3 flex items-start gap-1.5 text-xs text-muted"><Info className="mt-px size-3.5 shrink-0" />Official permissions are for work-related reasons and don't use your monthly allowance.</p>}
        </div>

        <Field label="Reason" required error={err('reason')}>
          <Textarea value={reason} maxLength={500} aria-invalid={!!err('reason')}
            placeholder={type === 'Official' ? 'E.g. Client meeting at their office' : 'E.g. Doctor appointment'}
            onChange={(e) => { setReason(e.target.value); if (local.reason) setLocal({}) }} />
        </Field>
      </form>
    </Modal>
  )
}

function Warn({ tone, children }: { tone: 'amber' | 'red'; children: ReactNode }) {
  return (
    <p className={cn('mt-3 flex items-start gap-1.5 rounded-lg px-2.5 py-2 text-xs',
      tone === 'red' ? 'bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300' : 'bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300')}>
      <TriangleAlert className="mt-px size-3.5 shrink-0" />
      <span>{children}</span>
    </p>
  )
}
