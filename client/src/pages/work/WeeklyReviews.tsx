import { useMemo, useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { addDays, format, startOfWeek } from 'date-fns'
import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip } from 'recharts'
import {
  CalendarCheck, CalendarPlus, CheckCircle2, ChevronLeft, ChevronRight, ClipboardCheck, Hourglass, MessagesSquare, Pencil, Search, Trash2, Users,
} from 'lucide-react'
import { api, qs, type ApiError } from '../../lib/api'
import { useAction } from '../../lib/queries'
import { useAuth } from '../../lib/auth'
import type { ReviewTrend, ReviewWeek, WeeklyReview, WeeklyReviewStatus } from '../../lib/types/work'
import { cn, fmtDate, isoDate, toDate } from '../../lib/utils'
import {
  Avatar, Button, Card, CardHeader, ConfirmDialog, EmptyState, ErrorState, Field, Input, Modal, PageHeader, Ring, Segmented, Skeleton, Stat, Table, Tabs, Td, Textarea, Th,
} from '../../components/ui'
import { ChartTip, ReviewStatusBadge, Stars } from './components'
import { useNow } from './shared'

type Tab = 'team' | 'mine'
const weekOf = (d: Date) => startOfWeek(d, { weekStartsOn: 1 })

export default function WeeklyReviews() {
  const { isManager } = useAuth()
  const [tab, setTab] = useState<Tab>(isManager ? 'team' : 'mine')
  return (
    <div className="space-y-6">
      <PageHeader icon={<MessagesSquare />} title="Weekly reviews"
        subtitle={isManager ? 'Schedule one-on-ones with your team, record what was discussed and track completion.' : 'Notes and feedback from your weekly one-on-ones.'} />
      {isManager && (
        <div className="card px-2 sm:px-3">
          <Tabs value={tab} onChange={setTab} tabs={[{ value: 'team', label: 'My team' }, { value: 'mine', label: 'My reviews' }]} />
        </div>
      )}
      {tab === 'team' && isManager ? <TeamReviews /> : <MyReviews />}
    </div>
  )
}

// ---------------- Manager view ----------------
function TeamReviews() {
  const { now } = useNow()
  const thisWeek = isoDate(weekOf(now))
  const [week, setWeek] = useState(() => weekOf(now))
  const ws = isoDate(week)
  const [search, setSearch] = useState('')
  const [show, setShow] = useState<'all' | 'pending' | 'none' | 'completed'>('all')
  const [editing, setEditing] = useState<{ review: WeeklyReview | null; employee: { id: number; name: string } } | null>(null)
  const [bulkOpen, setBulkOpen] = useState(false)

  const data = useQuery({ queryKey: ['work', 'reviews', 'week', ws], queryFn: () => api.get<ReviewWeek>(`/api/reviews/week${qs({ weekStart: ws })}`) })
  const trend = useQuery({ queryKey: ['work', 'reviews', 'trend'], queryFn: () => api.get<ReviewTrend[]>('/api/reviews/trend?weeks=8') })
  const isCurrent = ws === thisWeek

  const rows = useMemo(() => {
    const s = search.trim().toLowerCase()
    return (data.data?.rows ?? []).filter((r) => {
      if (s && !`${r.employee.name} ${r.employee.designation} ${r.employee.department}`.toLowerCase().includes(s)) return false
      if (show === 'pending') return r.review?.status === 'Pending'
      if (show === 'completed') return r.review?.status === 'Completed'
      if (show === 'none') return !r.review
      return true
    }).sort((a, b) => Number(b.employee.direct) - Number(a.employee.direct))
  }, [data.data, search, show])

  const d = data.data
  const pct = d && d.scheduled > 0 ? Math.round((d.completed / d.scheduled) * 100) : 0

  return (
    <div className="space-y-6">
      <div className="card flex flex-wrap items-center justify-between gap-3 p-3">
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" aria-label="Previous week" onClick={() => setWeek(addDays(week, -7))}><ChevronLeft className="size-4" /></Button>
          <div className="min-w-48 text-center">
            <div className="text-sm font-semibold">{format(week, 'dd MMM')} – {format(addDays(week, 6), 'dd MMM yyyy')}</div>
            <div className="text-xs text-muted">{isCurrent ? 'This week' : `Week ${format(week, 'I')}`}</div>
          </div>
          <Button variant="ghost" size="icon" aria-label="Next week" onClick={() => setWeek(addDays(week, 7))}><ChevronRight className="size-4" /></Button>
          {!isCurrent && <Button variant="ghost" size="sm" onClick={() => setWeek(weekOf(new Date()))}>Today</Button>}
        </div>
        <Button icon={<CalendarPlus className="size-4" />} onClick={() => setBulkOpen(true)}>Schedule for direct reports</Button>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="grid grid-cols-2 gap-4 lg:col-span-2">
          {!d ? Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-[86px] rounded-3xl" />) : <>
            <Stat label="Team members" value={d.teamSize} icon={<Users />} tone="brand" />
            <Stat label="Scheduled" value={d.scheduled} icon={<CalendarCheck />} tone="blue" hint={`${d.teamSize - d.scheduled} without a review`} onClick={() => setShow('none')} />
            <Stat label="Completed" value={d.completed} icon={<CheckCircle2 />} tone="green" onClick={() => setShow('completed')} />
            <Stat label="Pending" value={d.scheduled - d.completed} icon={<Hourglass />} tone="amber" onClick={() => setShow('pending')} />
          </>}
        </div>
        <Card className="flex items-center gap-5 p-5">
          <Ring value={pct} size={96} stroke={9} color={pct >= 80 ? '#10b981' : pct >= 50 ? '#f59e0b' : 'var(--color-brand-500)'}>
            <div><div className="font-display text-2xl font-extrabold tabular">{pct}%</div><div className="text-[10px] text-muted">complete</div></div>
          </Ring>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold">Completion by week</div>
            <div className="mt-1 h-20">
              {trend.data && (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={trend.data} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
                    <Tooltip cursor={{ fill: 'var(--color-surface-2)' }} content={(p) => {
                      const r = p.active ? (p.payload?.[0]?.payload as ReviewTrend | undefined) : undefined
                      return r ? <ChartTip title={`Week of ${fmtDate(r.week, 'dd MMM')}`} rows={[{ name: 'Completed', value: `${r.completed}/${r.total}` }, { name: 'Completion', value: `${r.pct}%` },
                        ...(r.avgRating ? [{ name: 'Avg rating', value: r.avgRating }] : [])]} /> : null
                    }} />
                    <Bar dataKey="pct" radius={[3, 3, 0, 0]} maxBarSize={18}>
                      {trend.data.map((r) => <Cell key={r.week} fill={r.week === ws ? 'var(--color-brand-500)' : 'var(--color-brand-200)'} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>
        </Card>
      </div>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
          <Segmented size="sm" value={show} onChange={setShow} options={[{ value: 'all', label: 'All' }, { value: 'none', label: 'Not scheduled' }, { value: 'pending', label: 'Pending' }, { value: 'completed', label: 'Completed' }]} />
          <div className="w-full sm:w-64"><Input icon={<Search />} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search team…" /></div>
        </div>
        {data.isLoading ? <div className="space-y-2 p-4">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-12" />)}</div>
          : data.error ? <ErrorState error={data.error} onRetry={data.refetch} />
          : rows.length === 0 ? <EmptyState icon={<Users />} title={d?.teamSize ? 'Nobody matches' : 'No team members'} description={d?.teamSize ? 'Try another filter.' : 'People who report to you will appear here.'} />
          : (
            <Table>
              <thead><tr><Th>Team member</Th><Th>Scheduled</Th><Th>Status</Th><Th>Rating</Th><Th>Points discussed</Th><Th className="text-right">Action</Th></tr></thead>
              <tbody>
                {rows.map(({ employee: e, review: r }) => (
                  <tr key={e.id} className="hover:bg-brand-50/30 dark:hover:bg-white/[0.02]">
                    <Td>
                      <div className="flex items-center gap-2.5">
                        <Avatar name={e.name} id={e.id} size="sm" />
                        <div className="min-w-0"><div className="truncate font-medium">{e.name}</div><div className="truncate text-xs text-muted">{e.designation}{!e.direct && ' · indirect'}</div></div>
                      </div>
                    </Td>
                    <Td>{r ? fmtDate(r.scheduledDate, 'EEE, dd MMM') : <span className="text-xs text-muted">—</span>}</Td>
                    <Td>{r ? <ReviewStatusBadge s={r.status} /> : <span className="text-xs text-muted">Not scheduled</span>}</Td>
                    <Td>{r?.rating ? <Stars value={r.rating} size="sm" /> : <span className="text-xs text-muted">—</span>}</Td>
                    <Td className="max-w-72"><span className="line-clamp-1 text-xs text-muted">{r?.points ?? ''}</span></Td>
                    <Td className="text-right">
                      {r ? <Button size="sm" variant={r.status === 'Pending' ? 'primary' : 'secondary'} icon={r.status === 'Pending' ? <ClipboardCheck className="size-3.5" /> : <Pencil className="size-3.5" />}
                        onClick={() => setEditing({ review: r, employee: { id: e.id, name: e.name } })}>{r.status === 'Pending' ? 'Record' : 'View'}</Button>
                        : <Button size="sm" variant="outline" icon={<CalendarPlus className="size-3.5" />} onClick={() => setEditing({ review: null, employee: { id: e.id, name: e.name } })}>Schedule</Button>}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
      </Card>

      <ReviewModal state={editing} weekStart={week} onClose={() => setEditing(null)} />
      <BulkSchedule open={bulkOpen} weekStart={week} onClose={() => setBulkOpen(false)} />
    </div>
  )
}

type ReviewTarget = { review: WeeklyReview | null; employee: { id: number; name: string } }

/** Mounted only while a row is being edited, so each opening starts from that row's data. */
function ReviewModal({ state, weekStart, onClose }: { state: ReviewTarget | null; weekStart: Date; onClose: () => void }) {
  return state ? <ReviewForm key={`${state.employee.id}-${state.review?.id ?? 'new'}`} state={state} weekStart={weekStart} onClose={onClose} /> : null
}

function ReviewForm({ state, weekStart, onClose }: { state: ReviewTarget; weekStart: Date; onClose: () => void }) {
  const r = state.review
  const { now } = useNow()
  const [f, setF] = useState(() => {
    const def = now >= weekStart && now < addDays(weekStart, 7) ? now : addDays(weekStart, 4)
    return r ? { scheduledDate: r.scheduledDate, points: r.points ?? '', remarks: r.remarks ?? '', status: r.status, rating: r.rating ?? 0 }
      : { scheduledDate: isoDate(def), points: '', remarks: '', status: 'Pending' as WeeklyReviewStatus, rating: 0 }
  })
  const [err, setErr] = useState<ApiError | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const inv = [['work', 'reviews']]
  const save = useAction((status: WeeklyReviewStatus) => r
    ? api.put(`/api/reviews/${r.id}`, { scheduledDate: f.scheduledDate, points: f.points || null, remarks: f.remarks || null, status, rating: f.rating || null })
    : api.post('/api/reviews', { employeeId: state.employee.id, scheduledDate: f.scheduledDate, points: f.points || null }), {
    success: r ? 'Review saved' : 'Review scheduled', invalidate: inv, silentError: true, onSuccess: onClose,
  })
  const del = useAction(() => api.del(`/api/reviews/${r!.id}`), { success: 'Review removed', invalidate: inv, onSuccess: () => { setConfirmDelete(false); onClose() } })
  const submit = (e: FormEvent) => { e.preventDefault(); setErr(null); save.mutate(f.status, { onError: setErr }) }
  return (
    <Modal open onClose={onClose} size="lg" title={r ? `Weekly review — ${state.employee.name}` : `Schedule review — ${state.employee.name}`}
      description={r ? `Week of ${fmtDate(r.weekStart, 'dd MMM yyyy')}` : 'The team member is notified of the date.'}
      footer={<div className="flex w-full items-center justify-between">
        {r ? <Button variant="ghost" icon={<Trash2 className="size-4 text-rose-500" />} onClick={() => setConfirmDelete(true)}>Remove</Button> : <span />}
        <div className="flex gap-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          {r && f.status === 'Pending' && <Button variant="success" loading={save.isPending} onClick={() => { setErr(null); save.mutate('Completed', { onError: setErr }) }}>Save &amp; complete</Button>}
          <Button type="submit" form="review-form" loading={save.isPending}>{r ? 'Save' : 'Schedule'}</Button>
        </div>
      </div>}>
      <form id="review-form" onSubmit={submit} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Scheduled date" required error={err?.field('scheduledDate') ?? err?.field('employeeId')}>
            <Input type="date" value={f.scheduledDate} onChange={(e) => setF({ ...f, scheduledDate: e.target.value })} />
          </Field>
          {r && (
            <Field label="Status">
              <Segmented value={f.status} onChange={(status) => setF({ ...f, status })} options={[{ value: 'Pending', label: 'Pending' }, { value: 'Completed', label: 'Completed' }]} />
            </Field>
          )}
        </div>
        <Field label={r ? 'Points discussed' : 'Agenda (optional)'} error={err?.field('points')}>
          <Textarea value={f.points} onChange={(e) => setF({ ...f, points: e.target.value })} rows={4} maxLength={4000} placeholder="Progress, blockers, goals, feedback…" />
        </Field>
        {r && <>
          <Field label="Remarks" hint="Visible to the team member."><Textarea value={f.remarks} onChange={(e) => setF({ ...f, remarks: e.target.value })} rows={3} maxLength={4000} /></Field>
          <Field label="Rating (optional)" error={err?.field('rating')}>
            <div className="flex items-center gap-3"><Stars value={f.rating} onChange={(rating) => setF({ ...f, rating })} size="lg" />
              {f.rating > 0 && <button type="button" className="cursor-pointer text-xs text-muted hover:text-fg" onClick={() => setF({ ...f, rating: 0 })}>Clear</button>}</div>
          </Field>
        </>}
        {err && !['scheduledDate', 'employeeId', 'points', 'rating'].some((k) => err.field(k)) && <p className="text-sm text-rose-600">{err.message}</p>}
      </form>
      <ConfirmDialog open={confirmDelete} onClose={() => setConfirmDelete(false)} onConfirm={() => del.mutate()} loading={del.isPending} tone="danger" title="Remove this review?" confirmLabel="Remove" />
    </Modal>
  )
}

function BulkSchedule(props: { open: boolean; weekStart: Date; onClose: () => void }) {
  return props.open ? <BulkScheduleForm weekStart={props.weekStart} onClose={props.onClose} /> : null
}

function BulkScheduleForm({ weekStart, onClose }: { weekStart: Date; onClose: () => void }) {
  const [date, setDate] = useState(() => isoDate(addDays(weekStart, 4)))
  const go = useAction(() => api.post<{ scheduled: number }>(`/api/reviews/bulk${qs({ scheduledDate: date })}`), {
    success: (r) => (r.scheduled ? `Scheduled ${r.scheduled} review(s)` : 'Everyone already has a review that week'), invalidate: [['work', 'reviews']], onSuccess: onClose,
  })
  return (
    <Modal open onClose={onClose} size="sm" title="Schedule for direct reports" description="Creates a pending review for each direct report without one in that week."
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={go.isPending} disabled={!date} onClick={() => go.mutate()}>Schedule</Button></>}>
      <Field label="Review date"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
    </Modal>
  )
}

// ---------------- Employee view ----------------
function MyReviews() {
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['work', 'reviews', 'mine'], queryFn: () => api.get<WeeklyReview[]>('/api/reviews/mine') })
  const items = data ?? []
  const completed = items.filter((r) => r.status === 'Completed')
  const rated = completed.filter((r) => r.rating)
  const avg = rated.length ? rated.reduce((s, r) => s + (r.rating ?? 0), 0) / rated.length : null
  const upcoming = items.filter((r) => r.status === 'Pending').sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate))[0]

  if (isLoading) return <div className="space-y-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-28 rounded-3xl" />)}</div>
  if (error) return <Card><ErrorState error={error} onRetry={refetch} /></Card>
  if (!items.length) return <Card><EmptyState icon={<MessagesSquare />} title="No reviews yet" description="When your manager schedules a weekly review, it will show up here." /></Card>

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Stat label="Reviews completed" value={completed.length} icon={<CheckCircle2 />} tone="green" />
        <Stat label="Average rating" value={avg ? `${avg.toFixed(1)} / 5` : '—'} icon={<ClipboardCheck />} tone="amber" hint={`${rated.length} rated`} />
        <Stat label="Next review" value={upcoming ? fmtDate(upcoming.scheduledDate, 'dd MMM') : '—'} icon={<CalendarCheck />} tone="blue" hint={upcoming ? `with ${upcoming.reviewer}` : 'Nothing scheduled'} />
      </div>
      <Card>
        <CardHeader title="Review history" subtitle="Read-only — talk to your manager to change anything" icon={<MessagesSquare className="size-4" />} />
        <ol className="space-y-3 px-5 pb-5">
          {items.map((r) => {
            const sched = toDate(r.scheduledDate)
            return (
              <li key={r.id} className={cn('rounded-2xl border p-4', r.status === 'Pending' ? 'border-amber-200 bg-amber-50/40 dark:border-amber-500/20 dark:bg-amber-500/[0.04]' : 'border-border')}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <div className="grid size-11 place-items-center rounded-xl bg-surface-2 text-center ring-1 ring-border">
                      <div><div className="text-[10px] text-muted uppercase">{sched ? format(sched, 'MMM') : ''}</div><div className="font-display text-base leading-none font-extrabold">{sched ? format(sched, 'dd') : ''}</div></div>
                    </div>
                    <div><div className="text-sm font-semibold">Week of {fmtDate(r.weekStart, 'dd MMM yyyy')}</div><div className="text-xs text-muted">with {r.reviewer}</div></div>
                  </div>
                  <div className="flex items-center gap-2">{r.rating && <Stars value={r.rating} size="sm" />}<ReviewStatusBadge s={r.status} /></div>
                </div>
                {(r.points || r.remarks) && (
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    {r.points && <div><div className="text-[11px] font-semibold tracking-wide text-muted uppercase">Discussed</div><p className="mt-1 text-sm whitespace-pre-wrap">{r.points}</p></div>}
                    {r.remarks && <div><div className="text-[11px] font-semibold tracking-wide text-muted uppercase">Remarks</div><p className="mt-1 text-sm whitespace-pre-wrap">{r.remarks}</p></div>}
                  </div>
                )}
              </li>
            )
          })}
        </ol>
      </Card>
    </div>
  )
}
