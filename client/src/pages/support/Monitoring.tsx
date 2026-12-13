import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { subDays } from 'date-fns'
import { Activity, BarChart3, Clock3, Gauge, Layers, Pencil, Plus, Search, ShieldCheck, Trash2, UserCog, Users } from 'lucide-react'
import { api, qs } from '../../lib/api'
import { useAction, useProjects } from '../../lib/queries'
import {
  LEVELS, TEAMS, type SupportLevel, type SupportLevelRow, type SupportMonitoring, type SupportTeam,
} from '../../lib/types/support'
import { cn, fmtDate, isoDate } from '../../lib/utils'
import {
  Badge, Button, Card, CardHeader, ConfirmDialog, EmptyState, ErrorState, Field, Input, Modal, PageHeader, Segmented, Select, Skeleton, Stat,
  Table, Tabs, Td, Th, useDebounced,
} from '../../components/ui'
import { ChartTip, EmployeeSelect, LevelChip, PersonCell, ProductSelect } from './components'
import { axisTick, label, LEVEL_COLORS } from './helpers'

type Tab = 'workload' | 'levels' | 'products' | 'config'
const TABS: Tab[] = ['workload', 'levels', 'products', 'config']

export default function SupportMonitoring() {
  const [params, setParams] = useSearchParams()
  const t = params.get('tab') as Tab | null
  const tab: Tab = t && TABS.includes(t) ? t : 'workload'
  const setTab = (v: Tab) => setParams((p) => { const n = new URLSearchParams(p); n.set('tab', v); return n }, { replace: true })
  const [from, setFrom] = useState(() => isoDate(subDays(new Date(), 29)))
  const [to, setTo] = useState(() => isoDate(new Date()))
  const [product, setProduct] = useState<number | ''>('')
  const preset = (days: number) => { setFrom(isoDate(subDays(new Date(), days - 1))); setTo(isoDate(new Date())) }

  const q = useQuery({
    queryKey: ['support', 'monitoring', from, to, product],
    queryFn: () => api.get<SupportMonitoring>(`/api/support/monitoring${qs({ from, to, projectId: product || undefined })}`),
    placeholderData: keepPreviousData, enabled: tab !== 'config' && !!from && !!to,
  })

  return (
    <div className="space-y-6">
      <PageHeader title="Support monitoring" icon={<Activity />} subtitle="Workload per person, turnaround time per level and closures per product." />

      <Card>
        <div className="px-2 sm:px-3">
          <Tabs value={tab} onChange={setTab} tabs={[
            { value: 'workload', label: 'Workload' }, { value: 'levels', label: 'Level TAT' },
            { value: 'products', label: 'Closed by product' }, { value: 'config', label: 'Support levels' },
          ]} />
        </div>
        {tab !== 'config' && (
          <div className="flex flex-wrap items-end gap-3 border-b border-border p-4">
            <Field label="From"><Input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></Field>
            <Field label="To"><Input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></Field>
            <Field label="Product" className="w-52"><ProductSelect value={product} onChange={setProduct} allLabel="All products" /></Field>
            <div className="flex gap-1.5 pb-0.5">
              {[7, 30, 90].map((d) => <Button key={d} size="sm" variant="ghost" onClick={() => preset(d)}>Last {d}d</Button>)}
            </div>
          </div>
        )}
        <div className="p-4 sm:p-5">
          {tab === 'config' ? <LevelConfig /> : q.isPending ? (
            <div className="space-y-3"><Skeleton className="h-24" /><Skeleton className="h-64" /></div>
          ) : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : (
            <div className={cn(q.isFetching && 'opacity-70 transition-opacity')}>
              {tab === 'workload' && <Workload data={q.data} />}
              {tab === 'levels' && <LevelTat data={q.data} />}
              {tab === 'products' && <ClosedByProduct data={q.data} />}
            </div>
          )}
        </div>
      </Card>
    </div>
  )
}

function Workload({ data }: { data: SupportMonitoring }) {
  const [search, setSearch] = useState('')
  const rows = data.workload.filter((w) => !search || w.name.toLowerCase().includes(search.toLowerCase()))
  const tot = data.workload.reduce((a, w) => ({ assigned: a.assigned + w.assigned, completed: a.completed + w.completed, hours: a.hours + w.hours, overdue: a.overdue + w.overdue }),
    { assigned: 0, completed: 0, hours: 0, overdue: 0 })
  const chart = data.workload.slice(0, 12).map((w) => ({ name: w.name.split(' ')[0], full: w.name, assigned: w.assigned, completed: w.completed, open: w.open }))
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Assigned in range" value={tot.assigned} icon={<Layers />} tone="brand" />
        <Stat label="Completed in range" value={tot.completed} icon={<ShieldCheck />} tone="green" />
        <Stat label="Hours logged" value={Math.round(tot.hours)} icon={<Clock3 />} tone="blue" />
        <Stat label="Overdue now" value={tot.overdue} icon={<Gauge />} tone={tot.overdue ? 'red' : 'green'} />
      </div>
      {chart.length > 0 && (
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chart} margin={{ top: 8, right: 8, left: -18, bottom: 0 }} barGap={2}>
              <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 3" />
              <XAxis dataKey="name" tick={axisTick} tickLine={false} axisLine={false} interval={0} />
              <YAxis allowDecimals={false} tick={axisTick} tickLine={false} axisLine={false} width={36} />
              <Tooltip cursor={{ fill: 'var(--color-surface-2)' }} content={(p) => {
                const r = p.active ? (p.payload?.[0]?.payload as (typeof chart)[number] | undefined) : undefined
                return r ? <ChartTip title={r.full} rows={[{ name: 'Assigned', value: r.assigned, color: '#8b5cf6' }, { name: 'Completed', value: r.completed, color: '#10b981' }, { name: 'Open now', value: r.open, color: '#f59e0b' }]} /> : null
              }} />
              <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="assigned" name="Assigned" fill="#8b5cf6" radius={[4, 4, 0, 0]} maxBarSize={18} />
              <Bar dataKey="completed" name="Completed" fill="#10b981" radius={[4, 4, 0, 0]} maxBarSize={18} />
              <Bar dataKey="open" name="Open now" fill="#f59e0b" radius={[4, 4, 0, 0]} maxBarSize={18} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
      <div className="max-w-xs"><Input icon={<Search />} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find a person…" /></div>
      {rows.length === 0 ? <EmptyState icon={<Users />} title="No workload in this range" /> : (
        <Table className="rounded-2xl border border-border">
          <thead><tr><Th>Person</Th><Th>Level</Th><Th className="text-right">Assigned</Th><Th className="text-right">Completed</Th><Th className="text-right">Open</Th>
            <Th className="text-right">Overdue</Th><Th className="text-right">Critical</Th><Th className="text-right">Hours</Th><Th className="text-right">Avg TAT</Th></tr></thead>
          <tbody>
            {rows.map((w) => (
              <tr key={w.employeeId}>
                <Td className="max-w-56"><PersonCell id={w.employeeId} name={w.name} sub={w.designation} /></Td>
                <Td>{w.level ? <span className="flex items-center gap-1.5"><LevelChip level={w.level} /><span className="text-xs text-muted">{label(w.team)}</span></span> : <span className="text-xs text-muted">—</span>}</Td>
                <Td className="text-right tabular">{w.assigned}</Td>
                <Td className="text-right tabular text-emerald-600 dark:text-emerald-400">{w.completed}</Td>
                <Td className="text-right tabular">{w.open}</Td>
                <Td className="text-right tabular">{w.overdue ? <Badge tone="red">{w.overdue}</Badge> : 0}</Td>
                <Td className="text-right tabular">{w.critical ? <Badge tone="amber">{w.critical}</Badge> : 0}</Td>
                <Td className="text-right tabular">{w.hours}h <span className="text-[11px] text-muted">/ {w.itemsWorked}</span></Td>
                <Td className="text-right tabular">{w.avgTatHours != null ? `${w.avgTatHours}h` : '—'}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </div>
  )
}

function LevelTat({ data }: { data: SupportMonitoring }) {
  const chart = data.levelTat.map((l) => ({ ...l, color: LEVEL_COLORS[l.level] }))
  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {data.levelTat.map((l) => (
          <div key={l.level} className="card relative overflow-hidden p-4">
            <span className="pointer-events-none absolute -top-8 -right-8 size-24 rounded-full opacity-20 blur-2xl" style={{ background: LEVEL_COLORS[l.level] }} />
            <div className="flex items-center justify-between"><LevelChip level={l.level} /><span className="text-xs text-muted">{l.received} received</span></div>
            <div className="mt-3 font-display text-3xl font-extrabold tabular">{l.avgTatHours}<span className="text-base text-muted">h</span></div>
            <div className="text-xs text-muted">avg TAT · client TAT {l.avgClientTatHours}h</div>
            <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
              <div className="rounded-xl bg-amber-50 py-1.5 dark:bg-amber-500/10"><b className="block text-sm tabular">{l.pending}</b>pending</div>
              <div className="rounded-xl bg-emerald-50 py-1.5 dark:bg-emerald-500/10"><b className="block text-sm tabular">{l.completed}</b>done</div>
              <div className="rounded-xl bg-sky-50 py-1.5 dark:bg-sky-500/10"><b className="block text-sm tabular">{l.movedIn}/{l.movedOut}</b>in/out</div>
            </div>
          </div>
        ))}
      </div>
      <Card>
        <CardHeader title="Average TAT by level" subtitle="Hours from received to completed/live" icon={<BarChart3 className="size-4" />} />
        <div className="h-60 px-2 pb-4">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chart} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 3" />
              <XAxis dataKey="level" tick={axisTick} tickLine={false} axisLine={false} />
              <YAxis tick={axisTick} tickLine={false} axisLine={false} width={40} tickFormatter={(v: number) => `${v}h`} />
              <Tooltip cursor={{ fill: 'var(--color-surface-2)' }} content={(p) => {
                const r = p.active ? (p.payload?.[0]?.payload as (typeof chart)[number] | undefined) : undefined
                return r ? <ChartTip title={`Level ${r.level}`} rows={[{ name: 'Avg TAT', value: `${r.avgTatHours}h`, color: r.color }, { name: 'Client TAT', value: `${r.avgClientTatHours}h` }, { name: 'Completed', value: r.completed }]} /> : null
              }} />
              <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="avgTatHours" name="Avg TAT" fill="#8b5cf6" radius={[6, 6, 0, 0]} maxBarSize={36} />
              <Bar dataKey="avgClientTatHours" name="Client TAT" fill="#0ea5e9" radius={[6, 6, 0, 0]} maxBarSize={36} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>
      <Table className="rounded-2xl border border-border">
        <thead><tr><Th>Level</Th><Th className="text-right">Received</Th><Th className="text-right">Critical</Th><Th className="text-right">Pending now</Th><Th className="text-right">Completed</Th>
          <Th className="text-right">Moved in</Th><Th className="text-right">Moved out</Th><Th className="text-right">Avg TAT</Th><Th className="text-right">Client TAT</Th></tr></thead>
        <tbody>
          {data.levelTat.map((l) => (
            <tr key={l.level}>
              <Td><LevelChip level={l.level} /></Td>
              <Td className="text-right tabular">{l.received}</Td><Td className="text-right tabular">{l.critical}</Td><Td className="text-right tabular">{l.pending}</Td>
              <Td className="text-right tabular">{l.completed}</Td><Td className="text-right tabular">{l.movedIn}</Td><Td className="text-right tabular">{l.movedOut}</Td>
              <Td className="text-right font-semibold tabular">{l.avgTatHours}h</Td><Td className="text-right tabular">{l.avgClientTatHours}h</Td>
            </tr>
          ))}
        </tbody>
      </Table>
    </div>
  )
}

function ClosedByProduct({ data }: { data: SupportMonitoring }) {
  if (data.closedByProduct.length === 0) return <EmptyState icon={<BarChart3 />} title="Nothing closed in this range" />
  const total = data.closedByProduct.reduce((a, p) => a + p.closed, 0)
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="Closed per week" subtitle={`${total} items closed ${fmtDate(data.from, 'dd MMM')} – ${fmtDate(data.to, 'dd MMM')}`} icon={<BarChart3 className="size-4" />} />
        <div className="h-72 px-2 pb-4">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data.weekly} margin={{ top: 8, right: 16, left: -16, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 3" />
              <XAxis dataKey="week" tick={axisTick} tickLine={false} axisLine={false} tickFormatter={(v: string) => fmtDate(v, 'dd MMM')} />
              <YAxis allowDecimals={false} tick={axisTick} tickLine={false} axisLine={false} width={36} />
              <Tooltip cursor={{ fill: 'var(--color-surface-2)' }} content={(p) => p.active && p.payload?.length ? (
                <ChartTip title={`Week of ${fmtDate(String(p.label), 'dd MMM')}`} rows={p.payload.map((x) => ({ name: String(x.name), value: String(x.value), color: String(x.color) }))} />
              ) : null} />
              <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
              {data.closedByProduct.map((p) => <Bar key={p.code} dataKey={p.code} name={p.name} stackId="a" fill={p.color} maxBarSize={40} />)}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>
      <Table className="rounded-2xl border border-border">
        <thead><tr><Th>Product</Th><Th className="text-right">Received</Th><Th className="text-right">Closed</Th><Th>Share</Th><Th className="text-right">Avg TAT</Th></tr></thead>
        <tbody>
          {data.closedByProduct.map((p) => (
            <tr key={p.projectId}>
              <Td><span className="flex items-center gap-2 font-medium"><span className="size-2.5 rounded-full" style={{ background: p.color }} />{p.name}</span></Td>
              <Td className="text-right tabular">{p.received}</Td>
              <Td className="text-right font-semibold tabular">{p.closed}</Td>
              <Td className="w-48"><div className="h-2 overflow-hidden rounded-full bg-slate-200/60 dark:bg-white/5"><div className="h-full rounded-full" style={{ width: `${total ? (p.closed / total) * 100 : 0}%`, background: p.color }} /></div></Td>
              <Td className="text-right tabular">{p.avgTatHours}h</Td>
            </tr>
          ))}
        </tbody>
      </Table>
    </div>
  )
}

// ---------------------------------------------------------------- level config
function LevelConfig() {
  const projects = useProjects()
  const q = useQuery({ queryKey: ['support', 'levels'], queryFn: () => api.get<SupportLevelRow[]>('/api/support/levels') })
  const [edit, setEdit] = useState<SupportLevelRow | 'new' | null>(null)
  const [del, setDel] = useState<SupportLevelRow | null>(null)
  const [search, setSearch] = useState('')
  const [lvl, setLvl] = useState<'all' | SupportLevel>('all')
  const s = useDebounced(search)
  const remove = useAction((id: number) => api.del(`/api/support/levels/${id}`), { success: 'Removed', invalidate: [['support']], onSuccess: () => setDel(null) })
  const projName = useMemo(() => new Map((projects.data ?? []).map((p) => [p.id, p.code])), [projects.data])
  const rows = (q.data ?? []).filter((r) => (lvl === 'all' || r.level === lvl) && (!s || r.employee.toLowerCase().includes(s.toLowerCase())))

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-60"><Input icon={<Search />} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search person…" /></div>
          <Segmented size="sm" value={lvl} onChange={setLvl} options={[{ value: 'all', label: 'All' }, ...LEVELS.map((l) => ({ value: l, label: l }))]} />
        </div>
        <Button icon={<Plus className="size-4" />} onClick={() => setEdit('new')}>Add person</Button>
      </div>
      {q.isPending ? <Skeleton className="h-64" /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : rows.length === 0 ? (
        <EmptyState icon={<UserCog />} title="No support levels configured" description="Map employees to L1–L4 so items can be routed and TAT reported per level."
          action={<Button size="sm" onClick={() => setEdit('new')}>Add person</Button>} />
      ) : (
        <Table className="rounded-2xl border border-border">
          <thead><tr><Th>Person</Th><Th>Level</Th><Th>Team</Th><Th>Products</Th><Th>Customer-facing</Th><Th>Status</Th><Th /></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <Td className="max-w-60"><PersonCell id={r.employeeId} name={r.employee} sub={`${r.employeeCode} · ${r.designation}`} /></Td>
                <Td><LevelChip level={r.level} /></Td>
                <Td>{label(r.team)}</Td>
                <Td className="text-xs">{r.productIds.length ? r.productIds.map((id) => projName.get(id) ?? id).join(', ') : <span className="text-muted">All products</span>}</Td>
                <Td>{r.customerFacing ? <Badge tone="brand">Yes</Badge> : <span className="text-xs text-muted">No</span>}</Td>
                <Td>{r.isActive ? <Badge tone="green" dot>Active</Badge> : <Badge tone="gray" dot>Inactive</Badge>}</Td>
                <Td className="text-right whitespace-nowrap">
                  <Button size="icon" variant="ghost" aria-label="Edit" onClick={() => setEdit(r)}><Pencil className="size-4" /></Button>
                  <Button size="icon" variant="ghost" aria-label="Remove" onClick={() => setDel(r)}><Trash2 className="size-4" /></Button>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      {edit && <LevelModal row={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
      <ConfirmDialog open={!!del} onClose={() => setDel(null)} onConfirm={() => del && remove.mutate(del.id)} tone="danger" confirmLabel="Remove"
        loading={remove.isPending} title={`Remove ${del?.employee} from support levels?`} />
    </div>
  )
}

function LevelModal({ row, onClose }: { row: SupportLevelRow | null; onClose: () => void }) {
  const projects = useProjects()
  const [emp, setEmp] = useState<number | null>(row?.employeeId ?? null)
  const [level, setLevel] = useState<SupportLevel>(row?.level ?? 'L1')
  const [team, setTeam] = useState<SupportTeam>(row?.team ?? 'Support')
  const [prods, setProds] = useState<number[]>(row?.productIds ?? [])
  const [facing, setFacing] = useState(row?.customerFacing ?? false)
  const [active, setActive] = useState(row?.isActive ?? true)
  const save = useAction(() => api.put('/api/support/levels', { employeeId: emp, level, team, productIds: prods, customerFacing: facing, isActive: active }), {
    success: 'Support level saved', invalidate: [['support']], onSuccess: onClose,
  })
  return (
    <Modal open onClose={onClose} title={row ? `Edit ${row.employee}` : 'Add support person'}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} disabled={!emp} onClick={() => save.mutate()}>Save</Button></>}>
      <div className="space-y-4">
        {!row && <Field label="Employee" required error={save.error?.field('employeeId')}><EmployeeSelect value={emp} onChange={setEmp} /></Field>}
        <Field label="Support level"><Segmented value={level} onChange={setLevel} options={LEVELS.map((l) => ({ value: l, label: l }))} /></Field>
        <Field label="Team">
          <Select value={team} onChange={(e) => setTeam(e.target.value as SupportTeam)}>{TEAMS.map((t) => <option key={t} value={t}>{label(t)}</option>)}</Select>
        </Field>
        <Field label="Products covered" hint="Leave empty for all products">
          <div className="flex flex-wrap gap-1.5">
            {projects.data?.map((p) => {
              const on = prods.includes(p.id)
              return (
                <button key={p.id} type="button" onClick={() => setProds(on ? prods.filter((x) => x !== p.id) : [...prods, p.id])}
                  className={cn('inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium',
                    on ? 'border-brand-400 bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-200' : 'border-border text-muted')}>
                  <span className="size-2 rounded-full" style={{ background: p.color }} />{p.name}
                </button>
              )
            })}
          </div>
        </Field>
        <label className="flex cursor-pointer items-center gap-2 text-sm"><input type="checkbox" checked={facing} onChange={(e) => setFacing(e.target.checked)} className="size-4 accent-brand-600" />Customer-facing (takes client calls)</label>
        <label className="flex cursor-pointer items-center gap-2 text-sm"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="size-4 accent-brand-600" />Active</label>
      </div>
    </Modal>
  )
}
