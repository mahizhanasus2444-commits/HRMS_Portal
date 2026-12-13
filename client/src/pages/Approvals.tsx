import { useMemo, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query'
import { toast } from 'sonner'
import { addDays, differenceInCalendarDays, format, startOfWeek } from 'date-fns'
import {
  AlarmClock, BadgeCheck, CalendarDays, CalendarRange, Check, CheckCheck, Clock, Eye, Fingerprint, FolderKanban, Hourglass, Inbox as InboxIcon,
  Plane, Search, Sparkles, Timer, Users, X,
} from 'lucide-react'
import { api, ApiError } from '../lib/api'
import { useApprovalSummary } from '../lib/queries'
import type { ApprovalSummary as BaseSummary, LeaveBalance, LeaveRequest, PermissionRequest, TimesheetApproval, TimesheetWeek } from '../lib/types'
import type { AttendanceRequest } from '../lib/types/attendance-ops'
import { TypePill } from './attendance-ops/components'
import { requestDetail } from './attendance-ops/meta'
import { ago, cn, fmtClock, fmtDate, isoDate, minutesToHm, toDate } from '../lib/utils'
import {
  Avatar, Badge, Button, ConfirmDialog, Drawer, EmptyState, ErrorState, Input, Segmented, Skeleton, StatusBadge, Table, Td, Th,
  useDebounced,
} from '../components/ui'

type Kind = 'leave' | 'permissions' | 'timesheets' | 'attendance'
const KINDS: Kind[] = ['leave', 'permissions', 'timesheets', 'attendance']
/** Summary incl. the attendance-request count (optional until every server returns it). */
type ApprovalSummary = BaseSummary & { attendance?: number }
type Base = { id: number; employeeId: number; employee: string; employeeCode: string; department: string }
type Mode = 'approve' | 'reject'

const fmtDays = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1))
const fmtHours = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, ''))
const halfLabel = (h: string) => (h === 'FirstHalf' ? 'First half' : h === 'SecondHalf' ? 'Second half' : '')
const permType = (t: string) => ({ Personal: 'Personal', Official: 'Official', LateArrival: 'Late arrival', EarlyExit: 'Early exit' } as Record<string, string>)[t] ?? t

function dateRangeLabel(from: string, to: string) {
  if (from === to) return fmtDate(from, 'EEE, dd MMM yyyy')
  const f = toDate(from)!, t = toDate(to)!
  if (f.getFullYear() === t.getFullYear()) return `${format(f, 'dd MMM')} – ${format(t, 'dd MMM yyyy')}`
  return `${fmtDate(from)} – ${fmtDate(to)}`
}
function weekLabel(ws: string) {
  const s = toDate(ws)!
  return `${format(s, 'dd MMM')} – ${format(addDays(s, 6), 'dd MMM yyyy')}`
}

/** Every key whose data changes when a request is actioned. */
const AFFECTED: QueryKey[] = [['approvals'], ['leave'], ['permissions'], ['timesheet'], ['timesheets'], ['dashboard'], ['attendance-ops'], ['attendance']]

/** Shared list queries (same keys as the inboxes, so the data is fetched once). */
const LIST_URL: Record<Kind, (s: string) => string> = {
  leave: (s) => `/api/leave/approvals?status=${s}`,
  permissions: (s) => `/api/permissions/approvals?status=${s}`,
  timesheets: (s) => `/api/timesheets/approvals?status=${s}`,
  attendance: (s) => `/api/attendance-requests/approvals?status=${s}`,
}
function useList<T>(kind: Kind, status: string) {
  return useQuery({ queryKey: ['approvals', kind, status], queryFn: () => api.get<T[]>(LIST_URL[kind](status)) })
}

function useToday() { const [d] = useState(() => isoDate(new Date())); return d }
function useNowMs() { const [n] = useState(() => Date.now()); return n }

// ---------------- page ----------------
export default function Approvals() {
  const [params, setParams] = useSearchParams()
  const raw = params.get('tab') as Kind | null
  const tab: Kind = raw && KINDS.includes(raw) ? raw : 'leave'
  const summary = useApprovalSummary(true)
  const setTab = (t: Kind) => setParams((p) => { const n = new URLSearchParams(p); n.set('tab', t); return n }, { replace: true })
  const s = summary.data as ApprovalSummary | undefined

  const tabs: { value: Kind; label: string; icon: ReactNode; count?: number }[] = [
    { value: 'leave', label: 'Leave', icon: <Plane />, count: s?.leave },
    { value: 'permissions', label: 'Permissions', icon: <Hourglass />, count: s?.permissions },
    { value: 'timesheets', label: 'Timesheets', icon: <Timer />, count: s?.timesheets },
    { value: 'attendance', label: 'Attendance requests', icon: <Fingerprint />, count: s?.attendance },
  ]

  return (
    <div className="space-y-5">
      <ApprovalsHero total={s?.total} loading={summary.isPending} />
      <section className="overflow-hidden rounded-[26px] bg-surface shadow-[0_0_0_1px_var(--color-border),0_24px_48px_-32px_color-mix(in_oklab,var(--brand-deep)_45%,transparent)]">
        <div className="flex gap-1 overflow-x-auto border-b border-border px-3 pt-2">
          {tabs.map((t) => {
            const on = tab === t.value
            return (
              <button key={t.value} type="button" onClick={() => setTab(t.value)}
                className={cn('relative flex cursor-pointer items-center gap-2 rounded-t-xl px-3.5 py-3 text-sm font-semibold whitespace-nowrap transition-colors [&>svg]:size-4',
                  on ? 'text-brand-600 dark:text-brand-300' : 'text-muted hover:text-fg')}>
                {t.icon}{t.label}
                {!!t.count && (
                  <span className={cn('rounded-full px-2 py-0.5 text-[10.5px] font-bold tabular', on ? 'bg-brand-600 text-white' : 'bg-surface-2 text-muted')}>{t.count}</span>
                )}
                {on && <span className="absolute inset-x-3 -bottom-px h-[3px] rounded-full bg-brand-gradient" />}
              </button>
            )
          })}
        </div>
        {tab === 'leave' && <LeaveInbox key="leave" />}
        {tab === 'permissions' && <PermissionInbox key="permissions" />}
        {tab === 'timesheets' && <TimesheetInbox key="timesheets" />}
        {tab === 'attendance' && <AttendanceRequestInbox key="attendance" />}
      </section>
    </div>
  )
}

// ---------------- hero with live figures ----------------
function ApprovalsHero({ total, loading }: { total?: number; loading: boolean }) {
  const today = useToday()
  const now = useNowMs()
  const leave = useList<LeaveRequest>('leave', 'Pending')
  const perms = useList<PermissionRequest>('permissions', 'Pending')
  const sheets = useList<TimesheetApproval>('timesheets', 'Submitted')
  const att = useList<AttendanceRequest>('attendance', 'Pending')
  const leaveDone = useList<LeaveRequest>('leave', 'Approved')
  const permDone = useList<PermissionRequest>('permissions', 'Approved')

  const k = useMemo(() => {
    const t = toDate(today)!
    const within2 = (d: string) => differenceInCalendarDays(toDate(d)!, t) <= 2
    const soon = (leave.data ?? []).filter((r) => within2(r.fromDate)).length
      + (perms.data ?? []).filter((r) => within2(r.date)).length + (att.data ?? []).filter((r) => within2(r.date)).length
    const stamps = [
      ...(leave.data ?? []).map((r) => r.createdAt), ...(perms.data ?? []).map((r) => r.createdAt),
      ...(att.data ?? []).map((r) => r.createdAt), ...(sheets.data ?? []).map((r) => r.submittedAt),
    ].filter((x): x is string => !!x).map((x) => new Date(x).getTime())
    const avgWaitH = stamps.length ? stamps.reduce((a, b) => a + (now - b), 0) / stamps.length / 36e5 : 0
    const newToday = stamps.filter((x) => isoDate(new Date(x)) === today).length
    const weekAgo = now - 7 * 864e5
    const approved = [...(leaveDone.data ?? []), ...(permDone.data ?? [])].filter((r) => r.actionedAt && new Date(r.actionedAt).getTime() >= weekAgo).length
    return { soon, avgWaitH, newToday, approved }
  }, [today, now, leave.data, perms.data, att.data, sheets.data, leaveDone.data, permDone.data])

  const n = total ?? 0
  const kpis = [
    { icon: <InboxIcon />, label: 'Pending', value: loading ? '–' : String(n), note: k.newToday ? `+${k.newToday} new today` : 'Nothing new today', bar: Math.min(100, n) },
    { icon: <AlarmClock />, label: 'Due within 48h', value: String(k.soon), note: k.soon ? 'Decide these first' : 'Nothing urgent', bar: n ? (k.soon / n) * 100 : 0 },
    { icon: <Clock />, label: 'Average wait', value: k.avgWaitH >= 48 ? `${Math.round(k.avgWaitH / 24)}d` : `${k.avgWaitH.toFixed(1)}h`, note: 'Since the request was raised', bar: Math.min(100, (k.avgWaitH / 72) * 100) },
    { icon: <BadgeCheck />, label: 'Approved in 7 days', value: String(k.approved), note: 'Leave and permissions', bar: Math.min(100, k.approved * 2) },
  ]

  return (
    <section className="relative overflow-hidden rounded-[28px] p-6 text-white shadow-[0_30px_60px_-34px_var(--brand-deep)] sm:p-7"
      style={{ background: 'radial-gradient(600px 300px at 100% 0%, color-mix(in oklab, var(--brand-glow) 45%, transparent), transparent 60%), radial-gradient(500px 280px at 0% 100%, color-mix(in oklab, var(--brand-accent) 22%, transparent), transparent 60%), linear-gradient(120deg, var(--brand-deep), color-mix(in oklab, var(--brand) 70%, var(--brand-deep)) 60%, var(--brand))' }}>
      <div className="pointer-events-none absolute inset-0 bg-grid opacity-30 [mask-image:linear-gradient(90deg,black,transparent_70%)]" />
      <div className="relative flex flex-wrap items-start gap-4">
        <div className="min-w-0 flex-1">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-semibold tracking-[0.14em] text-gold-300 uppercase ring-1 ring-white/20">
            <Sparkles className="size-3" /> Team · Approvals
          </span>
          <h1 className="mt-3 font-display text-3xl font-extrabold tracking-tight sm:text-[34px]">
            {loading ? 'Loading your inbox…' : n > 0 ? `${n} request${n === 1 ? '' : 's'} need${n === 1 ? 's' : ''} you` : "You're all caught up"}
          </h1>
          <p className="mt-1 text-sm text-white/70">Leave, permissions, timesheets and attendance requests from your team, sorted by urgency.</p>
        </div>
        <Link to="/leave" className="inline-flex h-10 items-center gap-2 rounded-[13px] bg-white/10 px-4 text-[13px] font-semibold ring-1 ring-white/25 transition hover:bg-white/20">
          <CalendarDays className="size-4" /> Team calendar
        </Link>
      </div>
      <div className="relative mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {kpis.map((x) => (
          <div key={x.label} className="rounded-[18px] bg-white/[0.08] p-4 ring-1 ring-white/15 backdrop-blur">
            <div className="flex items-center gap-1.5 text-[11.5px] text-white/65 [&>svg]:size-3.5">{x.icon}{x.label}</div>
            <div className="mt-1 font-display text-[26px] font-extrabold tabular">{x.value}</div>
            <div className="text-[11.5px] text-gold-300">{x.note}</div>
            <div className="mt-2.5 h-[5px] overflow-hidden rounded-full bg-white/15">
              <div className="h-full rounded-full bg-gradient-to-r from-gold-400 to-white/90 transition-[width] duration-700" style={{ width: `${Math.max(4, x.bar)}%` }} />
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}

// ---------------- per-kind configuration ----------------
const REQUEST_STATUSES = [{ value: 'Pending', label: 'Pending' }, { value: 'Approved', label: 'Approved' }, { value: 'Rejected', label: 'Rejected' }]

const overlaps = (a: LeaveRequest, b: LeaveRequest) => a.fromDate <= b.toDate && b.fromDate <= a.toDate

/** Other people in the same department who are away (approved or asked for) on overlapping dates. */
function useTeamAway() {
  const pending = useList<LeaveRequest>('leave', 'Pending')
  const approved = useList<LeaveRequest>('leave', 'Approved')
  return useMemo(() => {
    const all = [...(approved.data ?? []), ...(pending.data ?? [])]
    return (r: LeaveRequest) => all.filter((o) => o.employeeId !== r.employeeId && o.department === r.department && overlaps(o, r))
  }, [pending.data, approved.data])
}

function LeaveInbox() {
  const today = useToday()
  const away = useTeamAway()
  return (
    <Inbox<LeaveRequest> kind="leave" noun="leave request" statuses={REQUEST_STATUSES} pendingStatus="Pending"
      url={LIST_URL.leave} reviewUrl={(id) => `/api/leave/requests/${id}/review`}
      submittedAt={(r) => r.createdAt} searchText={(r) => `${r.employee} ${r.department} ${r.leaveType} ${r.reason}`}
      figure={(r) => ({ value: fmtDays(r.days), unit: r.days === 1 ? 'day' : 'days' })}
      renderDetail={(r, pending, act) => <LeaveDetail item={r} pending={pending} onAct={act} away={away(r)} />}
      render={(r, pending) => {
        const startsIn = differenceInCalendarDays(toDate(r.fromDate)!, toDate(today)!)
        const others = new Set(away(r).map((o) => o.employeeId)).size
        return (
          <>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold"
                style={{ background: `color-mix(in srgb, ${r.color} 14%, transparent)`, color: `color-mix(in srgb, ${r.color} 75%, black)` }}>
                <span className="size-1.5 rounded-full" style={{ background: r.color }} />{r.leaveType}
              </span>
              <span className="inline-flex items-center gap-1 text-[13px] text-fg/80"><CalendarRange className="size-3.5 text-muted" />{dateRangeLabel(r.fromDate, r.toDate)}</span>
              {r.halfDay !== 'None' && <Badge tone="violet">{halfLabel(r.halfDay)}</Badge>}
              {pending && startsIn <= 2 && (
                <span className={cn('rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold ring-1',
                  startsIn <= 1 ? 'bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-500/10 dark:text-rose-300 dark:ring-rose-500/30' : 'bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-500/30')}>
                  {startsIn < 0 ? 'Already started' : startsIn === 0 ? 'Starts today' : startsIn === 1 ? 'Starts tomorrow' : 'Starts in 2 days'}
                </span>
              )}
              {pending && others > 0 && (
                <span className="inline-flex items-center gap-1 text-[12.5px] font-medium text-orange-700 dark:text-orange-300"><Users className="size-3.5" />{others} teammate{others === 1 ? '' : 's'} also away</span>
              )}
            </div>
            <p className="mt-1.5 line-clamp-2 text-[13px] text-muted" title={r.reason}>“{r.reason}”</p>
            {!pending && <Outcome status={r.status} by={r.approver} at={r.actionedAt} comment={r.approverComment} />}
          </>
        )
      }} />
  )
}

function LeaveDetail({ item, pending, onAct, away }: { item: LeaveRequest; pending: boolean; onAct: (m: Mode) => void; away: LeaveRequest[] }) {
  const year = toDate(item.fromDate)!.getFullYear()
  const bal = useQuery({
    queryKey: ['leave', 'balances', item.employeeId, year],
    queryFn: () => api.get<LeaveBalance[]>(`/api/leave/balances?employeeId=${item.employeeId}&year=${year}`),
  })
  const b = bal.data?.find((x) => x.leaveTypeId === item.leaveTypeId)
  const others = (bal.data ?? []).filter((x) => x.leaveTypeId !== item.leaveTypeId && !x.unlimited).slice(0, 1)
  const week = Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(toDate(item.fromDate)!, { weekStartsOn: 1 }), i))
  const inReq = (d: Date) => { const s = isoDate(d); return s >= item.fromDate && s <= item.toDate }
  const awayOn = (d: Date) => { const s = isoDate(d); return away.filter((o) => s >= o.fromDate && s <= o.toDate) }
  const clashDays = week.filter((d) => inReq(d) && awayOn(d).length > 0)

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <Avatar name={item.employee} id={item.employeeId} size="lg" />
        <div className="min-w-0">
          <Link to={`/people/${item.employeeId}`} className="block truncate font-display text-base font-bold hover:text-brand-600">{item.employee}</Link>
          <div className="truncate text-xs text-muted">{item.employeeCode} · {item.department}</div>
        </div>
      </div>

      <DetailBox title={pending ? 'Leave balance after approval' : 'Leave balance'}>
        {bal.isPending ? <Skeleton className="h-16" /> : b ? (
          <div className="grid grid-cols-3 gap-2 text-center">
            <Stat value={b.unlimited ? '∞' : fmtDays(b.available)} label={`${b.code} now`} />
            <Stat value={b.unlimited ? '∞' : fmtDays(Math.max(0, b.available - (pending ? item.days : 0)))} label={pending ? 'After' : 'Left'}
              tone={!b.unlimited && b.available - item.days < 0 ? 'bad' : 'good'} />
            {others[0] ? <Stat value={fmtDays(others[0].available)} label={others[0].code} /> : <Stat value={fmtDays(item.days)} label="Asked" />}
          </div>
        ) : <p className="text-xs text-muted">Balance not available.</p>}
      </DetailBox>

      <DetailBox title="Team calendar · that week">
        <div className="grid grid-cols-7 gap-1.5 text-center">
          {week.map((d) => <span key={'h' + d.toISOString()} className="text-[10.5px] text-muted">{format(d, 'EEEEE')}</span>)}
          {week.map((d) => {
            const mine = inReq(d), other = awayOn(d).length > 0
            return (
              <span key={d.toISOString()} title={other ? awayOn(d).map((o) => o.employee).join(', ') + ' away' : undefined}
                className={cn('rounded-[9px] py-1.5 text-xs font-semibold tabular ring-1',
                  mine && other ? 'bg-brand-gradient text-white ring-orange-400 ring-2' : mine ? 'bg-brand-gradient text-white ring-transparent'
                    : other ? 'bg-orange-50 text-orange-700 ring-orange-200 dark:bg-orange-500/10 dark:text-orange-300 dark:ring-orange-500/30' : 'bg-surface ring-border')}>
                {format(d, 'd')}
              </span>
            )
          })}
        </div>
        <p className="mt-2.5 text-[11.5px] text-muted">
          {clashDays.length ? `${new Set(away.map((o) => o.employee)).size} teammate(s) away on overlapping days.` : 'No one else in the team is away on these days.'}
        </p>
      </DetailBox>

      <DetailBox title="History">
        <ol className="relative space-y-2.5 pl-5 before:absolute before:top-1 before:bottom-1 before:left-[5px] before:w-0.5 before:bg-border">
          <TimelineItem title="Requested" at={item.createdAt} />
          {item.actionedAt
            ? <TimelineItem title={`${item.status}${item.approver ? ` by ${item.approver}` : ''}`} at={item.actionedAt} />
            : <TimelineItem title="Waiting for your decision" />}
        </ol>
      </DetailBox>

      {pending && (
        <div className="grid grid-cols-2 gap-2.5">
          <Button variant="outline" icon={<X className="size-4" />} onClick={() => onAct('reject')}>Reject</Button>
          <Button variant="success" icon={<Check className="size-4" />} onClick={() => onAct('approve')}>Approve</Button>
        </div>
      )}
    </div>
  )
}

function DetailBox({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-2xl bg-surface-2/70 p-3.5 ring-1 ring-border">
      <h3 className="mb-2.5 text-[11px] font-bold tracking-[0.08em] text-muted uppercase">{title}</h3>
      {children}
    </div>
  )
}
function Stat({ value, label, tone }: { value: string; label: string; tone?: 'good' | 'bad' }) {
  return (
    <div className="rounded-xl bg-surface px-1.5 py-2 ring-1 ring-border">
      <div className={cn('font-display text-lg font-extrabold tabular', tone === 'good' && 'text-emerald-600 dark:text-emerald-400', tone === 'bad' && 'text-rose-600')}>{value}</div>
      <div className="text-[10.5px] text-muted">{label}</div>
    </div>
  )
}
function TimelineItem({ title, at }: { title: string; at?: string | null }) {
  return (
    <li className="relative text-[12.5px] before:absolute before:top-1 before:-left-[19px] before:size-2.5 before:rounded-full before:bg-surface before:ring-2 before:ring-brand-500">
      {title}
      {at && <span className="block text-[11.5px] text-muted">{fmtDate(at, 'dd MMM, hh:mm a')} · {ago(at)}</span>}
    </li>
  )
}

function PermissionInbox() {
  return (
    <Inbox<PermissionRequest> kind="permissions" noun="permission" statuses={REQUEST_STATUSES} pendingStatus="Pending"
      url={LIST_URL.permissions} reviewUrl={(id) => `/api/permissions/${id}/review`}
      submittedAt={(r) => r.createdAt} searchText={(r) => `${r.employee} ${r.department} ${r.type} ${r.reason}`}
      figure={(r) => ({ value: minutesToHm(r.minutes), unit: 'time' })}
      render={(r, pending) => (
        <>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Badge tone={r.type === 'Official' ? 'blue' : 'gray'}>{permType(r.type)}</Badge>
            <span className="inline-flex items-center gap-1 text-[13px]"><CalendarRange className="size-3.5 text-muted" />{fmtDate(r.date, 'EEE, dd MMM')}</span>
            <span className="inline-flex items-center gap-1 text-[13px] tabular"><Clock className="size-3.5 text-muted" />{fmtClock(r.fromTime)} – {fmtClock(r.toTime)}</span>
          </div>
          <p className="mt-1.5 line-clamp-2 text-[13px] text-muted" title={r.reason}>“{r.reason}”</p>
          {!pending && <Outcome status={r.status} by={r.approver} at={r.actionedAt} comment={r.approverComment} />}
        </>
      )} />
  )
}

function TimesheetInbox() {
  return (
    <Inbox<TimesheetApproval> kind="timesheets" noun="timesheet" pendingStatus="Submitted"
      statuses={[{ value: 'Submitted', label: 'Submitted' }, { value: 'Approved', label: 'Approved' }, { value: 'Rejected', label: 'Returned' }]}
      url={LIST_URL.timesheets} reviewUrl={(id) => `/api/timesheets/${id}/review`}
      submittedAt={(r) => r.submittedAt} searchText={(r) => `${r.employee} ${r.department} ${r.projects.join(' ')}`}
      rejectLabel="What needs fixing?"
      figure={(r) => ({ value: `${fmtHours(r.total)}h`, unit: 'logged', warn: r.total < 40 })}
      render={(r, pending) => (
        <>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 text-[13px]"><CalendarRange className="size-3.5 text-muted" />Week of {weekLabel(r.weekStart)}</span>
            {r.total < 40 && <Badge tone="amber">Below 40h</Badge>}
            {!pending && <StatusBadge status={r.status} label={r.status === 'Rejected' ? 'Returned' : undefined} />}
          </div>
          {r.projects.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {r.projects.map((p) => <Badge key={p} tone="gray"><FolderKanban className="size-3" />{p}</Badge>)}
            </div>
          )}
        </>
      )}
      renderDrawer={(item, close, act) => <TimesheetDrawer item={item} onClose={close} onAct={act} />} />
  )
}

function AttendanceRequestInbox() {
  return (
    <Inbox<AttendanceRequest> kind="attendance" noun="attendance request" statuses={REQUEST_STATUSES} pendingStatus="Pending"
      url={LIST_URL.attendance} reviewUrl={(id) => `/api/attendance-requests/${id}/review`}
      submittedAt={(r) => r.createdAt} searchText={(r) => `${r.employee} ${r.department} ${r.type} ${r.reason} ${r.place ?? ''} ${r.task ?? ''}`}
      render={(r, pending) => (
        <>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <TypePill type={r.type} />
            <span className="inline-flex items-center gap-1 text-[13px]"><CalendarRange className="size-3.5 text-muted" />{fmtDate(r.date, 'EEE, dd MMM')}</span>
            <span className="inline-flex items-center gap-1 text-[13px] tabular"><Clock className="size-3.5 text-muted" />{requestDetail(r)}</span>
          </div>
          {r.type === 'OnDuty' && r.purpose && <p className="mt-1 text-xs text-muted">Purpose: {r.purpose}</p>}
          {r.type === 'LateSitting' && r.task && <p className="mt-1 text-xs text-muted">Task: {r.task}</p>}
          <p className="mt-1.5 line-clamp-2 text-[13px] text-muted" title={r.reason}>“{r.reason}”</p>
          {!pending && <Outcome status={r.status} by={r.approver} at={r.actionedAt} comment={r.approverComment} />}
        </>
      )} />
  )
}

function Outcome({ status, by, at, comment }: { status: string; by: string | null; at: string | null; comment: string | null }) {
  return (
    <div className="mt-2 text-xs">
      <div className="flex flex-wrap items-center gap-2 text-muted">
        <StatusBadge status={status} />
        {by && <span>by <span className="font-medium text-fg">{by}</span></span>}
        {at && <span>· {ago(at)}</span>}
      </div>
      {comment && <p className="mt-1.5 rounded-lg bg-surface-2 px-2.5 py-1.5 text-fg italic">"{comment}"</p>}
    </div>
  )
}

// ---------------- generic inbox ----------------
interface InboxProps<T extends Base> {
  kind: Kind
  noun: string
  statuses: { value: string; label: string }[]
  pendingStatus: string
  url: (status: string) => string
  reviewUrl: (id: number) => string
  submittedAt: (item: T) => string | null
  searchText: (item: T) => string
  render: (item: T, pending: boolean) => ReactNode
  /** Big number on the right of each row (days, hours…). */
  figure?: (item: T) => { value: string; unit: string; warn?: boolean }
  /** Side panel for the focused item (shown on wide screens). */
  renderDetail?: (item: T, pending: boolean, act: (mode: Mode) => void) => ReactNode
  rejectLabel?: string
  renderDrawer?: (item: T, close: () => void, act: (mode: Mode) => void) => ReactNode
}

function Inbox<T extends Base>(p: InboxProps<T>) {
  const qc = useQueryClient()
  const [status, setStatus] = useState(p.pendingStatus)
  const [search, setSearch] = useState('')
  const term = useDebounced(search, 200).trim().toLowerCase()
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [dialog, setDialog] = useState<{ mode: Mode; items: T[] } | null>(null)
  const [busy, setBusy] = useState(false)
  const [viewing, setViewing] = useState<T | null>(null)
  const [focusId, setFocusId] = useState<number | null>(null)
  const pending = status === p.pendingStatus

  const listKey: QueryKey = ['approvals', p.kind, status]
  const q = useQuery({ queryKey: listKey, queryFn: () => api.get<T[]>(p.url(status)) })

  const items = useMemo(() => (q.data ?? []).filter((i) => !term || p.searchText(i).toLowerCase().includes(term)), [q.data, term, p])
  const selIds = items.filter((i) => selected.has(i.id)).map((i) => i.id)
  const allSelected = items.length > 0 && selIds.length === items.length
  const focused = items.find((i) => i.id === focusId) ?? items[0] ?? null

  const toggle = (id: number) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(items.map((i) => i.id)))
  const changeStatus = (s: string) => { setStatus(s); setSelected(new Set()); setFocusId(null) }

  /** Optimistically drop items from the pending list and the tab badge. */
  const removeLocal = (ids: number[]) => {
    qc.setQueryData<T[]>(['approvals', p.kind, p.pendingStatus], (old) => old?.filter((x) => !ids.includes(x.id)))
    qc.setQueryData<ApprovalSummary>(['approvals', 'summary'], (s) => {
      if (!s) return s
      const cur = s[p.kind] ?? 0
      const left = Math.max(0, cur - ids.length)
      return { ...s, [p.kind]: left, total: Math.max(0, s.total - (cur - left)) }
    })
    setSelected((s) => { const n = new Set(s); ids.forEach((id) => n.delete(id)); return n })
  }
  const refreshAll = () => AFFECTED.forEach((k) => qc.invalidateQueries({ queryKey: k }))

  const run = async (mode: Mode, targets: T[], comment: string) => {
    const approve = mode === 'approve'
    const body = { approve, comment: comment || null }
    setDialog(null)
    if (viewing && targets.some((t) => t.id === viewing.id)) setViewing(null)
    await qc.cancelQueries({ queryKey: ['approvals', p.kind] })
    const verb = approve ? 'Approv' : 'Reject'

    if (targets.length === 1) {
      const t = targets[0]
      const snapshot = qc.getQueryData<T[]>(['approvals', p.kind, p.pendingStatus])
      const summarySnap = qc.getQueryData<ApprovalSummary>(['approvals', 'summary'])
      removeLocal([t.id])
      try {
        await api.post(p.reviewUrl(t.id), body)
        toast.success(`${verb}ed ${t.employee}'s ${p.noun}`)
      } catch (e) {
        qc.setQueryData(['approvals', p.kind, p.pendingStatus], snapshot)
        qc.setQueryData(['approvals', 'summary'], summarySnap)
        toast.error(e instanceof ApiError ? e.message : `Couldn't update the ${p.noun}.`)
      } finally {
        refreshAll()
      }
      return
    }

    // Bulk: sequential so the server's balance / state checks run in order.
    setBusy(true)
    const id = toast.loading(`${verb}ing 1 of ${targets.length}…`)
    const failed: { item: T; message: string }[] = []
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i]
      toast.loading(`${verb}ing ${i + 1} of ${targets.length}…`, { id })
      try {
        await api.post(p.reviewUrl(t.id), body)
        removeLocal([t.id])
      } catch (e) {
        failed.push({ item: t, message: e instanceof Error ? e.message : 'Failed' })
      }
    }
    const ok = targets.length - failed.length
    if (failed.length === 0) toast.success(`${verb}ed ${ok} ${p.noun}${ok === 1 ? '' : 's'}`, { id })
    else toast.error(`${verb}ed ${ok} of ${targets.length}. ${failed.length} failed.`, {
      id, description: failed.slice(0, 3).map((f) => `${f.item.employee}: ${f.message}`).join(' · '),
    })
    setBusy(false)
    refreshAll()
  }

  const act = (mode: Mode, list: T[]) => setDialog({ mode, items: list })
  const selItems = items.filter((i) => selected.has(i.id))
  const showDetail = !!p.renderDetail && !!focused && items.length > 0

  return (
    <div>
      {/* Toolbar */}
      <div className="flex flex-col gap-3 border-b border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div className="flex flex-wrap items-center gap-3">
          {pending && items.length > 0 && (
            <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-muted">
              <input type="checkbox" className="size-4 cursor-pointer rounded accent-brand-600" checked={allSelected} onChange={toggleAll}
                ref={(el) => { if (el) el.indeterminate = selIds.length > 0 && !allSelected }} aria-label="Select all" />
              Select all
            </label>
          )}
          <Segmented size="sm" value={status} onChange={changeStatus} options={p.statuses} />
        </div>
        <div className="w-full sm:w-60">
          <Input icon={<Search />} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search people…" aria-label="Search" className="h-9 rounded-xl" />
        </div>
      </div>

      {pending && selIds.length > 0 && (
        <div className="mx-4 mt-3 flex animate-fade-in flex-wrap items-center gap-2.5 rounded-2xl bg-gradient-to-r from-brand-50 to-gold-300/20 px-3.5 py-2.5 text-sm ring-1 ring-brand-100 sm:mx-5 dark:from-brand-500/10 dark:to-gold-400/5 dark:ring-brand-500/20">
          <CheckCheck className="size-4 text-brand-600" />
          <span><b className="text-brand-700 tabular dark:text-brand-300">{selIds.length} selected</b>
            {p.figure && p.kind === 'leave' && <span className="text-muted"> · {fmtDays(selItems.reduce((a, i) => a + Number(p.figure!(i).value), 0))} days of leave</span>}</span>
          <span className="flex-1" />
          <Button size="sm" variant="outline" disabled={busy} icon={<X className="size-3.5" />} onClick={() => act('reject', selItems)}>Reject</Button>
          <Button size="sm" variant="success" loading={busy} icon={<Check className="size-3.5" />} onClick={() => act('approve', selItems)}>Approve {selIds.length}</Button>
        </div>
      )}

      <div className={cn(showDetail && 'xl:grid xl:grid-cols-[minmax(0,1fr)_340px]')}>
        {/* List */}
        {q.isPending ? (
          <ul className="space-y-2 p-3">
            {Array.from({ length: 4 }, (_, i) => (
              <li key={i} className="flex gap-3 p-4"><Skeleton className="size-11 rounded-full" /><div className="flex-1 space-y-2"><Skeleton className="h-4 w-48" /><Skeleton className="h-4 w-80 max-w-full" /><Skeleton className="h-3 w-64 max-w-full" /></div></li>
            ))}
          </ul>
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        ) : items.length === 0 ? (
          term ? <EmptyState icon={<Search />} title="No matches" description={`Nothing matches "${search}".`} />
            : pending ? <EmptyState icon={<CheckCheck />} title="All caught up 🎉" description={`No ${p.noun}s are waiting for your approval.`} />
              : <EmptyState title={`No ${status === 'Rejected' && p.kind === 'timesheets' ? 'returned' : status.toLowerCase()} ${p.noun}s`} description="Decisions you and other approvers make will appear here." />
        ) : (
          <ul className="space-y-1.5 p-2.5 sm:p-3">
            {items.map((item) => {
              const checked = selected.has(item.id)
              const isFocus = showDetail && focused?.id === item.id
              const fig = p.figure?.(item)
              return (
                <li key={item.id} onClick={() => p.renderDetail && setFocusId(item.id)}
                  className={cn('group relative flex animate-fade-in flex-col gap-3 rounded-[18px] px-3.5 py-3.5 transition-all sm:flex-row sm:items-center sm:px-4',
                    p.renderDetail && 'cursor-pointer',
                    checked || isFocus ? 'bg-gradient-to-r from-brand-50 to-transparent ring-1 ring-brand-100 dark:from-brand-500/10 dark:ring-brand-500/20' : 'hover:bg-surface-2 hover:ring-1 hover:ring-border')}>
                  {(checked || isFocus) && <span className="absolute top-4 bottom-4 left-0 w-[3px] rounded-full bg-brand-600" />}
                  <div className="flex min-w-0 flex-1 gap-3.5">
                    {pending && (
                      <input type="checkbox" className="mt-3.5 size-4 shrink-0 cursor-pointer rounded accent-brand-600" checked={checked} onChange={() => toggle(item.id)}
                        onClick={(e) => e.stopPropagation()} aria-label={`Select ${item.employee}`} />
                    )}
                    <Link to={`/people/${item.employeeId}`} className="relative shrink-0" tabIndex={-1} aria-hidden onClick={(e) => e.stopPropagation()}>
                      <Avatar name={item.employee} id={item.employeeId} className="size-11 text-sm" />
                    </Link>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <Link to={`/people/${item.employeeId}`} onClick={(e) => e.stopPropagation()} className="font-display text-[15px] font-bold hover:text-brand-600 dark:hover:text-brand-300">{item.employee}</Link>
                        <span className="text-xs text-muted">{item.employeeCode} · {item.department}</span>
                        {p.submittedAt(item) && <span className="text-xs text-muted sm:ml-auto" title={fmtDate(p.submittedAt(item), 'dd MMM yyyy, hh:mm a')}>{ago(p.submittedAt(item))}</span>}
                      </div>
                      {p.render(item, pending)}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-3 pl-7 sm:pl-0" onClick={(e) => e.stopPropagation()}>
                    <div className={cn('flex items-center gap-2 transition-opacity', pending && 'sm:opacity-0 sm:group-hover:opacity-100', (checked || isFocus) && 'sm:opacity-100')}>
                      {p.renderDrawer && <Button size="sm" variant="ghost" icon={<Eye className="size-3.5" />} onClick={() => setViewing(item)}>View</Button>}
                      {pending && (
                        <>
                          <Button size="sm" variant="outline" icon={<X className="size-3.5" />} disabled={busy} onClick={() => act('reject', [item])} aria-label="Reject">
                            <span className="sr-only sm:not-sr-only">Reject</span>
                          </Button>
                          <Button size="sm" variant="success" icon={<Check className="size-3.5" />} disabled={busy} onClick={() => act('approve', [item])}>Approve</Button>
                        </>
                      )}
                    </div>
                    {fig && (
                      <div className="hidden w-14 text-right sm:block">
                        <div className={cn('font-display text-xl leading-none font-extrabold tabular', fig.warn && 'text-amber-600 dark:text-amber-400')}>{fig.value}</div>
                        <div className="mt-1 text-[11px] text-muted">{fig.unit}</div>
                      </div>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        )}

        {showDetail && focused && (
          <aside className="hidden border-l border-border p-5 xl:block">
            <div className="sticky top-24">{p.renderDetail!(focused, pending, (mode) => act(mode, [focused]))}</div>
          </aside>
        )}
      </div>

      {viewing && p.renderDrawer?.(viewing, () => setViewing(null), pending ? (mode) => act(mode, [viewing]) : () => undefined)}

      <ConfirmDialog open={!!dialog} onClose={() => setDialog(null)}
        tone={dialog?.mode === 'reject' ? 'danger' : 'success'}
        confirmLabel={dialog ? `${dialog.mode === 'approve' ? 'Approve' : 'Reject'}${dialog.items.length > 1 ? ` ${dialog.items.length}` : ''}` : 'Confirm'}
        title={dialog ? (dialog.items.length === 1
          ? `${dialog.mode === 'approve' ? 'Approve' : 'Reject'} ${dialog.items[0].employee}'s ${p.noun}?`
          : `${dialog.mode === 'approve' ? 'Approve' : 'Reject'} ${dialog.items.length} ${p.noun}s?`) : ''}
        description={dialog?.mode === 'reject' ? 'The employee will see your comment.' : 'The employee will be notified.'}
        commentLabel={dialog?.mode === 'reject' ? (p.rejectLabel ?? 'Reason for rejecting') : 'Comment (optional)'}
        commentRequired={dialog?.mode === 'reject'}
        onConfirm={(c) => dialog && run(dialog.mode, dialog.items, c)} />
    </div>
  )
}

// ---------------- timesheet drawer ----------------
function TimesheetDrawer({ item, onClose, onAct }: { item: TimesheetApproval; onClose: () => void; onAct: (mode: Mode) => void }) {
  const q = useQuery({ queryKey: ['approvals', 'timesheet', item.id], queryFn: () => api.get<TimesheetWeek>(`/api/timesheets/${item.id}`) })
  const ws = toDate(item.weekStart)!
  const days = Array.from({ length: 7 }, (_, i) => addDays(ws, i))
  const canAct = (q.data?.status ?? item.status) === 'Submitted'

  return (
    <Drawer open onClose={onClose} width="max-w-4xl" title={`${item.employee} · Timesheet`} description={`Week of ${weekLabel(item.weekStart)}`}
      footer={canAct ? <>
        <Button variant="outline" icon={<X className="size-4" />} onClick={() => onAct('reject')}>Return for changes</Button>
        <Button variant="success" icon={<Check className="size-4" />} onClick={() => onAct('approve')}>Approve</Button>
      </> : undefined}>
      {q.isPending ? (
        <div className="space-y-3"><Skeleton className="h-16" /><Skeleton className="h-64" /></div>
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Mini label="Total logged" value={`${fmtHours(q.data.total)}h`} />
            <Mini label="Attendance" value={minutesToHm(q.data.attendanceMinutes.reduce((a, b) => a + b, 0))} />
            <Mini label="Projects" value={new Set(q.data.rows.map((r) => r.projectId)).size} />
            <div className="rounded-xl bg-surface-2 px-3 py-2">
              <div className="text-[11px] text-muted">Status</div>
              <div className="mt-1"><StatusBadge status={q.data.status} label={q.data.status === 'Rejected' ? 'Returned' : undefined} /></div>
            </div>
          </div>

          {q.data.rows.length === 0 ? (
            <EmptyState icon={<FolderKanban />} title="No hours logged" description="This timesheet has no entries." />
          ) : (
            <div className="overflow-hidden rounded-xl border border-border">
              <Table>
                <thead>
                  <tr>
                    <Th className="min-w-48">Project / task</Th>
                    {days.map((d) => (
                      <Th key={d.toISOString()} className={cn('text-center', (d.getDay() === 0 || d.getDay() === 6) && 'opacity-60')}>
                        <div>{format(d, 'EEE')}</div><div className="font-normal normal-case tabular">{format(d, 'dd')}</div>
                      </Th>
                    ))}
                    <Th className="text-right">Total</Th>
                  </tr>
                </thead>
                <tbody>
                  {q.data.rows.map((r, i) => (
                    <tr key={`${r.projectId}-${i}`}>
                      <Td>
                        <div className="flex items-center gap-2">
                          <span className="size-2.5 shrink-0 rounded-full" style={{ background: r.color }} />
                          <span className="truncate font-medium">{r.project}</span>
                          <span className="text-xs text-muted">{r.projectCode}</span>
                        </div>
                        {r.task && <div className="mt-0.5 pl-4.5 text-xs text-muted">{r.task}</div>}
                      </Td>
                      {r.hours.map((h, j) => <Td key={j} className={cn('text-center tabular', !h && 'text-muted/50')}>{h ? fmtHours(h) : '–'}</Td>)}
                      <Td className="text-right font-semibold tabular">{fmtHours(r.total)}</Td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-surface-2">
                    <Td className="font-semibold">Daily total</Td>
                    {q.data.dailyTotals.map((h, j) => <Td key={j} className="text-center font-semibold tabular">{h ? fmtHours(h) : '–'}</Td>)}
                    <Td className="text-right font-semibold tabular">{fmtHours(q.data.total)}</Td>
                  </tr>
                  <tr>
                    <Td className="border-b-0 text-xs text-muted">Attendance</Td>
                    {q.data.attendanceMinutes.map((m, j) => {
                      const gap = m > 0 && Math.abs(q.data.dailyTotals[j] * 60 - m) > 90
                      return <Td key={j} className={cn('border-b-0 text-center text-xs tabular', gap ? 'font-medium text-amber-600 dark:text-amber-400' : 'text-muted')}>{m ? minutesToHm(m) : '–'}</Td>
                    })}
                    <Td className="border-b-0" />
                  </tr>
                </tfoot>
              </Table>
            </div>
          )}
          {q.data.reviewComment && (
            <p className="rounded-xl bg-surface-2 p-3 text-sm"><span className="text-muted">Review comment{q.data.reviewedBy ? ` by ${q.data.reviewedBy}` : ''}:</span> <span className="italic">"{q.data.reviewComment}"</span></p>
          )}
          <p className="text-xs text-muted">Attendance hours highlighted in amber differ from logged hours by more than 1.5h.</p>
        </div>
      )}
    </Drawer>
  )
}

function Mini({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded-xl bg-surface-2 px-3 py-2">
      <div className="text-[11px] text-muted">{label}</div>
      <div className="text-base font-semibold tabular">{value}</div>
    </div>
  )
}
