import { useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import {
  AlarmClock, ArrowDownUp, BarChart3, CheckCircle2, Clock, FolderKanban, Gauge, KanbanSquare, ListTodo, Target, TrendingUp, UserX, Users,
} from 'lucide-react'
import { api, qs } from '../../lib/api'
import { useProjects } from '../../lib/queries'
import type { TaskDashboard } from '../../lib/types/work'
import { cn, fmtDate } from '../../lib/utils'
import { Avatar, Button, Card, CardHeader, EmptyState, ErrorState, PageHeader, Segmented, Select, Skeleton, Stat, Table, Td, Th } from '../../components/ui'
import { ChartTip, LegendRow, ProjectTag, TaskPriorityBadge } from './components'
import { PALETTE, TASK_STATUSES, axisTick, hrs, taskStatusColor, taskStatusLabel } from './shared'

type SortKey = 'name' | 'assigned' | 'completed' | 'overdue' | 'onTimePct' | 'avgDelayDays' | 'hours'

export default function TasksDashboard() {
  const [days, setDays] = useState('90')
  const [projectId, setProjectId] = useState('')
  const { data: projects = [] } = useProjects(true)
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['work', 'tasks', 'dashboard', days, projectId], queryFn: () => api.get<TaskDashboard>(`/api/tasks/dashboard${qs({ days, projectId })}`),
  })
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'assigned', dir: -1 })
  const perf = useMemo(() => {
    const rows = [...(data?.performance ?? [])]
    rows.sort((a, b) => {
      const av = a[sort.key] ?? -1, bv = b[sort.key] ?? -1
      return (typeof av === 'string' ? av.localeCompare(bv as string) : (av as number) - (bv as number)) * sort.dir
    })
    return rows
  }, [data, sort])
  const sortBy = (key: SortKey) => setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : key === 'name' ? 1 : -1 }))
  const sortTh = (k: SortKey, children: ReactNode, className?: string) => (
    <Th className={className}>
      <button type="button" onClick={() => sortBy(k)} className={cn('inline-flex cursor-pointer items-center gap-1 uppercase', sort.key === k && 'text-brand-600 dark:text-brand-300')}>
        {children}<ArrowDownUp className="size-3 opacity-60" />
      </button>
    </Th>
  )

  const t = data?.totals
  const projectRows = (data?.byProject ?? []).map((p) => ({ ...p, ...p.counts, label: p.projectCode }))

  return (
    <div className="space-y-6">
      <PageHeader icon={<Gauge />} title="Task dashboard" subtitle="Delivery health across your team's projects."
        actions={<Link to="/tasks"><Button variant="secondary" icon={<KanbanSquare className="size-4" />}>Task board</Button></Link>}>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Segmented size="sm" value={days} onChange={setDays} options={[{ value: '30', label: '30 days' }, { value: '90', label: '90 days' }, { value: '180', label: '6 months' }]} />
          <Select className="h-8 w-auto text-xs" value={projectId} onChange={(e) => setProjectId(e.target.value)} aria-label="Project">
            <option value="">All projects</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </div>
      </PageHeader>

      {error ? <Card><ErrorState error={error} onRetry={refetch} /></Card> : <>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
          {isLoading || !t ? Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-[86px] rounded-3xl" />) : <>
            <Stat label="Open tasks" value={t.open} icon={<ListTodo />} tone="brand" hint={`${t.inProgress} in progress · ${t.onHold} on hold`} />
            <Stat label="Overdue" value={t.overdue} icon={<AlarmClock />} tone="red" />
            <Stat label="Unassigned" value={t.unassigned} icon={<UserX />} tone="amber" />
            <Stat label="Completed" value={t.completed} icon={<CheckCircle2 />} tone="green" hint={`in ${data.days} days`} />
            <Stat label="On-time" value={t.onTimePct !== null ? `${t.onTimePct}%` : '—'} icon={<Target />} tone="violet" />
            <Stat label="Hours logged" value={Number(t.hours)} icon={<Clock />} tone="blue" />
          </>}
        </div>

        <div className="grid gap-6 xl:grid-cols-5">
          <Card className="xl:col-span-3">
            <CardHeader title="Projects × status" subtitle="All tasks in the period, stacked by status" icon={<FolderKanban className="size-4" />} />
            {isLoading ? <Skeleton className="mx-5 mb-5 h-64" /> : projectRows.length === 0 ? <EmptyState title="No tasks in this period" className="py-10" /> : <>
              <div className="px-2" style={{ height: Math.max(180, projectRows.length * 44 + 30) }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={projectRows} layout="vertical" margin={{ top: 4, right: 20, left: 0, bottom: 0 }} barCategoryGap={10}>
                    <CartesianGrid horizontal={false} stroke="var(--color-border)" strokeDasharray="3 3" />
                    <XAxis type="number" allowDecimals={false} tick={axisTick} tickLine={false} axisLine={false} />
                    <YAxis type="category" dataKey="label" tick={axisTick} tickLine={false} axisLine={false} width={72} />
                    <Tooltip cursor={{ fill: 'var(--color-surface-2)' }} content={(p) => {
                      const r = p.active ? (p.payload?.[0]?.payload as (typeof projectRows)[number] | undefined) : undefined
                      return r ? <ChartTip title={r.project} rows={[
                        ...TASK_STATUSES.filter((s) => r.counts[s] > 0).map((s) => ({ name: taskStatusLabel(s), value: r.counts[s], color: taskStatusColor[s] })),
                        ...(r.overdue ? [{ name: 'Overdue', value: r.overdue, color: '#f43f5e' }] : []),
                      ]} /> : null
                    }} />
                    {TASK_STATUSES.map((s, i) => (
                      <Bar key={s} dataKey={s} stackId="a" fill={taskStatusColor[s]} maxBarSize={22}
                        radius={i === TASK_STATUSES.length - 1 ? [0, 4, 4, 0] : 0} />
                    ))}
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <LegendRow items={TASK_STATUSES.map((s) => ({ name: taskStatusLabel(s), color: taskStatusColor[s] as string }))} />
              <div className="h-4" />
            </>}
          </Card>

          <Card className="xl:col-span-2">
            <CardHeader title="Completion trend" subtitle="Created vs completed per week" icon={<TrendingUp className="size-4" />} />
            <div className="h-64 px-2">
              {isLoading || !data ? <Skeleton className="mx-3 h-full" /> : (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data.trend} margin={{ top: 8, right: 16, left: -14, bottom: 0 }}>
                    <defs>
                      <linearGradient id="td-done" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={PALETTE[1]} stopOpacity={0.3} /><stop offset="100%" stopColor={PALETTE[1]} stopOpacity={0} /></linearGradient>
                    </defs>
                    <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 3" />
                    <XAxis dataKey="week" tick={axisTick} tickLine={false} axisLine={false} tickFormatter={(w: string) => fmtDate(w, 'dd MMM')} minTickGap={16} />
                    <YAxis allowDecimals={false} tick={axisTick} tickLine={false} axisLine={false} width={40} />
                    <Tooltip cursor={{ stroke: 'var(--color-muted)', strokeDasharray: '3 3' }} content={(p) => {
                      const r = p.active ? (p.payload?.[0]?.payload as TaskDashboard['trend'][number] | undefined) : undefined
                      return r ? <ChartTip title={`Week of ${fmtDate(r.week, 'dd MMM')}`} rows={[{ name: 'Created', value: r.created, color: PALETTE[0] }, { name: 'Completed', value: r.completed, color: PALETTE[1] }]} /> : null
                    }} />
                    <Area type="monotone" dataKey="completed" stroke={PALETTE[1]} strokeWidth={2} fill="url(#td-done)" />
                    <Area type="monotone" dataKey="created" stroke={PALETTE[0]} strokeWidth={2} strokeDasharray="5 4" fill="none" />
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </div>
            <LegendRow items={[{ name: 'Created', color: PALETTE[0] }, { name: 'Completed', color: PALETTE[1] }]} />
            <div className="h-4" />
          </Card>
        </div>

        <div className="grid gap-6 xl:grid-cols-2">
          <Card>
            <CardHeader title="Most delayed" subtitle="Open tasks furthest past their target date" icon={<AlarmClock className="size-4" />} />
            {isLoading ? <Skeleton className="mx-5 mb-5 h-56" /> : !data?.topDelayed.length ? <EmptyState icon={<CheckCircle2 />} title="Nothing overdue" description="Every open task is within its target date." className="py-10" /> : (
              <ul className="divide-y divide-border border-t border-border">
                {data.topDelayed.map((d) => (
                  <li key={d.id}>
                    <Link to={`/tasks?task=${d.id}`} className="flex items-center gap-3 px-5 py-3 transition-colors hover:bg-brand-50/40 dark:hover:bg-white/[0.03]">
                      <div className="grid w-14 shrink-0 place-items-center rounded-xl bg-rose-50 py-1.5 text-rose-600 dark:bg-rose-500/10 dark:text-rose-300">
                        <span className="font-display text-lg leading-none font-extrabold tabular">{d.daysLate}</span><span className="text-[10px]">days late</span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold">{d.title}</div>
                        <div className="flex items-center gap-2 text-xs text-muted"><span className="font-mono">{d.refNo}</span><ProjectTag name={d.project} color={d.color} /></div>
                      </div>
                      <div className="hidden flex-col items-end gap-1 sm:flex"><TaskPriorityBadge p={d.priority} /><span className="text-xs text-muted">{d.assignee ?? 'Unassigned'}</span></div>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <CardHeader title="Hours by person" subtitle={`Work logged in the last ${days} days`} icon={<BarChart3 className="size-4" />} />
            {isLoading ? <Skeleton className="mx-5 mb-5 h-56" /> : !data?.hoursByPerson.length ? <EmptyState title="No work logged" className="py-10" /> : (
              <div className="px-2 pb-4" style={{ height: data.hoursByPerson.length * 30 + 20 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.hoursByPerson.map((h) => ({ ...h, hours: Number(h.hours) }))} layout="vertical" margin={{ top: 0, right: 40, left: 0, bottom: 0 }} barCategoryGap={6}>
                    <XAxis type="number" hide />
                    <YAxis type="category" dataKey="name" tick={axisTick} tickLine={false} axisLine={false} width={120} />
                    <Tooltip cursor={{ fill: 'var(--color-surface-2)' }} content={(p) => {
                      const r = p.active ? (p.payload?.[0]?.payload as { name: string; hours: number } | undefined) : undefined
                      return r ? <ChartTip title={r.name} rows={[{ name: 'Hours', value: hrs(r.hours), color: PALETTE[4] }]} /> : null
                    }} />
                    <Bar dataKey="hours" fill={PALETTE[4]} radius={[0, 4, 4, 0]} maxBarSize={16} label={{ position: 'right', fill: 'var(--color-muted)', fontSize: 11, formatter: (v: unknown) => hrs(Number(v)) }} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </Card>
        </div>

        <Card>
          <CardHeader title="Task performance" subtitle="Per assignee, for tasks active in the period" icon={<Users className="size-4" />} />
          {isLoading ? <Skeleton className="mx-5 mb-5 h-64" /> : perf.length === 0 ? <EmptyState title="No assigned tasks" className="py-10" /> : (
            <Table>
              <thead><tr>
                {sortTh('name', 'Employee')}{sortTh('assigned', 'Assigned', 'text-right')}{sortTh('completed', 'Completed', 'text-right')}
                {sortTh('overdue', 'Overdue', 'text-right')}{sortTh('onTimePct', 'On-time')}{sortTh('avgDelayDays', 'Avg delay', 'text-right')}
                {sortTh('hours', 'Hours (est.)', 'text-right')}
              </tr></thead>
              <tbody>
                {perf.map((p) => (
                  <tr key={p.employeeId} className="hover:bg-brand-50/30 dark:hover:bg-white/[0.02]">
                    <Td><span className="flex items-center gap-2"><Avatar name={p.name} id={p.employeeId} size="sm" /><span className="font-medium">{p.name}</span></span></Td>
                    <Td className="text-right tabular">{p.assigned}</Td>
                    <Td className="text-right tabular">{p.completed}</Td>
                    <Td className={cn('text-right tabular', p.overdue > 0 && 'font-semibold text-rose-600 dark:text-rose-400')}>{p.overdue}</Td>
                    <Td className="w-48">
                      {p.onTimePct === null ? <span className="text-xs text-muted">—</span> : (
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-white/5">
                            <div className="h-full rounded-full" style={{ width: `${p.onTimePct}%`, background: p.onTimePct >= 80 ? '#10b981' : p.onTimePct >= 50 ? '#f59e0b' : '#f43f5e' }} />
                          </div>
                          <span className="w-9 text-right text-xs font-semibold tabular">{p.onTimePct}%</span>
                        </div>
                      )}
                    </Td>
                    <Td className="text-right tabular">{p.avgDelayDays > 0 ? `${p.avgDelayDays}d` : <span className="text-muted">0d</span>}</Td>
                    <Td className="text-right tabular">{hrs(Number(p.hours))} <span className="text-muted">({hrs(Number(p.estimated))})</span></Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      </>}
    </div>
  )
}


