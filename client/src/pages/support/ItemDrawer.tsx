import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  AlarmClock, CalendarClock, CheckCircle2, ClipboardList, Clock3, Code2, FlaskConical, GitBranch, Hourglass, MessageSquare, Pencil, Rocket,
  Send, Timer, Trash2, UserRound,
} from 'lucide-react'
import { api } from '../../lib/api'
import { useAction } from '../../lib/queries'
import { useAuth } from '../../lib/auth'
import {
  STATUSES, TRACK_STATUSES, type SupportItemDetail, type SupportItemResponse, type SupportStatus, type SupportTrackStatus, type TrackKey,
} from '../../lib/types/support'
import { ago, cn, fmtDate, fmtTime, isoDate } from '../../lib/utils'
import {
  Avatar, Badge, Button, Drawer, EmptyState, ErrorState, Field, Input, Select, Skeleton, Tabs, Textarea,
} from '../../components/ui'
import { FeedbackFaces, LevelChip, Meta, PriorityBadge, ProductTag, StatusPill } from './components'
import { hours, label, trackTone } from './helpers'
import { ItemFormModal } from './ItemForm'

type Tab = 'timeline' | 'comments' | 'hours' | 'releases'

export function SupportItemDrawer({ id, onClose }: { id: number; onClose: () => void }) {
  const q = useQuery({ queryKey: ['support', 'item', id], queryFn: () => api.get<SupportItemResponse>(`/api/support/items/${id}`) })
  const [tab, setTab] = useState<Tab>('timeline')
  const [editing, setEditing] = useState(false)
  const data = q.data
  const it = data?.item

  return (
    <Drawer open onClose={onClose} width="max-w-3xl"
      title={it ? <span className="flex items-center gap-2"><span className="font-mono text-brand-600 dark:text-brand-300">{it.ref}</span><StatusPill status={it.status} /></span> : 'Loading…'}
      description={it ? <span className="flex flex-wrap items-center gap-2"><PriorityBadge priority={it.priority} /><LevelChip level={it.level} /><ProductTag name={it.product} color={it.productColor} code={it.product} /></span> : undefined}
      footer={it && data?.canEdit ? <Button variant="secondary" icon={<Pencil className="size-4" />} onClick={() => setEditing(true)}>Edit item</Button> : undefined}>
      {q.isPending ? (
        <div className="space-y-4"><Skeleton className="h-8 w-2/3" /><Skeleton className="h-24" /><Skeleton className="h-40" /></div>
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : it && data ? (
        <div className="space-y-6">
          <div>
            <h3 className="font-display text-xl leading-snug font-bold">{it.subject}</h3>
            {it.details && <p className="mt-2 text-sm whitespace-pre-line text-muted">{it.details}</p>}
            {it.tags && <div className="mt-2 flex flex-wrap gap-1">{it.tags.split(',').map((t) => <Badge key={t} tone="brand">#{t}</Badge>)}</div>}
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Kpi icon={<CalendarClock />} label="Received" value={fmtDate(it.receivedAt, 'dd MMM, HH:mm')} sub={ago(it.receivedAt)} />
            <Kpi icon={<AlarmClock />} label="Target" value={it.targetDate ? fmtDate(it.targetDate, 'dd MMM') : 'No target'} sub={it.overdue ? 'Overdue' : undefined} danger={it.overdue} />
            <Kpi icon={<Timer />} label="TAT" value={hours(it.tatMinutes)} sub={it.tatMinutes != null ? `Client TAT ${hours(Math.max(0, it.tatMinutes - it.clientWaitMinutes))}` : 'Still open'} />
            <Kpi icon={<Clock3 />} label="Hours logged" value={`${data.totalHours}h`} sub={`${data.worklogs.length} entries`} />
          </div>

          {data.canEdit && <StatusChanger id={it.id} status={it.status} />}

          <div className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-2xl border border-border bg-surface-2/40 p-4 sm:grid-cols-3">
            <Meta label="Responsible">{it.assignee ?? 'Unassigned'}</Meta>
            <Meta label="Team">{label(it.team)}</Meta>
            <Meta label="Channel">{label(it.channel)}</Meta>
            <Meta label="Customer contact">{it.contactName}</Meta>
            <Meta label="Category">{label(it.category)}{it.subCategory ? ` · ${it.subCategory}` : ''}</Meta>
            <Meta label="Logged by">{it.createdBy}</Meta>
            <Meta label="Beta">{it.betaAt ? fmtDate(it.betaAt, 'dd MMM, HH:mm') : '—'}</Meta>
            <Meta label="Live">{it.liveAt ? fmtDate(it.liveAt, 'dd MMM, HH:mm') : '—'}</Meta>
            <Meta label="Completed">{it.completedAt ? fmtDate(it.completedAt, 'dd MMM, HH:mm') : '—'}</Meta>
            <Meta label="Version">{it.versionNo ?? '—'}</Meta>
            <Meta label="Client wait">{it.clientWaitMinutes ? hours(it.clientWaitMinutes) : '—'}</Meta>
            <Meta label="Updated">{ago(it.updatedAt)}</Meta>
          </div>

          <div>
            <h4 className="mb-2 text-sm font-semibold">Work tracks</h4>
            <div className="grid gap-3 sm:grid-cols-3">
              <TrackCard item={it} track="ba" title="BA" icon={<ClipboardList />} canEdit={data.canEdit} />
              <TrackCard item={it} track="dev" title="Developer" icon={<Code2 />} canEdit={data.canEdit} />
              <TrackCard item={it} track="qa" title="QA" icon={<FlaskConical />} canEdit={data.canEdit} />
            </div>
          </div>

          {(it.status === 'Completed' || it.status === 'Closed' || it.feedbackRating) && <FeedbackBox item={it} canEdit={data.canEdit} />}

          <div>
            <Tabs value={tab} onChange={setTab} tabs={[
              { value: 'timeline', label: 'Timeline', count: data.events.length },
              { value: 'comments', label: 'Comments', count: data.events.filter((e) => e.kind === 'Comment').length },
              { value: 'hours', label: 'Worksheet', count: data.worklogs.length },
              { value: 'releases', label: 'Releases', count: data.releases.length },
            ]} />
            <div className="pt-4">
              {tab === 'timeline' && <Timeline data={data} />}
              {tab === 'comments' && <Comments data={data} />}
              {tab === 'hours' && <Worksheet data={data} />}
              {tab === 'releases' && (
                data.releases.length === 0 ? <EmptyState icon={<Rocket />} title="Not in any release yet" description="Link this SMS ID when raising a release request." className="py-6" /> : (
                  <ul className="space-y-2">
                    {data.releases.map((r) => (
                      <li key={r.id} className="flex items-center justify-between gap-3 rounded-xl border border-border px-3 py-2 text-sm">
                        <span className="flex items-center gap-2"><GitBranch className="size-4 text-brand-500" /><span className="font-mono font-semibold">{r.ref}</span>{r.environment}</span>
                        <span className="flex items-center gap-2">
                          <Badge tone={r.execution === 'Completed' ? 'green' : r.approval === 'Rejected' || r.execution === 'Cancelled' ? 'red' : 'amber'}>
                            {r.execution === 'Completed' ? 'Released' : r.execution === 'Cancelled' ? 'Cancelled' : r.approval}
                          </Badge>
                          {r.releasedAt && <span className="text-xs text-muted">{fmtDate(r.releasedAt, 'dd MMM')}</span>}
                        </span>
                      </li>
                    ))}
                  </ul>
                ))}
            </div>
          </div>
        </div>
      ) : null}
      {editing && it && <ItemFormModal item={it} onClose={() => setEditing(false)} />}
    </Drawer>
  )
}

function Kpi({ icon, label: l, value, sub, danger }: { icon: React.ReactNode; label: string; value: React.ReactNode; sub?: React.ReactNode; danger?: boolean }) {
  return (
    <div className={cn('rounded-2xl border p-3', danger ? 'border-rose-200 bg-rose-50/60 dark:border-rose-500/30 dark:bg-rose-500/10' : 'border-border bg-surface')}>
      <div className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-muted uppercase [&>svg]:size-3.5">{icon}{l}</div>
      <div className={cn('mt-1 font-display text-base font-bold tabular', danger && 'text-rose-600 dark:text-rose-300')}>{value}</div>
      {sub && <div className={cn('text-[11px]', danger ? 'font-semibold text-rose-600 dark:text-rose-300' : 'text-muted')}>{sub}</div>}
    </div>
  )
}

function StatusChanger({ id, status }: { id: number; status: SupportStatus }) {
  const [next, setNext] = useState<SupportStatus>(status)
  const [note, setNote] = useState('')
  const m = useAction((body: { status: SupportStatus; note: string | null }) => api.post(`/api/support/items/${id}/status`, body), {
    success: (_, v) => `Status set to ${label(v.status)}`, invalidate: [['support']], onSuccess: () => setNote(''),
  })
  const quick: SupportStatus[] = ['InProcess', 'OnTesting', 'ClientPending', 'Completed']
  return (
    <div className="rounded-2xl border border-brand-200/70 bg-brand-50/40 p-3 dark:border-brand-500/20 dark:bg-brand-500/5">
      <div className="mb-2 flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-xs font-semibold text-muted">Quick status:</span>
        {quick.filter((s) => s !== status).map((s) => (
          <Button key={s} size="sm" variant={s === 'Completed' ? 'success' : 'secondary'} loading={m.isPending && m.variables?.status === s}
            onClick={() => m.mutate({ status: s, note: note.trim() || null })}>{label(s)}</Button>
        ))}
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Select value={next} onChange={(e) => setNext(e.target.value as SupportStatus)} className="sm:w-48">
          {STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}
        </Select>
        <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder={next === 'Invalid' ? 'Reason (required)' : 'Note (optional)'} maxLength={500} />
        <Button disabled={next === status} loading={m.isPending && m.variables?.status === next} onClick={() => m.mutate({ status: next, note: note.trim() || null })}>Update</Button>
      </div>
    </div>
  )
}

function TrackCard({ item, track, title, icon, canEdit }: { item: SupportItemDetail; track: TrackKey; title: string; icon: React.ReactNode; canEdit: boolean }) {
  const cur = {
    ba: { status: item.baStatus, remarks: item.baRemarks, done: item.baDone },
    dev: { status: item.devStatus, remarks: item.devRemarks, done: item.devDone },
    qa: { status: item.qaStatus, remarks: item.qaRemarks, done: item.qaDone },
  }[track]
  const [edit, setEdit] = useState(false)
  const [status, setStatus] = useState<SupportTrackStatus>(cur.status)
  const [remarks, setRemarks] = useState(cur.remarks ?? '')
  const m = useAction((body: { status: SupportTrackStatus; remarks: string | null; done: boolean }) => api.put(`/api/support/items/${item.id}/tracks/${track}`, body), {
    success: `${title} track updated`, invalidate: [['support']], onSuccess: () => setEdit(false),
  })
  const startEdit = () => { setStatus(cur.status); setRemarks(cur.remarks ?? ''); setEdit(true) }
  return (
    <div className={cn('rounded-2xl border p-3 transition-colors', cur.done ? 'border-emerald-200 bg-emerald-50/50 dark:border-emerald-500/25 dark:bg-emerald-500/5' : 'border-border bg-surface')}>
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-sm font-semibold [&>svg]:size-4 [&>svg]:text-brand-500">{icon}{title}</span>
        {cur.done ? <CheckCircle2 className="size-4 text-emerald-500" /> : <Badge tone={trackTone[cur.status]}>{label(cur.status)}</Badge>}
      </div>
      {edit ? (
        <div className="mt-2 space-y-2">
          <Select value={status} onChange={(e) => setStatus(e.target.value as SupportTrackStatus)} className="h-8 text-xs">
            {TRACK_STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}
          </Select>
          <Textarea value={remarks} onChange={(e) => setRemarks(e.target.value)} rows={2} className="min-h-14 text-xs" maxLength={1000} placeholder="Remarks" />
          <div className="flex gap-1.5">
            <Button size="sm" loading={m.isPending} onClick={() => m.mutate({ status, remarks: remarks.trim() || null, done: status === 'Done' })}>Save</Button>
            <Button size="sm" variant="ghost" onClick={() => setEdit(false)}>Cancel</Button>
          </div>
        </div>
      ) : (
        <>
          <p className="mt-2 min-h-8 text-xs text-muted">{cur.remarks ?? 'No remarks yet.'}</p>
          {canEdit && (
            <div className="mt-2 flex gap-1.5">
              <Button size="sm" variant="ghost" onClick={startEdit}>Update</Button>
              {!cur.done && <Button size="sm" variant="ghost" loading={m.isPending} onClick={() => m.mutate({ status: 'Done', remarks: cur.remarks, done: true })}>Mark done</Button>}
            </div>
          )}
        </>
      )}
    </div>
  )
}

function FeedbackBox({ item, canEdit }: { item: SupportItemDetail; canEdit: boolean }) {
  const [note, setNote] = useState(item.feedbackNote ?? '')
  const m = useAction((body: { rating: number; note: string | null }) => api.post(`/api/support/items/${item.id}/feedback`, body), {
    success: 'Feedback saved', invalidate: [['support']],
  })
  return (
    <div className="rounded-2xl border border-border p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-sm font-semibold">Customer feedback</div>
          <div className="text-xs text-muted">{item.feedbackRating ? `${item.feedbackRating}/5` : 'Not captured yet'}{item.feedbackNote ? ` · ${item.feedbackNote}` : ''}</div>
        </div>
        <FeedbackFaces value={item.feedbackRating} onChange={canEdit ? (v) => m.mutate({ rating: v, note: note.trim() || null }) : undefined} />
      </div>
      {canEdit && <Input className="mt-3" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional customer comment (saved with the rating)" maxLength={1000} />}
    </div>
  )
}

const kindIcon: Record<string, string> = { Created: 'bg-brand-500', Status: 'bg-sky-500', Assigned: 'bg-violet-500', Level: 'bg-amber-500', Track: 'bg-teal-500',
  Comment: 'bg-slate-400', Edit: 'bg-slate-400', Feedback: 'bg-pink-500', Release: 'bg-emerald-500' }

function Timeline({ data }: { data: SupportItemResponse }) {
  if (data.events.length === 0) return <EmptyState title="No history yet" className="py-6" />
  return (
    <ol className="relative space-y-4 border-l border-border pl-5">
      {data.events.map((e) => (
        <li key={e.id} className="relative">
          <span className={cn('absolute top-1.5 -left-[25px] size-2.5 rounded-full ring-4 ring-surface', kindIcon[e.kind] ?? 'bg-slate-400')} />
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="text-sm"><span className="font-semibold">{e.actor ?? 'System'}</span> <span className="text-muted">· {e.kind === 'Comment' ? 'commented' : e.kind.toLowerCase()}</span></span>
            <span className="text-xs text-muted" title={fmtDate(e.at, 'dd MMM yyyy HH:mm')}>{fmtDate(e.at, 'dd MMM')} · {fmtTime(e.at)}</span>
          </div>
          <p className="mt-0.5 text-sm whitespace-pre-line text-muted">{e.text}</p>
        </li>
      ))}
    </ol>
  )
}

function Comments({ data }: { data: SupportItemResponse }) {
  const [text, setText] = useState('')
  const m = useAction((t: string) => api.post(`/api/support/items/${data.item.id}/comments`, { text: t }), {
    success: 'Comment added', invalidate: [['support']], onSuccess: () => setText(''),
  })
  const comments = data.events.filter((e) => e.kind === 'Comment')
  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} className="min-h-12" maxLength={3900} placeholder="Write a comment for the team…" />
        <Button icon={<Send className="size-4" />} disabled={!text.trim()} loading={m.isPending} onClick={() => m.mutate(text.trim())} aria-label="Post comment" />
      </div>
      {comments.length === 0 ? <EmptyState icon={<MessageSquare />} title="No comments yet" className="py-6" /> : (
        <ul className="space-y-3">
          {comments.map((c) => (
            <li key={c.id} className="flex gap-3">
              <Avatar id={c.actorId ?? 0} name={c.actor ?? '?'} size="sm" />
              <div className="min-w-0 flex-1 rounded-2xl rounded-tl-sm bg-surface-2/70 px-3 py-2">
                <div className="flex items-baseline justify-between gap-2 text-xs"><span className="font-semibold">{c.actor}</span><span className="text-muted">{ago(c.at)}</span></div>
                <p className="mt-0.5 text-sm whitespace-pre-line">{c.text}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Worksheet({ data }: { data: SupportItemResponse }) {
  const { user, isManager } = useAuth()
  const [date, setDate] = useState(() => isoDate(new Date()))
  const [maxDate] = useState(() => isoDate(new Date()))
  const [hrs, setHrs] = useState('1')
  const [note, setNote] = useState('')
  const add = useAction((body: { date: string; hours: number; note: string | null }) => api.post(`/api/support/items/${data.item.id}/worklog`, body), {
    success: 'Hours logged', invalidate: [['support']], onSuccess: () => setNote(''),
  })
  const del = useAction((id: number) => api.del(`/api/support/worklog/${id}`), { success: 'Entry removed', invalidate: [['support']] })
  const byPerson = Object.values(data.worklogs.reduce<Record<number, { name: string; id: number; h: number }>>((acc, w) => {
    acc[w.employeeId] ??= { name: w.employee, id: w.employeeId, h: 0 }
    acc[w.employeeId].h += w.hours
    return acc
  }, {}))
  return (
    <div className="space-y-4">
      <div className="grid gap-2 rounded-2xl border border-border p-3 sm:grid-cols-[150px_90px_1fr_auto]">
        <Field label="Date"><Input type="date" value={date} max={maxDate} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="Hours"><Input type="number" min={0.25} max={16} step={0.25} value={hrs} onChange={(e) => setHrs(e.target.value)} /></Field>
        <Field label="What did you do?"><Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} placeholder="Analysis, fix, testing…" /></Field>
        <div className="flex items-end"><Button loading={add.isPending} disabled={!Number(hrs)} onClick={() => add.mutate({ date, hours: Number(hrs), note: note.trim() || null })}>Log</Button></div>
      </div>
      {byPerson.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {byPerson.map((p) => (
            <span key={p.id} className="inline-flex items-center gap-2 rounded-full border border-border py-0.5 pr-3 pl-0.5 text-xs">
              <Avatar id={p.id} name={p.name} size="xs" />{p.name}<b className="tabular">{p.h}h</b>
            </span>
          ))}
        </div>
      )}
      {data.worklogs.length === 0 ? <EmptyState icon={<Hourglass />} title="No hours logged" description="Log time spent on this item — it feeds the workload report." className="py-6" /> : (
        <ul className="divide-y divide-border rounded-2xl border border-border">
          {data.worklogs.map((w) => (
            <li key={w.id} className="flex items-center gap-3 px-3 py-2 text-sm">
              <UserRound className="size-4 shrink-0 text-muted" />
              <span className="w-32 shrink-0 truncate">{w.employee}</span>
              <span className="w-20 shrink-0 text-xs text-muted">{fmtDate(w.date, 'dd MMM')}</span>
              <span className="min-w-0 flex-1 truncate text-muted">{w.note}</span>
              <b className="tabular">{w.hours}h</b>
              {(w.employeeId === user?.employeeId || isManager) && (
                <Button size="icon" variant="ghost" aria-label="Remove entry" onClick={() => del.mutate(w.id)}><Trash2 className="size-3.5" /></Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
