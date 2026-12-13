import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Bar, BarChart, CartesianGrid, Line, ComposedChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { AlarmClock, BarChart3, CheckCheck, Clock, Inbox, LifeBuoy, Search, Smile, TrendingUp, UserX, X } from 'lucide-react'
import { api, qs } from '../../lib/api'
import { useAction } from '../../lib/queries'
import type { Paged } from '../../lib/types'
import type { HdAgent, HdPriority, HdStats, HdTeam, HdTicketRow } from '../../lib/types/work'
import { ago, cn, fmtDate } from '../../lib/utils'
import {
  Avatar, Button, Card, CardHeader, ConfirmDialog, EmptyState, ErrorState, Input, PageHeader, Pagination, Select, Skeleton, Stat, Table, Td, Th, useDebounced,
} from '../../components/ui'
import { ChartTip, HdPriorityBadge, HdStatusBadge, LegendRow, SlaChip } from './components'
import { PALETTE, axisTick, hdStatusLabel, hdTeamColor, useHdCatalog } from './shared'
import { TicketDrawer } from './TicketDrawer'

const TEAMS: HdTeam[] = ['Infra', 'Application', 'HR', 'Admin', 'Facilities']
const PRIORITIES: HdPriority[] = ['Critical', 'High', 'Medium', 'Low']
const PAGE_SIZE = 25

export default function HelpdeskQueue() {
  const [params, setParams] = useSearchParams()
  const ticketId = params.get('ticket') ? Number(params.get('ticket')) : null
  const setTicket = (id: number | null) => setParams((p) => { const n = new URLSearchParams(p); if (id === null) n.delete('ticket'); else n.set('ticket', String(id)); return n }, { replace: true })

  const [team, setTeam] = useState('')
  const [status, setStatus] = useState('active')
  const [priority, setPriority] = useState('')
  const [assignee, setAssignee] = useState('')
  const [category, setCategory] = useState('')
  const [breached, setBreached] = useState(false)
  const [search, setSearch] = useState('')
  const q = useDebounced(search)
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [bulkOpen, setBulkOpen] = useState(false)

  const filters = { scope: 'all', team, status, priority, assigneeId: assignee, category, breached: breached || undefined, q, page, pageSize: PAGE_SIZE }
  const list = useQuery({
    queryKey: ['work', 'helpdesk', 'queue', filters], queryFn: () => api.get<Paged<HdTicketRow>>(`/api/helpdesk/tickets${qs(filters)}`), placeholderData: keepPreviousData,
  })
  const stats = useQuery({ queryKey: ['work', 'helpdesk', 'stats'], queryFn: () => api.get<HdStats>('/api/helpdesk/stats?days=60') })
  const agents = useQuery({ queryKey: ['work', 'helpdesk', 'agents'], queryFn: () => api.get<HdAgent[]>('/api/helpdesk/agents'), staleTime: 60_000 })
  const { data: catalog } = useHdCatalog()

  const bulk = useAction((note: string) => api.post<{ closed: number }>('/api/helpdesk/tickets/bulk-close', { ids: [...selected], note: note || null }), {
    success: (r) => `${r.closed} ticket(s) closed`, invalidate: [['work', 'helpdesk']], onSuccess: () => { setSelected(new Set()); setBulkOpen(false) },
  })

  const change = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPage(1); setSelected(new Set()) }
  const items = useMemo(() => list.data?.items ?? [], [list.data])
  const allChecked = items.length > 0 && items.every((t) => selected.has(t.id))
  const anyFilter = team || status !== 'active' || priority || assignee || category || breached || search
  const s = stats.data

  return (
    <div className="space-y-6">
      <PageHeader icon={<Inbox />} title="Service queue" subtitle="Triage, assign and resolve helpdesk tickets across all teams." />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {!s ? Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-[86px] rounded-3xl" />) : <>
          <Stat label="Open tickets" value={s.open} icon={<LifeBuoy />} tone="brand" hint={`${s.unassigned} unassigned · ${s.critical} critical`}
            onClick={() => { change(setStatus)('active'); setBreached(false) }} />
          <Stat label="SLA breached" value={s.breached} icon={<AlarmClock />} tone="red" hint={s.slaMetPct !== null ? `${s.slaMetPct}% met SLA (60 days)` : undefined}
            onClick={() => { change(setStatus)('active'); setBreached(true) }} />
          <Stat label="Avg resolution" value={s.avgResolutionHours !== null ? `${s.avgResolutionHours}h` : '—'} icon={<Clock />} tone="blue" hint={`${s.resolved} resolved in 60 days`} />
          <Stat label="CSAT" value={s.csat !== null ? `${s.csat.toFixed(1)} / 5` : '—'} icon={<Smile />} tone="green" hint={`${s.ratings} ratings`} />
        </>}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Weekly flow" subtitle="Tickets raised vs resolved, last 8 weeks" icon={<TrendingUp className="size-4" />} />
          <div className="h-60 px-2 pb-2">
            {!s ? <Skeleton className="mx-3 h-full" /> : (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={s.trend} margin={{ top: 8, right: 16, left: -12, bottom: 0 }} barCategoryGap="28%">
                  <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 3" />
                  <XAxis dataKey="week" tick={axisTick} tickLine={false} axisLine={false} tickFormatter={(w: string) => fmtDate(w, 'dd MMM')} />
                  <YAxis allowDecimals={false} tick={axisTick} tickLine={false} axisLine={false} width={40} />
                  <Tooltip cursor={{ fill: 'var(--color-surface-2)' }} content={(p) => {
                    const r = p.active ? (p.payload?.[0]?.payload as HdStats['trend'][number] | undefined) : undefined
                    return r ? <ChartTip title={`Week of ${fmtDate(r.week, 'dd MMM')}`} rows={[{ name: 'Raised', value: r.created, color: PALETTE[0] }, { name: 'Resolved', value: r.resolved, color: PALETTE[1] }]} /> : null
                  }} />
                  <Bar dataKey="created" fill={PALETTE[0]} radius={[4, 4, 0, 0]} maxBarSize={22} />
                  <Line type="monotone" dataKey="resolved" stroke={PALETTE[1]} strokeWidth={2.5} dot={{ r: 3, fill: PALETTE[1], strokeWidth: 0 }} />
                </ComposedChart>
              </ResponsiveContainer>
            )}
          </div>
          <LegendRow items={[{ name: 'Raised', color: PALETTE[0] }, { name: 'Resolved', color: PALETTE[1] }]} />
          <div className="h-3" />
        </Card>
        <Card>
          <CardHeader title="Open by team" subtitle="Breached share in red" icon={<BarChart3 className="size-4" />} />
          <div className="space-y-3 px-5 pb-5">
            {!s ? <Skeleton className="h-48" /> : s.byTeam.map((t) => {
              const max = Math.max(1, ...s.byTeam.map((x) => x.open))
              return (
                <button key={t.team} type="button" onClick={() => change(setTeam)(team === t.team ? '' : t.team)} className="block w-full cursor-pointer text-left">
                  <div className="mb-1 flex items-center justify-between text-xs">
                    <span className={cn('font-medium', team === t.team && 'text-brand-600 dark:text-brand-300')}>{t.team}</span>
                    <span className="text-muted tabular">{t.open} open{t.breached > 0 && <span className="text-rose-600 dark:text-rose-400"> · {t.breached} breached</span>}</span>
                  </div>
                  <div className="flex h-2.5 overflow-hidden rounded-full bg-slate-100 dark:bg-white/5">
                    <div className="h-full" style={{ width: `${((t.open - t.breached) / max) * 100}%`, background: hdTeamColor[t.team] }} />
                    <div className="h-full bg-rose-500" style={{ width: `${(t.breached / max) * 100}%` }} />
                  </div>
                </button>
              )
            })}
            {s && s.byCategory.length > 0 && (
              <div className="border-t border-border pt-3">
                <div className="mb-2 text-[11px] font-semibold tracking-[0.1em] text-muted uppercase">Top categories (60 days)</div>
                <div className="h-36">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={s.byCategory.slice(0, 6)} layout="vertical" margin={{ top: 0, right: 24, left: 0, bottom: 0 }} barCategoryGap={6}>
                      <XAxis type="number" hide allowDecimals={false} />
                      <YAxis type="category" dataKey="category" tick={axisTick} tickLine={false} axisLine={false} width={74} />
                      <Tooltip cursor={{ fill: 'var(--color-surface-2)' }} content={(p) => {
                        const r = p.active ? (p.payload?.[0]?.payload as HdStats['byCategory'][number] | undefined) : undefined
                        return r ? <ChartTip title={r.category} rows={[{ name: 'Raised', value: r.count }, { name: 'Still open', value: r.open }]} /> : null
                      }} />
                      <Bar dataKey="count" fill={PALETTE[3]} radius={[0, 4, 4, 0]} maxBarSize={14} label={{ position: 'right', fill: 'var(--color-muted)', fontSize: 11 }} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}
          </div>
        </Card>
      </div>

      <Card>
        <div className="flex flex-col gap-3 border-b border-border p-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-full sm:w-64"><Input icon={<Search />} value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} placeholder="Ref, title, requester…" /></div>
            <Select className="w-auto" value={status} onChange={(e) => change(setStatus)(e.target.value)} aria-label="Status">
              <option value="active">Active</option><option value="resolved">Resolved</option><option value="">All statuses</option>
              {(['Open', 'InProgress', 'OnHold', 'Fixed', 'Closed', 'Invalid'] as const).map((x) => <option key={x} value={x}>{hdStatusLabel(x)}</option>)}
            </Select>
            <Select className="w-auto" value={team} onChange={(e) => change(setTeam)(e.target.value)} aria-label="Team">
              <option value="">All teams</option>{TEAMS.map((t) => <option key={t} value={t}>{t}</option>)}
            </Select>
            <Select className="w-auto" value={category} onChange={(e) => change(setCategory)(e.target.value)} aria-label="Category">
              <option value="">All categories</option>{catalog?.categories.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
            </Select>
            <Select className="w-auto" value={priority} onChange={(e) => change(setPriority)(e.target.value)} aria-label="Priority">
              <option value="">Any priority</option>{PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
            </Select>
            <Select className="w-auto" value={assignee} onChange={(e) => change(setAssignee)(e.target.value)} aria-label="Assignee">
              <option value="">Any assignee</option><option value="0">Unassigned</option>
              {agents.data?.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.openTickets})</option>)}
            </Select>
            <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-border px-3 py-2 text-sm select-none">
              <input type="checkbox" className="accent-rose-500" checked={breached} onChange={(e) => change(setBreached)(e.target.checked)} />SLA breached
            </label>
            {anyFilter && <Button variant="ghost" size="sm" icon={<X className="size-3.5" />} onClick={() => {
              setTeam(''); setStatus('active'); setPriority(''); setAssignee(''); setCategory(''); setBreached(false); setSearch(''); setPage(1)
            }}>Reset</Button>}
          </div>
          {selected.size > 0 && (
            <div className="flex animate-fade-in items-center justify-between gap-3 rounded-xl bg-brand-50 px-3 py-2 text-sm dark:bg-brand-500/10">
              <span className="font-medium">{selected.size} selected</span>
              <div className="flex gap-2">
                <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>Clear</Button>
                <Button size="sm" icon={<CheckCheck className="size-3.5" />} onClick={() => setBulkOpen(true)}>Close selected</Button>
              </div>
            </div>
          )}
        </div>

        {list.isLoading ? <div className="space-y-2 p-4">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-12" />)}</div>
          : list.error ? <ErrorState error={list.error} onRetry={list.refetch} />
          : items.length === 0 ? <EmptyState icon={<Inbox />} title="Queue is clear" description={anyFilter ? 'No tickets match these filters.' : 'No tickets need attention right now.'} />
          : (
            <Table>
              <thead><tr>
                <Th className="w-10"><input type="checkbox" aria-label="Select all" className="accent-brand-600" checked={allChecked}
                  onChange={() => setSelected(allChecked ? new Set() : new Set(items.map((t) => t.id)))} /></Th>
                <Th>Ticket</Th><Th>Requester</Th><Th>Team</Th><Th>Priority</Th><Th>Status</Th><Th>Assignee</Th><Th>SLA</Th>
              </tr></thead>
              <tbody className={cn(list.isPlaceholderData && 'opacity-60')}>
                {items.map((t) => (
                  <tr key={t.id} onClick={() => setTicket(t.id)} className="cursor-pointer transition-colors hover:bg-brand-50/40 dark:hover:bg-white/[0.03]">
                    <Td className="w-10" ><input type="checkbox" aria-label={`Select ${t.refNo}`} className="accent-brand-600" checked={selected.has(t.id)}
                      onClick={(e) => e.stopPropagation()}
                      onChange={() => setSelected((prev) => { const n = new Set(prev); if (n.has(t.id)) n.delete(t.id); else n.add(t.id); return n })} /></Td>
                    <Td className="max-w-80">
                      <div className="truncate font-medium">{t.title}</div>
                      <div className="truncate text-xs text-muted"><span className="font-mono">{t.refNo}</span> · {t.category} · {t.problemType} · {ago(t.createdAt)}</div>
                    </Td>
                    <Td><div className="flex items-center gap-2"><Avatar name={t.raisedBy} id={t.raisedById} size="xs" /><span className="truncate">{t.raisedBy}</span></div></Td>
                    <Td><span className="flex items-center gap-1.5 text-xs"><span className="size-2 rounded-full" style={{ background: hdTeamColor[t.team] }} />{t.team}</span></Td>
                    <Td><HdPriorityBadge p={t.priority} /></Td>
                    <Td><HdStatusBadge s={t.status} /></Td>
                    <Td>{t.assignedTo ? <span className="text-sm">{t.assignedTo}</span> : <span className="flex items-center gap-1 text-xs text-amber-600 dark:text-amber-300"><UserX className="size-3.5" />Unassigned</span>}</Td>
                    <Td><SlaChip due={t.slaDueAt} breached={t.breached} resolvedAt={t.resolvedAt} /></Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        {list.data && list.data.total > PAGE_SIZE && <Pagination page={page} pageSize={PAGE_SIZE} total={list.data.total} onPage={(p) => { setPage(p); setSelected(new Set()) }} />}
      </Card>

      <ConfirmDialog open={bulkOpen} onClose={() => setBulkOpen(false)} onConfirm={(c) => bulk.mutate(c)} loading={bulk.isPending}
        title={`Close ${selected.size} ticket(s)?`} description="Requesters are notified. They can reopen if the issue persists."
        confirmLabel="Close tickets" commentLabel="Closing note" />
      <TicketDrawer id={ticketId} onClose={() => setTicket(null)} />
    </div>
  )
}
