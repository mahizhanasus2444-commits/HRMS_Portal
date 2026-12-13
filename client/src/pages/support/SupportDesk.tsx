import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'
import {
  Activity, AlarmClock, CalendarCheck2, CalendarClock, CalendarX2, CheckCircle2, Filter, Flame, Headset, Inbox, LifeBuoy, Plus, RotateCcw,
  Search, Timer, TrendingUp, UserCheck, Users,
} from 'lucide-react'
import { api, qs } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { useEmployeeLookup } from '../../lib/queries'
import type { Paged } from '../../lib/types'
import {
  LEVELS, PRIORITIES, STATUSES, type SupportDashboard, type SupportLevel, type SupportPriority, type SupportRow, type SupportStatus,
} from '../../lib/types/support'
import { ago, cn, fmtDate } from '../../lib/utils'
import {
  Badge, Button, Card, CardHeader, EmptyState, ErrorState, Input, Menu, PageHeader, Pagination, Select, Skeleton, Stat, Table, Td, Th, useDebounced,
} from '../../components/ui'
import { ChartTip, ChipGroup, LevelChip, PersonCell, PriorityBadge, ProductSelect, ProductTag, StatusPill } from './components'
import { axisTick, hours, label, LEVEL_COLORS, statusColor } from './helpers'
import { ItemFormModal } from './ItemForm'
import { SupportItemDrawer } from './ItemDrawer'

type View = 'all' | 'myopen' | 'critical' | 'overdue' | 'client' | 'unassigned'
const VIEWS: { value: View; label: string; icon: React.ReactNode }[] = [
  { value: 'all', label: 'All items', icon: <Inbox className="size-3.5" /> },
  { value: 'myopen', label: 'My open', icon: <UserCheck className="size-3.5" /> },
  { value: 'critical', label: 'Critical', icon: <Flame className="size-3.5" /> },
  { value: 'overdue', label: 'Overdue', icon: <AlarmClock className="size-3.5" /> },
  { value: 'client', label: 'Awaiting client', icon: <Headset className="size-3.5" /> },
  { value: 'unassigned', label: 'Unassigned', icon: <Users className="size-3.5" /> },
]

export default function SupportDesk() {
  const { isManager } = useAuth()
  const [params, setParams] = useSearchParams()
  const itemId = Number(params.get('item')) || null
  const [creating, setCreating] = useState(false)
  const [product, setProduct] = useState<number | ''>('')

  const wantsNew = params.get('new') === '1'
  if (wantsNew && !creating) setCreating(true)
  useEffect(() => {
    if (wantsNew) setParams((p) => { const n = new URLSearchParams(p); n.delete('new'); return n }, { replace: true })
  }, [wantsNew, setParams])

  const openItem = (id: number | null) => setParams((p) => { const n = new URLSearchParams(p); if (id) n.set('item', String(id)); else n.delete('item'); return n }, { replace: !id })

  return (
    <div className="space-y-6">
      <PageHeader title="Support desk" icon={<LifeBuoy />}
        subtitle="Customer requests, issues and clarifications across products — tracked from first call to go-live."
        actions={<>
          <div className="w-48"><ProductSelect value={product} onChange={setProduct} allLabel="All products" /></div>
          {isManager && <Link to="/support/monitoring"><Button variant="secondary" icon={<Activity className="size-4" />}>Monitoring</Button></Link>}
          <Button icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>New item</Button>
        </>} />

      <DashboardPanel projectId={product || undefined} />
      <ItemList projectId={product || undefined} onOpen={openItem} />

      {creating && <ItemFormModal onClose={() => setCreating(false)} onSaved={(id) => openItem(id)} />}
      {itemId && <SupportItemDrawer id={itemId} onClose={() => openItem(null)} />}
    </div>
  )
}

// ---------------------------------------------------------------- dashboard
function DashboardPanel({ projectId }: { projectId?: number }) {
  const q = useQuery({ queryKey: ['support', 'dashboard', projectId ?? null], queryFn: () => api.get<SupportDashboard>(`/api/support/dashboard${qs({ projectId })}`), refetchInterval: 120_000 })
  if (q.isPending) return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-24 rounded-2xl" />)}</div>
      <div className="grid gap-4 lg:grid-cols-3">{Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-72 rounded-2xl" />)}</div>
    </div>
  )
  if (q.isError) return <Card><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card>
  const d = q.data
  const delta = d.receivedToday - d.receivedYesterday
  const targetTiles = [
    { key: 'expired', label: 'Expired', value: d.targets.expired, icon: <CalendarX2 />, cls: 'from-rose-500 to-pink-600' },
    { key: 'today', label: 'Due today', value: d.targets.today, icon: <CalendarClock />, cls: 'from-amber-400 to-orange-500' },
    { key: 'upcoming', label: 'Upcoming', value: d.targets.upcoming, icon: <CalendarCheck2 />, cls: 'from-sky-400 to-blue-600' },
    { key: 'none', label: 'No target', value: d.targets.noTarget, icon: <Timer />, cls: 'from-slate-400 to-slate-600' },
  ]
  const levelData = d.byLevel.map((l) => ({ ...l, color: LEVEL_COLORS[l.level] }))
  const statusTotal = d.byStatus.reduce((a, s) => a + s.count, 0)
  const maxAssignee = Math.max(1, ...d.byAssignee.map((a) => a.open))
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Received today" value={d.receivedToday} icon={<Inbox />} tone="brand" hint={`${delta >= 0 ? '+' : ''}${delta} vs yesterday (${d.receivedYesterday})`} />
        <Stat label="Open / pending" value={d.open} icon={<LifeBuoy />} tone="blue" hint={`${d.unassigned} unassigned`} />
        <Stat label="Carry forward" value={d.carryForward} icon={<RotateCcw />} tone="violet" hint="Open from before today" />
        <Stat label="Completed today" value={d.completedToday} icon={<CheckCircle2 />} tone="green" hint={`${d.completedYesterday} yesterday`} />
        <Stat label="Critical open" value={d.criticalOpen} icon={<Flame />} tone={d.criticalOpen ? 'red' : 'green'} hint={`${d.overdue} overdue overall`} />
        <Stat label="Avg TAT (30d)" value={`${d.avgTatHours}h`} icon={<Timer />} tone="amber" hint={`Client TAT ${d.avgClientTatHours}h`} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Received vs completed" subtitle="Last 14 days" icon={<TrendingUp className="size-4" />} />
          <div className="h-60 px-2 pb-4">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={d.trend} margin={{ top: 8, right: 16, left: -16, bottom: 0 }}>
                <defs>
                  <linearGradient id="sup-rcv" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#8b5cf6" stopOpacity={0.3} /><stop offset="100%" stopColor="#8b5cf6" stopOpacity={0} /></linearGradient>
                  <linearGradient id="sup-cmp" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#10b981" stopOpacity={0.25} /><stop offset="100%" stopColor="#10b981" stopOpacity={0} /></linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 3" />
                <XAxis dataKey="date" tick={axisTick} tickLine={false} axisLine={false} tickFormatter={(v: string) => fmtDate(v, 'dd MMM')} minTickGap={16} />
                <YAxis allowDecimals={false} tick={axisTick} tickLine={false} axisLine={false} width={36} />
                <Tooltip cursor={{ stroke: 'var(--color-muted)', strokeDasharray: '3 3' }} content={(p) => {
                  const row = p.active ? (p.payload?.[0]?.payload as SupportDashboard['trend'][number] | undefined) : undefined
                  return row ? <ChartTip title={fmtDate(row.date, 'EEE, dd MMM')} rows={[{ name: 'Received', value: row.received, color: '#8b5cf6' }, { name: 'Completed', value: row.completed, color: '#10b981' }]} /> : null
                }} />
                <Area type="monotone" dataKey="received" stroke="#8b5cf6" strokeWidth={2} fill="url(#sup-rcv)" dot={false} />
                <Area type="monotone" dataKey="completed" stroke="#10b981" strokeWidth={2} fill="url(#sup-cmp)" dot={false} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card>
          <CardHeader title="Target buckets" subtitle="Open items by target date" icon={<AlarmClock className="size-4" />} />
          <div className="grid grid-cols-2 gap-3 px-5 pb-5">
            {targetTiles.map((t) => (
              <div key={t.key} className="relative overflow-hidden rounded-2xl border border-border p-3">
                <div className={cn('mb-2 grid size-8 place-items-center rounded-xl bg-gradient-to-br text-white ring-1 ring-white/25 ring-inset [&>svg]:size-4', t.cls)}>{t.icon}</div>
                <div className="font-display text-2xl font-extrabold tabular">{t.value}</div>
                <div className="text-xs text-muted">{t.label}</div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardHeader title="Open by product" icon={<LifeBuoy className="size-4" />} />
          <div className="px-2 pb-4" style={{ height: Math.max(140, d.byProduct.length * 36 + 20) }}>
            {d.byProduct.length === 0 ? <EmptyState title="Nothing open" className="py-6" /> : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={d.byProduct} layout="vertical" margin={{ top: 0, right: 28, left: 0, bottom: 0 }} barCategoryGap={8}>
                  <XAxis type="number" hide allowDecimals={false} />
                  <YAxis type="category" dataKey="code" width={70} tick={axisTick} tickLine={false} axisLine={false} />
                  <Tooltip cursor={{ fill: 'var(--color-surface-2)' }} content={(p) => {
                    const r = p.active ? (p.payload?.[0]?.payload as SupportDashboard['byProduct'][number] | undefined) : undefined
                    return r ? <ChartTip title={r.name} rows={[{ name: 'Open', value: r.open, color: r.color }, { name: 'Received (6 wks)', value: r.received }]} /> : null
                  }} />
                  <Bar dataKey="open" radius={[0, 6, 6, 0]} maxBarSize={18} label={{ position: 'right', fill: 'var(--color-muted)', fontSize: 11 }}>
                    {d.byProduct.map((p) => <Cell key={p.projectId} fill={p.color} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>

        <Card>
          <CardHeader title="Open by level" icon={<Filter className="size-4" />} />
          <div className="h-44 px-2 pb-4">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={levelData} margin={{ top: 12, right: 12, left: -20, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 3" />
                <XAxis dataKey="level" tick={axisTick} tickLine={false} axisLine={false} />
                <YAxis allowDecimals={false} tick={axisTick} tickLine={false} axisLine={false} width={36} />
                <Tooltip cursor={{ fill: 'var(--color-surface-2)' }} content={(p) => {
                  const r = p.active ? (p.payload?.[0]?.payload as (typeof levelData)[number] | undefined) : undefined
                  return r ? <ChartTip title={`Level ${r.level}`} rows={[{ name: 'Open', value: r.open, color: r.color }, { name: 'Critical', value: r.critical }]} /> : null
                }} />
                <Bar dataKey="open" radius={[6, 6, 0, 0]} maxBarSize={36}>{levelData.map((l) => <Cell key={l.level} fill={l.color} />)}</Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card>
          <CardHeader title="Open by status" subtitle={`${statusTotal} items`} icon={<Activity className="size-4" />} />
          {d.byStatus.length === 0 ? <EmptyState title="All clear" className="py-6" /> : (
            <div className="flex items-center gap-3 px-5 pb-5">
              <div className="size-32 shrink-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Tooltip content={(p) => {
                      const r = p.active ? (p.payload?.[0]?.payload as SupportDashboard['byStatus'][number] | undefined) : undefined
                      return r ? <ChartTip rows={[{ name: label(r.status), value: r.count, color: statusColor[r.status] }]} /> : null
                    }} />
                    <Pie data={d.byStatus} dataKey="count" nameKey="status" innerRadius="60%" outerRadius="100%" paddingAngle={2} stroke="var(--color-surface)" strokeWidth={2}>
                      {d.byStatus.map((s) => <Cell key={s.status} fill={statusColor[s.status]} />)}
                    </Pie>
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <ul className="min-w-0 flex-1 space-y-1 text-xs">
                {d.byStatus.slice(0, 7).map((s) => (
                  <li key={s.status} className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-1.5 truncate"><span className="size-2 shrink-0 rounded-full" style={{ background: statusColor[s.status] }} />{label(s.status)}</span>
                    <b className="tabular">{s.count}</b>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>

        <Card>
          <CardHeader title="Open by assignee" subtitle="Top 10" icon={<Users className="size-4" />} />
          <ul className="space-y-2 px-5 pb-5">
            {d.byAssignee.length === 0 && <li className="text-sm text-muted">Nobody has open items.</li>}
            {d.byAssignee.map((a) => (
              <li key={a.employeeId ?? 0} className="text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className={cn('truncate', !a.employeeId && 'text-muted italic')}>{a.name}</span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    {a.critical > 0 && <Badge tone="red">{a.critical} crit</Badge>}
                    {a.overdue > 0 && <Badge tone="amber">{a.overdue} late</Badge>}
                    <b className="tabular">{a.open}</b>
                  </span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-200/60 dark:bg-white/5">
                  <div className="h-full rounded-full bg-gradient-to-r from-brand-500 to-fuchsia-500" style={{ width: `${(a.open / maxAssignee) * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- list
function ItemList({ projectId, onOpen }: { projectId?: number; onOpen: (id: number) => void }) {
  const people = useEmployeeLookup()
  const [view, setView] = useState<View>('all')
  const [search, setSearch] = useState('')
  const [statuses, setStatuses] = useState<SupportStatus[]>([])
  const [priority, setPriority] = useState<SupportPriority | ''>('')
  const [level, setLevel] = useState<SupportLevel | ''>('')
  const [assignee, setAssignee] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [mine, setMine] = useState(false)
  const [sort, setSort] = useState('received')
  const [page, setPage] = useState(1)
  const debounced = useDebounced(search)
  const filters = useMemo(() => ({
    search: debounced.trim(), projectId, status: statuses.join(','), priority, level, assigneeId: assignee, from, to, mine: mine || undefined,
    view: view === 'all' ? undefined : view, sort: sort === 'received' ? undefined : sort,
  }), [debounced, projectId, statuses, priority, level, assignee, from, to, mine, view, sort])
  const [prevFilters, setPrevFilters] = useState(filters)
  if (prevFilters !== filters) { setPrevFilters(filters); setPage(1) }

  const q = useQuery({
    queryKey: ['support', 'items', filters, page],
    queryFn: () => api.get<Paged<SupportRow>>(`/api/support/items${qs({ ...filters, page, pageSize: 20 })}`),
    placeholderData: keepPreviousData,
  })
  const activeFilters = [statuses.length > 0, priority, level, assignee, from, to, mine].filter(Boolean).length
  const reset = () => { setStatuses([]); setPriority(''); setLevel(''); setAssignee(''); setFrom(''); setTo(''); setMine(false); setSearch(''); setView('all') }

  return (
    <Card>
      <div className="flex flex-wrap items-center gap-1.5 border-b border-border px-4 pt-4 pb-3">
        {VIEWS.map((v) => (
          <button key={v.value} type="button" onClick={() => setView(v.value)}
            className={cn('inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-all',
              view === v.value ? 'bg-brand-gradient text-white shadow-md' : 'bg-surface-2 text-muted hover:text-fg')}>
            {v.icon}{v.label}
          </button>
        ))}
      </div>
      <div className="grid gap-2 border-b border-border p-4 sm:grid-cols-2 lg:grid-cols-[minmax(200px,1.6fr)_repeat(3,minmax(0,1fr))_auto_auto]">
        <Input icon={<Search />} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search SMS ID, subject, contact, tag…" />
        <Select value={priority} onChange={(e) => setPriority(e.target.value as SupportPriority | '')}>
          <option value="">Any priority</option>{PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
        </Select>
        <Select value={level} onChange={(e) => setLevel(e.target.value as SupportLevel | '')}>
          <option value="">Any level</option>{LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
        </Select>
        <Select value={assignee} onChange={(e) => setAssignee(e.target.value)}>
          <option value="">Anyone</option><option value="0">Unassigned</option>
          {people.data?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </Select>
        <Menu align="right" className="w-80" trigger={({ onClick, open }) => (
          <Button variant={statuses.length || from || to ? 'outline' : 'secondary'} onClick={onClick} icon={<Filter className="size-4" />} className={cn(open && 'ring-2 ring-brand-500/20')}>
            More{activeFilters > 0 && <Badge tone="brand">{activeFilters}</Badge>}
          </Button>
        )}>
          {() => (
            <div className="space-y-3 p-2">
              <div>
                <div className="mb-1.5 text-xs font-semibold text-muted">Status</div>
                <ChipGroup size="sm" options={STATUSES} value={statuses} onChange={setStatuses} />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="text-xs text-muted">Received from<Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="mt-1 h-9" /></label>
                <label className="text-xs text-muted">to<Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="mt-1 h-9" /></label>
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} className="size-4 accent-brand-600" />
                Only items I raised or own
              </label>
              <Button size="sm" variant="ghost" icon={<RotateCcw className="size-3.5" />} onClick={reset}>Reset all filters</Button>
            </div>
          )}
        </Menu>
        <Select value={sort} onChange={(e) => setSort(e.target.value)} className="lg:w-40">
          <option value="received">Newest first</option><option value="oldest">Oldest first</option>
          <option value="priority">Priority</option><option value="target">Target date</option><option value="updated">Recently updated</option>
        </Select>
      </div>

      {q.isPending ? (
        <div className="space-y-2 p-4">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-12" />)}</div>
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : q.data.items.length === 0 ? (
        <EmptyState icon={<Inbox />} title="No support items match" description="Try a different quick view or clear the filters."
          action={<Button variant="secondary" size="sm" onClick={reset}>Clear filters</Button>} />
      ) : (
        <>
          <Table className={cn(q.isFetching && 'opacity-70 transition-opacity')}>
            <thead>
              <tr><Th>SMS ID</Th><Th>Subject</Th><Th>Product</Th><Th>Priority</Th><Th>Status</Th><Th>Responsible</Th><Th>Target</Th><Th>Tracks</Th><Th className="text-right">TAT / hrs</Th></tr>
            </thead>
            <tbody>
              {q.data.items.map((r) => (
                <tr key={r.id} onClick={() => onOpen(r.id)} className="cursor-pointer transition-colors hover:bg-brand-50/40 dark:hover:bg-white/[0.03]">
                  <Td className="whitespace-nowrap">
                    <div className="font-mono text-xs font-semibold text-brand-600 dark:text-brand-300">{r.ref}</div>
                    <div className="text-[11px] text-muted" title={fmtDate(r.receivedAt, 'dd MMM yyyy HH:mm')}>{ago(r.receivedAt)} · {label(r.channel)}</div>
                  </Td>
                  <Td className="max-w-80">
                    <div className="truncate font-medium">{r.subject}</div>
                    <div className="flex items-center gap-1.5 truncate text-[11px] text-muted"><LevelChip level={r.level} />{label(r.category)}{r.contactName ? ` · ${r.contactName}` : ''}</div>
                  </Td>
                  <Td><ProductTag name={r.product} color={r.productColor} code={r.productCode} /></Td>
                  <Td><PriorityBadge priority={r.priority} /></Td>
                  <Td><StatusPill status={r.status} /></Td>
                  <Td className="max-w-44"><PersonCell id={r.assigneeId} name={r.assignee} sub={label(r.team)} /></Td>
                  <Td className="whitespace-nowrap text-xs">
                    {r.targetDate ? <span className={cn(r.overdue ? 'font-semibold text-rose-600 dark:text-rose-400' : 'text-muted')}>{fmtDate(r.targetDate, 'dd MMM')}{r.overdue && ' · late'}</span> : <span className="text-muted">—</span>}
                  </Td>
                  <Td>
                    <div className="flex gap-1">
                      {([['BA', r.baDone], ['Dev', r.devDone], ['QA', r.qaDone]] as const).map(([k, done]) => (
                        <span key={k} className={cn('rounded px-1 text-[10px] font-bold', done ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300' : 'bg-slate-100 text-slate-400 dark:bg-slate-800')}>{k}</span>
                      ))}
                    </div>
                  </Td>
                  <Td className="text-right text-xs whitespace-nowrap tabular">
                    <div className="font-semibold">{hours(r.tatMinutes)}</div>
                    <div className="text-muted">{r.hours ? `${r.hours}h logged` : ''}</div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <Pagination page={page} pageSize={20} total={q.data.total} onPage={setPage} />
        </>
      )}
    </Card>
  )
}
