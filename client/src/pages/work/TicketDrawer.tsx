import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ArrowRightLeft, CheckCircle2, CircleDot, Flag, MessageSquare, RotateCcw, Send, Sparkles, Star, UserPlus } from 'lucide-react'
import { api } from '../../lib/api'
import { useAction } from '../../lib/queries'
import type { HdPriority, HdStatus, HdTicketDetail } from '../../lib/types/work'
import { fmtDate } from '../../lib/utils'
import { Badge, Button, Drawer, ErrorState, Field, Select, Skeleton, Textarea } from '../../components/ui'
import {
  EmployeePicker, HdPriorityBadge, HdStatusBadge, KeyVal, SectionTitle, SlaChip, Stars, Timeline, type TimelineItem,
} from './components'
import { hdStatusLabel } from './shared'

const STATUSES: HdStatus[] = ['Open', 'InProgress', 'OnHold', 'Fixed', 'Closed', 'Invalid']
const PRIORITIES: HdPriority[] = ['Low', 'Medium', 'High', 'Critical']
const INVALIDATE = [['work', 'helpdesk']]

export function TicketDrawer({ id, onClose }: { id: number | null; onClose: () => void }) {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['work', 'helpdesk', 'ticket', id], queryFn: () => api.get<HdTicketDetail>(`/api/helpdesk/tickets/${id}`), enabled: id !== null,
  })
  const t = data?.ticket
  return (
    <Drawer open={id !== null} onClose={onClose} width="max-w-2xl"
      title={t ? <span className="flex items-center gap-2"><span className="font-mono text-xs text-muted">{t.refNo}</span>{t.title}</span> : 'Ticket'}
      description={t ? `${t.category} · ${t.problemType} · ${t.team} team` : undefined}>
      {isLoading ? <div className="space-y-3"><Skeleton className="h-24" /><Skeleton className="h-40" /><Skeleton className="h-60" /></div>
        : error ? <ErrorState error={error} onRetry={refetch} />
        : data && <TicketBody d={data} />}
    </Drawer>
  )
}

function TicketBody({ d }: { d: HdTicketDetail }) {
  const t = d.ticket
  const [comment, setComment] = useState('')
  const [nextStatus, setNextStatus] = useState<HdStatus | ''>('')
  const [note, setNote] = useState('')
  const [rating, setRating] = useState(0)
  const [ratingComment, setRatingComment] = useState('')
  const [reopenOpen, setReopenOpen] = useState(false)

  const post = useAction((v: { path: string; body: object }) => api.post(`/api/helpdesk/tickets/${t.id}/${v.path}`, v.body), { invalidate: INVALIDATE })
  const send = (path: string, body: object, success: string, after?: () => void) =>
    post.mutate({ path, body }, { onSuccess: () => { toast.success(success); after?.() } })

  const needsNote = nextStatus === 'Fixed' || nextStatus === 'Invalid' || (nextStatus === 'Open' && ['Fixed', 'Closed', 'Invalid'].includes(t.status))

  const items: TimelineItem[] = d.events.map((e) => {
    switch (e.kind) {
      case 'Comment': return { id: e.id, icon: <MessageSquare />, actor: e.actor, actorId: e.actorId, at: e.at, text: e.text, bubble: true }
      case 'Created': return { id: e.id, icon: <Sparkles />, tone: 'bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300', actor: e.actor, at: e.at, text: e.text ?? 'Raised the ticket' }
      case 'Assigned': return { id: e.id, icon: <UserPlus />, tone: 'bg-sky-50 text-sky-600 dark:bg-sky-500/15 dark:text-sky-300', actor: e.actor, at: e.at, text: e.text }
      case 'Rated': return { id: e.id, icon: <Star />, tone: 'bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300', actor: e.actor, at: e.at, text: e.text }
      case 'PriorityChange': return { id: e.id, icon: <Flag />, actor: e.actor, at: e.at, text: e.text }
      default: return {
        id: e.id, icon: e.toStatus === 'Fixed' || e.toStatus === 'Closed' ? <CheckCircle2 /> : <ArrowRightLeft />,
        tone: e.toStatus === 'Fixed' ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300' : undefined,
        actor: e.actor, at: e.at,
        text: <>{e.fromStatus ? <>Moved from <b className="font-medium text-fg">{hdStatusLabel(e.fromStatus)}</b> to </> : 'Set to '}<b className="font-medium text-fg">{e.toStatus ? hdStatusLabel(e.toStatus) : ''}</b>{e.text && <span className="block text-fg/80 italic">“{e.text}”</span>}</>,
      }
    }
  })

  return (
    <div className="space-y-6">
      {/* Summary */}
      <div className="rounded-2xl border border-border bg-gradient-to-br from-brand-50/60 to-fuchsia-50/40 p-4 dark:from-brand-500/[0.07] dark:to-fuchsia-500/[0.04]">
        <div className="flex flex-wrap items-center gap-2">
          <HdStatusBadge s={t.status} /><HdPriorityBadge p={t.priority} /><Badge tone="gray">{t.type}</Badge>
          <SlaChip due={t.slaDueAt} breached={t.breached} resolvedAt={t.resolvedAt} />
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
          <KeyVal label="Raised by">{t.raisedBy}</KeyVal>
          <KeyVal label="Department">{t.raisedByDepartment}</KeyVal>
          <KeyVal label="Assigned to">{t.assignedTo ?? <span className="text-muted">Unassigned</span>}</KeyVal>
          <KeyVal label="Raised on">{fmtDate(t.createdAt, 'dd MMM, hh:mm a')}</KeyVal>
          <KeyVal label="Issue since">{fmtDate(d.issueSince)}</KeyVal>
          <KeyVal label={`SLA (${d.slaHours}h)`}>{fmtDate(t.slaDueAt, 'dd MMM, hh:mm a')}</KeyVal>
        </dl>
      </div>

      <div>
        <SectionTitle>Description</SectionTitle>
        <p className="text-sm leading-relaxed whitespace-pre-wrap">{d.description}</p>
      </div>

      {d.resolutionNote && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 dark:border-emerald-500/20 dark:bg-emerald-500/[0.06]">
          <div className="flex items-center gap-2 text-sm font-semibold text-emerald-700 dark:text-emerald-300"><CheckCircle2 className="size-4" />Resolution</div>
          <p className="mt-1 text-sm whitespace-pre-wrap">{d.resolutionNote}</p>
          {t.resolvedAt && <p className="mt-1 text-xs text-muted">Resolved {fmtDate(t.resolvedAt, 'dd MMM yyyy, hh:mm a')}</p>}
        </div>
      )}

      {/* Requester actions */}
      {(d.can.rate || d.can.close || d.can.reopen) && (
        <div className="card space-y-3 p-4">
          {t.rating ? (
            <div className="flex items-center gap-3"><Stars value={t.rating} /><span className="text-sm text-muted">Your rating{d.ratingComment ? ` — “${d.ratingComment}”` : ''}</span></div>
          ) : d.can.rate && (
            <>
              <div>
                <div className="text-sm font-semibold">How did we do?</div>
                <p className="text-xs text-muted">Rate the resolution — {t.status === 'Fixed' ? 'this also confirms the fix and closes the ticket.' : 'your feedback helps the service desk.'}</p>
              </div>
              <Stars value={rating} onChange={setRating} size="lg" />
              {rating > 0 && <Textarea value={ratingComment} onChange={(e) => setRatingComment(e.target.value)} placeholder="Anything to add? (optional)" className="min-h-16" />}
              <div className="flex flex-wrap gap-2">
                <Button size="sm" disabled={!rating} loading={post.isPending} icon={<Star className="size-3.5" />}
                  onClick={() => send('rate', { rating, comment: ratingComment || null }, 'Thanks for the feedback!')}>Submit rating</Button>
                {d.can.close && <Button size="sm" variant="secondary" loading={post.isPending} onClick={() => send('status', { status: 'Closed', note: 'Confirmed fixed by requester.' }, 'Ticket closed')}>Close without rating</Button>}
              </div>
            </>
          )}
          {d.can.reopen && (reopenOpen ? (
            <div className="space-y-2 border-t border-border pt-3">
              <Textarea autoFocus value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why is the issue not resolved?" className="min-h-16" />
              <div className="flex gap-2">
                <Button size="sm" variant="danger" disabled={!note.trim()} loading={post.isPending}
                  onClick={() => send('status', { status: 'Open', note }, 'Ticket reopened', () => { setNote(''); setReopenOpen(false) })}>Reopen ticket</Button>
                <Button size="sm" variant="ghost" onClick={() => setReopenOpen(false)}>Cancel</Button>
              </div>
            </div>
          ) : <Button size="sm" variant="ghost" icon={<RotateCcw className="size-3.5" />} onClick={() => setReopenOpen(true)}>Still an issue? Reopen</Button>)}
        </div>
      )}

      {/* Agent actions */}
      {d.can.manage && (
        <div className="card space-y-4 p-4">
          <div className="flex items-center gap-2 text-sm font-semibold"><CircleDot className="size-4 text-brand-500" />Service desk actions</div>
          <div className="grid gap-3 sm:grid-cols-2">
            {d.can.assign && (
              <Field label="Assignee">
                <EmployeePicker value={t.assignedToId} placeholder="Unassigned" onChange={(aid) => send('assign', { assigneeId: aid, note: null }, aid ? 'Ticket assigned' : 'Ticket unassigned')} />
              </Field>
            )}
            <Field label="Priority" hint="Changing priority resets the SLA target.">
              <Select value={t.priority} onChange={(e) => send('priority', { priority: e.target.value }, 'Priority updated')}>
                {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
              </Select>
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-[180px_1fr]">
            <Field label="Change status">
              <Select value={nextStatus} onChange={(e) => setNextStatus(e.target.value as HdStatus)}>
                <option value="">Select…</option>
                {STATUSES.filter((s) => s !== t.status).map((s) => <option key={s} value={s}>{hdStatusLabel(s)}</option>)}
              </Select>
            </Field>
            <Field label={needsNote ? (nextStatus === 'Open' ? 'Reason for reopening' : 'Resolution note') : 'Note (optional)'} required={needsNote}>
              <Textarea value={note} onChange={(e) => setNote(e.target.value)} className="min-h-10" rows={2}
                placeholder={nextStatus === 'Fixed' ? 'What was done to fix it?' : 'Visible to the requester'} />
            </Field>
          </div>
          <div className="flex justify-end">
            <Button size="sm" disabled={!nextStatus || (needsNote && !note.trim())} loading={post.isPending}
              onClick={() => nextStatus && send('status', { status: nextStatus, note: note || null }, `Ticket moved to ${hdStatusLabel(nextStatus)}`, () => { setNextStatus(''); setNote('') })}>
              Update status
            </Button>
          </div>
        </div>
      )}

      {/* Timeline */}
      <div>
        <SectionTitle>Activity</SectionTitle>
        <Timeline items={items} />
        <form className="mt-4 flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (comment.trim()) send('comments', { text: comment }, 'Comment added', () => setComment('')) }}>
          <Textarea value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Write a comment…" className="min-h-11" rows={2}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) e.currentTarget.form?.requestSubmit() }} />
          <Button type="submit" size="icon" aria-label="Send comment" disabled={!comment.trim()} loading={post.isPending}><Send className="size-4" /></Button>
        </form>
      </div>
    </div>
  )
}
