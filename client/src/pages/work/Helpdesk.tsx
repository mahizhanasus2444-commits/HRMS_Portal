import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import {
  AlertTriangle, Building2, CheckCircle2, Cpu, Hourglass, Inbox, KeyRound, LifeBuoy, ListChecks, MessageSquare, Network, Plus, Search, Star, Users, Wrench,
} from 'lucide-react'
import { api, qs, type ApiError } from '../../lib/api'
import { useAction } from '../../lib/queries'
import { useAuth } from '../../lib/auth'
import type { HdPriority, HdTicketRow, HdTicketType } from '../../lib/types/work'
import type { Paged } from '../../lib/types'
import { ago, cn } from '../../lib/utils'
import {
  Avatar, Button, Card, EmptyState, ErrorState, Field, Input, Modal, PageHeader, Segmented, Skeleton, Stat, Tabs, Textarea,
} from '../../components/ui'
import { HdPriorityBadge, HdStatusBadge, SlaChip, Stars } from './components'
import { TicketDrawer } from './TicketDrawer'
import { useHdCatalog, useNow } from './shared'

const catIcon: Record<string, ReactNode> = {
  Hardware: <Cpu />, Network: <Network />, Software: <Wrench />, Access: <KeyRound />, HR: <Users />, Admin: <ListChecks />, Facilities: <Building2 />,
}
const catTone: Record<string, string> = {
  Hardware: 'from-sky-400 to-blue-600', Network: 'from-cyan-400 to-teal-600', Software: 'from-brand-500 to-violet-600', Access: 'from-fuchsia-500 to-purple-600',
  HR: 'from-amber-400 to-orange-500', Admin: 'from-slate-400 to-slate-600', Facilities: 'from-emerald-400 to-teal-600',
}


type Tab = 'mine' | 'assigned'
type StatusFilter = 'active' | 'resolved' | 'all'

export default function Helpdesk() {
  const { isHr } = useAuth()
  const [params, setParams] = useSearchParams()
  const tab: Tab = params.get('tab') === 'assigned' ? 'assigned' : 'mine'
  const ticketId = params.get('ticket') ? Number(params.get('ticket')) : null
  const [raiseOpen, setRaiseOpen] = useState(false)
  const [status, setStatus] = useState<StatusFilter>('active')
  const [q, setQ] = useState('')

  const wantsNew = params.get('new') === '1'
  if (wantsNew && !raiseOpen) setRaiseOpen(true)
  useEffect(() => {
    if (wantsNew) setParams((p) => { const n = new URLSearchParams(p); n.delete('new'); return n }, { replace: true })
  }, [wantsNew, setParams])

  const setParam = (k: string, v: string | null) => setParams((p) => { const n = new URLSearchParams(p); if (v === null) n.delete(k); else n.set(k, v); return n }, { replace: true })

  const mine = useQuery({ queryKey: ['work', 'helpdesk', 'list', 'mine'], queryFn: () => api.get<Paged<HdTicketRow>>(`/api/helpdesk/tickets${qs({ scope: 'mine', pageSize: 200 })}`) })
  const assigned = useQuery({ queryKey: ['work', 'helpdesk', 'list', 'assigned'], queryFn: () => api.get<Paged<HdTicketRow>>(`/api/helpdesk/tickets${qs({ scope: 'assigned', pageSize: 200 })}`) })
  const current = tab === 'mine' ? mine : assigned
  const all = useMemo(() => current.data?.items ?? [], [current.data])

  const list = useMemo(() => {
    const s = q.trim().toLowerCase()
    return all.filter((t) => {
      const active = ['Open', 'InProgress', 'OnHold'].includes(t.status)
      if (status === 'active' && !active) return false
      if (status === 'resolved' && active) return false
      return !s || `${t.refNo} ${t.title} ${t.category} ${t.problemType} ${t.raisedBy}`.toLowerCase().includes(s)
    })
  }, [all, status, q])

  const m = mine.data?.items ?? []
  const stats = {
    open: m.filter((t) => ['Open', 'InProgress', 'OnHold'].includes(t.status)).length,
    awaiting: m.filter((t) => t.status === 'Fixed' && !t.rating).length,
    resolved: m.filter((t) => ['Fixed', 'Closed'].includes(t.status)).length,
    assigned: (assigned.data?.items ?? []).filter((t) => ['Open', 'InProgress', 'OnHold'].includes(t.status)).length,
  }
  const showAssignedTab = (assigned.data?.total ?? 0) > 0

  return (
    <div className="space-y-6">
      <PageHeader icon={<LifeBuoy />} title="Helpdesk" subtitle="Raise IT, HR, admin and facilities requests and track them to resolution."
        actions={<>
          {isHr && <Link to="/helpdesk/queue"><Button variant="secondary" icon={<Inbox className="size-4" />}>Service queue</Button></Link>}
          <Button icon={<Plus className="size-4" />} onClick={() => setRaiseOpen(true)}>Raise ticket</Button>
        </>} />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {mine.isLoading ? Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-[86px] rounded-3xl" />) : <>
          <Stat label="My open tickets" value={stats.open} icon={<Hourglass />} tone="blue" onClick={() => { setParam('tab', null); setStatus('active') }} />
          <Stat label="Awaiting your rating" value={stats.awaiting} icon={<Star />} tone="amber" hint={stats.awaiting ? 'Confirm the fix' : 'All caught up'} onClick={() => { setParam('tab', null); setStatus('resolved') }} />
          <Stat label="Resolved for me" value={stats.resolved} icon={<CheckCircle2 />} tone="green" />
          <Stat label="Assigned to me" value={stats.assigned} icon={<Wrench />} tone="violet" hint={stats.assigned ? 'Needs your action' : 'Nothing pending'}
            onClick={showAssignedTab ? () => setParam('tab', 'assigned') : undefined} />
        </>}
      </div>

      <Card>
        <div className="px-2 sm:px-3">
          <Tabs value={tab} onChange={(t) => setParam('tab', t === 'mine' ? null : t)} tabs={[
            { value: 'mine', label: 'My tickets', count: stats.open },
            ...(showAssignedTab ? [{ value: 'assigned' as Tab, label: 'Assigned to me', count: stats.assigned }] : []),
          ]} />
        </div>
        <div className="flex flex-col gap-3 border-b border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <Segmented size="sm" value={status} onChange={setStatus} options={[{ value: 'active', label: 'Active' }, { value: 'resolved', label: 'Resolved' }, { value: 'all', label: 'All' }]} />
          <div className="sm:w-72"><Input icon={<Search />} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search tickets…" /></div>
        </div>
        {current.isLoading ? (
          <div className="space-y-2 p-4">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-20" />)}</div>
        ) : current.error ? <ErrorState error={current.error} onRetry={current.refetch} />
          : list.length === 0 ? (
            <EmptyState icon={<LifeBuoy />} title={all.length === 0 ? (tab === 'mine' ? 'No tickets yet' : 'Nothing assigned to you') : 'No tickets match'}
              description={all.length === 0 && tab === 'mine' ? 'Laptop acting up, need access, or a letter from HR? Raise a ticket and the right team will pick it up.' : 'Try a different filter or search.'}
              action={tab === 'mine' && all.length === 0 && <Button size="sm" icon={<Plus className="size-4" />} onClick={() => setRaiseOpen(true)}>Raise your first ticket</Button>} />
          ) : (
            <ul className="divide-y divide-border">
              {list.map((t) => <TicketRow key={t.id} t={t} showRaiser={tab === 'assigned'} onOpen={() => setParam('ticket', String(t.id))} />)}
            </ul>
          )}
      </Card>

      <RaiseTicketModal open={raiseOpen} onClose={() => setRaiseOpen(false)} onCreated={(id) => setParam('ticket', String(id))} />
      <TicketDrawer id={ticketId} onClose={() => setParam('ticket', null)} />
    </div>
  )
}

function TicketRow({ t, onOpen, showRaiser }: { t: HdTicketRow; onOpen: () => void; showRaiser?: boolean }) {
  const needsRating = !showRaiser && t.status === 'Fixed' && !t.rating
  return (
    <li>
      <button type="button" onClick={onOpen} className="group flex w-full cursor-pointer items-start gap-4 px-4 py-4 text-left transition-colors hover:bg-brand-50/40 sm:px-5 dark:hover:bg-white/[0.03]">
        <div className={cn('grid size-10 shrink-0 place-items-center rounded-2xl bg-gradient-to-br text-white shadow-md ring-1 ring-white/25 ring-inset [&>svg]:size-4.5', catTone[t.category] ?? catTone.Admin)}>
          {catIcon[t.category] ?? <LifeBuoy />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-mono text-[11px] text-muted">{t.refNo}</span>
            <span className="truncate font-semibold group-hover:text-brand-700 dark:group-hover:text-brand-300">{t.title}</span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
            <span>{t.category} · {t.problemType}</span>
            {showRaiser && <span className="flex items-center gap-1"><Avatar name={t.raisedBy} id={t.raisedById} size="xs" />{t.raisedBy}</span>}
            {!showRaiser && t.assignedTo && <span>with {t.assignedTo}</span>}
            <span>raised {ago(t.createdAt)}</span>
            {t.comments > 0 && <span className="flex items-center gap-1"><MessageSquare className="size-3" />{t.comments}</span>}
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <div className="flex items-center gap-1.5"><HdPriorityBadge p={t.priority} /><HdStatusBadge s={t.status} /></div>
          {needsRating ? <span className="text-xs font-medium text-amber-600 dark:text-amber-300">Rate &amp; close →</span>
            : t.rating ? <Stars value={t.rating} size="sm" />
            : <SlaChip due={t.slaDueAt} breached={t.breached} resolvedAt={t.resolvedAt} />}
        </div>
      </button>
    </li>
  )
}

/** Mounted only while open, so every opening starts from a blank form. */
function RaiseTicketModal(props: { open: boolean; onClose: () => void; onCreated?: (id: number) => void }) {
  return props.open ? <RaiseTicketForm {...props} /> : null
}

function RaiseTicketForm({ onClose, onCreated }: { onClose: () => void; onCreated?: (id: number) => void }) {
  const { data: catalog } = useHdCatalog()
  const { today } = useNow()
  const [f, setF] = useState({ type: 'Issue' as HdTicketType, category: '', problemType: '', title: '', description: '', priority: 'Medium' as HdPriority, issueSince: today })
  const [err, setErr] = useState<ApiError | null>(null)
  const cat = catalog?.categories.find((c) => c.name === f.category)
  const sla = catalog?.priorities.find((p) => p.name === f.priority)?.slaHours

  const create = useAction((body: typeof f) => api.post<{ id: number; refNo: string }>('/api/helpdesk/tickets', { ...body, issueSince: body.issueSince || null }), {
    success: (r) => `Ticket ${r.refNo} raised`, invalidate: [['work', 'helpdesk']], silentError: true,
    onSuccess: (r) => { onClose(); onCreated?.(r.id) },
  })
  const submit = (e: FormEvent) => { e.preventDefault(); setErr(null); create.mutate(f, { onError: setErr }) }

  return (
    <Modal open onClose={onClose} size="lg" title="Raise a ticket" description="Pick what it's about — we route it to the right team automatically."
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button type="submit" form="raise-ticket" loading={create.isPending} disabled={!f.category || !f.problemType}>Raise ticket</Button>
      </>}>
      <form id="raise-ticket" onSubmit={submit} className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Segmented value={f.type} onChange={(type) => setF({ ...f, type })} options={[{ value: 'Issue', label: 'Something is broken' }, { value: 'Request', label: 'I need something' }]} />
        </div>
        <div>
          <div className="mb-2 text-xs font-medium text-muted">Category <span className="text-rose-500">*</span></div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {(catalog?.categories ?? []).map((c) => (
              <button key={c.name} type="button" onClick={() => setF({ ...f, category: c.name, problemType: '' })}
                className={cn('flex cursor-pointer items-center gap-2.5 rounded-2xl border p-2.5 text-left transition-all',
                  f.category === c.name ? 'border-brand-400 bg-brand-50/70 ring-4 ring-brand-500/10 dark:bg-brand-500/10' : 'border-border hover:border-brand-200 hover:bg-surface-2/60')}>
                <span className={cn('grid size-8 shrink-0 place-items-center rounded-xl bg-gradient-to-br text-white [&>svg]:size-4', catTone[c.name])}>{catIcon[c.name]}</span>
                <span className="min-w-0"><span className="block truncate text-sm font-semibold">{c.name}</span><span className="block truncate text-[11px] text-muted">{c.team} team</span></span>
              </button>
            ))}
          </div>
          {err?.field('category') && <p className="mt-1 text-xs text-rose-600">{err.field('category')}</p>}
        </div>
        {cat && (
          <div className="animate-fade-in">
            <div className="mb-2 text-xs font-medium text-muted">Problem type <span className="text-rose-500">*</span></div>
            <div className="flex flex-wrap gap-2">
              {cat.problems.map((p) => (
                <button key={p} type="button" onClick={() => setF({ ...f, problemType: p, title: f.title || p })}
                  className={cn('cursor-pointer rounded-full border px-3 py-1.5 text-sm transition-all',
                    f.problemType === p ? 'border-brand-500 bg-brand-gradient text-white shadow-md' : 'border-border hover:border-brand-300 hover:text-brand-700 dark:hover:text-brand-300')}>
                  {p}
                </button>
              ))}
            </div>
          </div>
        )}
        <Field label="Title" required error={err?.field('title')}>
          <Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} maxLength={200} placeholder="Short summary, e.g. Second monitor not detected" />
        </Field>
        <Field label="Description" required error={err?.field('description')} hint="What happened, any error messages, and what you've already tried.">
          <Textarea value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} rows={4} maxLength={4000} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-[1fr_180px]">
          <Field label="Priority" hint={sla ? `Target resolution within ${sla} hours` : undefined}>
            <Segmented size="sm" value={f.priority} onChange={(priority) => setF({ ...f, priority })}
              options={(['Low', 'Medium', 'High', 'Critical'] as HdPriority[]).map((p) => ({ value: p, label: p }))} />
          </Field>
          <Field label="Issue since" error={err?.field('issueSince')}>
            <Input type="date" value={f.issueSince} max={today} onChange={(e) => setF({ ...f, issueSince: e.target.value })} />
          </Field>
        </div>
        {f.priority === 'Critical' && (
          <p className="flex items-start gap-2 rounded-xl bg-rose-50 p-3 text-xs text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">
            <AlertTriangle className="mt-px size-4 shrink-0" />Use Critical only when work is fully blocked for you or your team. The service desk is notified immediately.
          </p>
        )}
        {err && !err.field('title') && !err.field('description') && !err.field('category') && !err.field('issueSince') && <p className="text-sm text-rose-600">{err.message}</p>}
      </form>
    </Modal>
  )
}
