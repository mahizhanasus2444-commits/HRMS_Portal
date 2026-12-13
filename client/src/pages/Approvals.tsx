import { useMemo, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query'
import { toast } from 'sonner'
import { addDays, differenceInCalendarDays, format } from 'date-fns'
import { CalendarRange, Check, CheckCheck, Clock, Eye, FolderKanban, Search, X } from 'lucide-react'
import { api, ApiError } from '../lib/api'
import { useApprovalSummary } from '../lib/queries'
import type { ApprovalSummary as BaseSummary, LeaveRequest, PermissionRequest, TimesheetApproval, TimesheetWeek } from '../lib/types'
import type { AttendanceRequest } from '../lib/types/attendance-ops'
import { TypePill } from './attendance-ops/components'
import { requestDetail } from './attendance-ops/meta'
import { ago, cn, fmtClock, fmtDate, isoDate, minutesToHm, toDate } from '../lib/utils'
import {
  Avatar, Badge, Button, Card, ConfirmDialog, Drawer, EmptyState, ErrorState, Input, PageHeader, Segmented, Skeleton, StatusBadge, Table, Tabs, Td, Th,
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

// ---------------- page ----------------
export default function Approvals() {
  const [params, setParams] = useSearchParams()
  const raw = params.get('tab') as Kind | null
  const tab: Kind = raw && KINDS.includes(raw) ? raw : 'leave'
  const summary = useApprovalSummary(true)
  const setTab = (t: Kind) => setParams((p) => { const n = new URLSearchParams(p); n.set('tab', t); return n }, { replace: true })
  const total = summary.data?.total ?? 0

  return (
    <div className="space-y-6">
      <PageHeader title="Approvals"
        subtitle={summary.isPending ? 'Loading your inbox…' : total > 0 ? `${total} item${total === 1 ? '' : 's'} waiting for your decision` : "You're all caught up."} />
      <Card>
        <div className="px-2 sm:px-3">
          <Tabs value={tab} onChange={setTab} tabs={[
            { value: 'leave', label: 'Leave', count: summary.data?.leave },
            { value: 'permissions', label: 'Permissions', count: summary.data?.permissions },
            { value: 'timesheets', label: 'Timesheets', count: summary.data?.timesheets },
            { value: 'attendance', label: 'Attendance requests', count: (summary.data as ApprovalSummary | undefined)?.attendance },
          ]} />
        </div>
        {tab === 'leave' && <LeaveInbox key="leave" />}
        {tab === 'permissions' && <PermissionInbox key="permissions" />}
        {tab === 'timesheets' && <TimesheetInbox key="timesheets" />}
        {tab === 'attendance' && <AttendanceRequestInbox key="attendance" />}
      </Card>
    </div>
  )
}

// ---------------- per-kind configuration ----------------
const REQUEST_STATUSES = [{ value: 'Pending', label: 'Pending' }, { value: 'Approved', label: 'Approved' }, { value: 'Rejected', label: 'Rejected' }]

function useToday() { const [d] = useState(() => isoDate(new Date())); return d }

function LeaveInbox() {
  const today = useToday()
  return (
    <Inbox<LeaveRequest> kind="leave" noun="leave request" statuses={REQUEST_STATUSES} pendingStatus="Pending"
      url={(s) => `/api/leave/approvals?status=${s}`} reviewUrl={(id) => `/api/leave/requests/${id}/review`}
      submittedAt={(r) => r.createdAt} searchText={(r) => `${r.employee} ${r.department} ${r.leaveType} ${r.reason}`}
      render={(r, pending) => {
        const startsIn = differenceInCalendarDays(toDate(r.fromDate)!, toDate(today)!)
        return (
          <>
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium"
                style={{ background: `color-mix(in srgb, ${r.color} 16%, transparent)` }}>
                <span className="size-1.5 rounded-full" style={{ background: r.color }} />{r.leaveType}
              </span>
              <span className="inline-flex items-center gap-1 text-sm"><CalendarRange className="size-3.5 text-muted" />{dateRangeLabel(r.fromDate, r.toDate)}</span>
              <span className="text-sm font-semibold tabular">{fmtDays(r.days)} {r.days === 1 ? 'day' : 'days'}</span>
              {r.halfDay !== 'None' && <Badge tone="violet">{halfLabel(r.halfDay)}</Badge>}
              {pending && startsIn <= 2 && <Badge tone={startsIn < 0 ? 'red' : 'amber'}>{startsIn < 0 ? 'Already started' : startsIn === 0 ? 'Starts today' : startsIn === 1 ? 'Starts tomorrow' : 'Starts in 2 days'}</Badge>}
            </div>
            <p className="mt-1.5 line-clamp-2 text-sm text-muted" title={r.reason}>{r.reason}</p>
            {!pending && <Outcome status={r.status} by={r.approver} at={r.actionedAt} comment={r.approverComment} />}
          </>
        )
      }} />
  )
}

function PermissionInbox() {
  return (
    <Inbox<PermissionRequest> kind="permissions" noun="permission" statuses={REQUEST_STATUSES} pendingStatus="Pending"
      url={(s) => `/api/permissions/approvals?status=${s}`} reviewUrl={(id) => `/api/permissions/${id}/review`}
      submittedAt={(r) => r.createdAt} searchText={(r) => `${r.employee} ${r.department} ${r.type} ${r.reason}`}
      render={(r, pending) => (
        <>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 text-sm"><CalendarRange className="size-3.5 text-muted" />{fmtDate(r.date, 'EEE, dd MMM')}</span>
            <span className="inline-flex items-center gap-1 text-sm tabular"><Clock className="size-3.5 text-muted" />{fmtClock(r.fromTime)} – {fmtClock(r.toTime)}</span>
            <span className="text-sm font-semibold tabular">{minutesToHm(r.minutes)}</span>
            <Badge tone={r.type === 'Official' ? 'blue' : 'gray'}>{permType(r.type)}</Badge>
          </div>
          <p className="mt-1.5 line-clamp-2 text-sm text-muted" title={r.reason}>{r.reason}</p>
          {!pending && <Outcome status={r.status} by={r.approver} at={r.actionedAt} comment={r.approverComment} />}
        </>
      )} />
  )
}

function TimesheetInbox() {
  return (
    <Inbox<TimesheetApproval> kind="timesheets" noun="timesheet" pendingStatus="Submitted"
      statuses={[{ value: 'Submitted', label: 'Submitted' }, { value: 'Approved', label: 'Approved' }, { value: 'Rejected', label: 'Returned' }]}
      url={(s) => `/api/timesheets/approvals?status=${s}`} reviewUrl={(id) => `/api/timesheets/${id}/review`}
      submittedAt={(r) => r.submittedAt} searchText={(r) => `${r.employee} ${r.department} ${r.projects.join(' ')}`}
      rejectLabel="What needs fixing?"
      render={(r, pending) => (
        <>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 text-sm"><CalendarRange className="size-3.5 text-muted" />Week of {weekLabel(r.weekStart)}</span>
            <span className={cn('text-sm font-semibold tabular', r.total < 40 && 'text-amber-600 dark:text-amber-400')} title={r.total < 40 ? 'Below a 40-hour week' : undefined}>
              {fmtHours(r.total)}h logged
            </span>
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
      url={(s) => `/api/attendance-requests/approvals?status=${s}`} reviewUrl={(id) => `/api/attendance-requests/${id}/review`}
      submittedAt={(r) => r.createdAt} searchText={(r) => `${r.employee} ${r.department} ${r.type} ${r.reason} ${r.place ?? ''} ${r.task ?? ''}`}
      render={(r, pending) => (
        <>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <TypePill type={r.type} />
            <span className="inline-flex items-center gap-1 text-sm"><CalendarRange className="size-3.5 text-muted" />{fmtDate(r.date, 'EEE, dd MMM')}</span>
            <span className="inline-flex items-center gap-1 text-sm tabular"><Clock className="size-3.5 text-muted" />{requestDetail(r)}</span>
          </div>
          {r.type === 'OnDuty' && r.purpose && <p className="mt-1 text-xs text-muted">Purpose: {r.purpose}</p>}
          {r.type === 'LateSitting' && r.task && <p className="mt-1 text-xs text-muted">Task: {r.task}</p>}
          <p className="mt-1.5 line-clamp-2 text-sm text-muted" title={r.reason}>{r.reason}</p>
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
  const pending = status === p.pendingStatus

  const listKey: QueryKey = ['approvals', p.kind, status]
  const q = useQuery({ queryKey: listKey, queryFn: () => api.get<T[]>(p.url(status)) })

  const items = useMemo(() => (q.data ?? []).filter((i) => !term || p.searchText(i).toLowerCase().includes(term)), [q.data, term, p])
  const selIds = items.filter((i) => selected.has(i.id)).map((i) => i.id)
  const allSelected = items.length > 0 && selIds.length === items.length

  const toggle = (id: number) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(items.map((i) => i.id)))
  const changeStatus = (s: string) => { setStatus(s); setSelected(new Set()) }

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

  return (
    <div>
      {/* Toolbar */}
      <div className="flex flex-col gap-3 border-b border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div className="flex flex-wrap items-center gap-3">
          {pending && items.length > 0 && (
            <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-muted">
              <input type="checkbox" className="size-4 cursor-pointer accent-brand-600" checked={allSelected} onChange={toggleAll}
                ref={(el) => { if (el) el.indeterminate = selIds.length > 0 && !allSelected }} aria-label="Select all" />
              {selIds.length > 0 ? <span className="font-medium text-fg tabular">{selIds.length} selected</span> : 'Select all'}
            </label>
          )}
          <Segmented size="sm" value={status} onChange={changeStatus} options={p.statuses} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {pending && selIds.length > 0 && (
            <>
              <Button size="sm" variant="outline" disabled={busy} icon={<X className="size-3.5" />} onClick={() => act('reject', selItems)}>Reject</Button>
              <Button size="sm" variant="success" loading={busy} icon={<CheckCheck className="size-3.5" />} onClick={() => act('approve', selItems)}>
                Approve selected ({selIds.length})
              </Button>
            </>
          )}
          <div className="w-full sm:w-56">
            <Input icon={<Search />} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search people…" aria-label="Search" className="h-8" />
          </div>
        </div>
      </div>

      {/* List */}
      {q.isPending ? (
        <ul className="divide-y divide-border">
          {Array.from({ length: 4 }, (_, i) => (
            <li key={i} className="flex gap-3 p-5"><Skeleton className="size-10 rounded-full" /><div className="flex-1 space-y-2"><Skeleton className="h-4 w-48" /><Skeleton className="h-4 w-80 max-w-full" /><Skeleton className="h-3 w-64 max-w-full" /></div></li>
          ))}
        </ul>
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : items.length === 0 ? (
        term ? <EmptyState icon={<Search />} title="No matches" description={`Nothing matches "${search}".`} />
          : pending ? <EmptyState icon={<CheckCheck />} title="All caught up 🎉" description={`No ${p.noun}s are waiting for your approval.`} />
            : <EmptyState title={`No ${status === 'Rejected' && p.kind === 'timesheets' ? 'returned' : status.toLowerCase()} ${p.noun}s`} description="Decisions you and other approvers make will appear here." />
      ) : (
        <ul className="divide-y divide-border">
          {items.map((item) => {
            const checked = selected.has(item.id)
            return (
              <li key={item.id} className={cn('flex animate-fade-in flex-col gap-3 px-4 py-4 transition-colors sm:flex-row sm:items-start sm:px-5', checked ? 'bg-brand-50/50 dark:bg-brand-500/5' : 'hover:bg-surface-2')}>
                <div className="flex min-w-0 flex-1 gap-3">
                  {pending && (
                    <input type="checkbox" className="mt-3 size-4 shrink-0 cursor-pointer accent-brand-600" checked={checked} onChange={() => toggle(item.id)}
                      aria-label={`Select ${item.employee}`} />
                  )}
                  <Link to={`/people/${item.employeeId}`} className="shrink-0" tabIndex={-1} aria-hidden><Avatar name={item.employee} id={item.employeeId} /></Link>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <Link to={`/people/${item.employeeId}`} className="text-sm font-semibold hover:text-brand-600 hover:underline dark:hover:text-brand-300">{item.employee}</Link>
                      <span className="text-xs text-muted">{item.employeeCode} · {item.department}</span>
                      {p.submittedAt(item) && <span className="text-xs text-muted sm:ml-auto" title={fmtDate(p.submittedAt(item), 'dd MMM yyyy, hh:mm a')}>submitted {ago(p.submittedAt(item))}</span>}
                    </div>
                    {p.render(item, pending)}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2 pl-7 sm:pl-0">
                  {p.renderDrawer && <Button size="sm" variant="ghost" icon={<Eye className="size-3.5" />} onClick={() => setViewing(item)}>View</Button>}
                  {pending && (
                    <>
                      <Button size="sm" variant="outline" icon={<X className="size-3.5" />} disabled={busy} onClick={() => act('reject', [item])}>Reject</Button>
                      <Button size="sm" variant="success" icon={<Check className="size-3.5" />} disabled={busy} onClick={() => act('approve', [item])}>Approve</Button>
                    </>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}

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
