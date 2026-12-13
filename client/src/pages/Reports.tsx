import { useMemo, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'
import {
  BarChart3, Building2, CalendarDays, Clock, Download, FileSpreadsheet, Hourglass, LogOut, PieChart as PieIcon, TrendingDown,
  TrendingUp, UserCheck, Users,
} from 'lucide-react'
import { Button, Card, CardHeader, EmptyState, ErrorState, Input, PageHeader, Progress, Skeleton, Stat, Table, Td, Th } from '../components/ui'
import { api } from '../lib/api'
import type { HrReport } from '../lib/types'
import { cn, humanize, isoDate } from '../lib/utils'

/** Categorical order validated for CVD separation (adjacent pairs) — never cycled; extras fold into "Other". */
const PALETTE = ['var(--color-brand-500)', '#14b8a6', '#f59e0b', '#8b5cf6', '#0ea5e9', '#ec4899']
const OTHER = '#64748b'
const BRAND = PALETTE[0]
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const axisTick = { fill: 'var(--color-muted)', fontSize: 11 }

interface TipRow { name: ReactNode; value: ReactNode; color?: string }
function ChartTip({ title, rows }: { title?: ReactNode; rows: TipRow[] }) {
  if (!rows.length) return null
  return (
    <div className="card min-w-40 px-3 py-2 text-xs shadow-lg">
      {title && <div className="mb-1 font-semibold text-fg">{title}</div>}
      {rows.map((r, i) => (
        <div key={i} className="flex items-center justify-between gap-4 py-0.5">
          <span className="flex items-center gap-1.5 text-muted">
            {r.color && <span className="size-2 rounded-full" style={{ background: r.color }} />}
            {r.name}
          </span>
          <span className="font-medium text-fg tabular">{r.value}</span>
        </div>
      ))}
    </div>
  )
}

function LegendRow({ items }: { items: { name: string; color: string }[] }) {
  return (
    <ul className="flex flex-wrap justify-center gap-x-4 gap-y-1 pt-2 text-xs text-muted">
      {items.map((i) => (
        <li key={i.name} className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: i.color }} />{i.name}</li>
      ))}
    </ul>
  )
}

export default function Reports() {
  const q = useQuery({ queryKey: ['reports', 'hr'], queryFn: () => api.get<HrReport>('/api/reports/hr'), staleTime: 60_000 })
  const r = q.data

  return (
    <div>
      <PageHeader title="HR analytics" subtitle="Workforce, attendance and leave insights across the company"
        actions={<ExportBar />} />

      {q.isError ? (
        <Card><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card>
      ) : !r ? <ReportsSkeleton /> : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
            <Stat label="Headcount" value={r.headcount} icon={<Users />} tone="brand" hint="Active employees" />
            <Stat label="Attrition (12 mo)" value={`${r.attritionRate}%`} icon={<TrendingDown />} tone={r.attritionRate > 15 ? 'red' : r.attritionRate > 8 ? 'amber' : 'green'}
              hint={`${r.exitsLast12Months} exit${r.exitsLast12Months === 1 ? '' : 's'} in last 12 months`} />
            <Stat label="Average tenure" value={<>{r.averageTenureYears}<span className="ml-1 text-sm font-medium text-muted">yrs</span></>} icon={<Clock />} tone="blue" />
            <Stat label="On probation" value={r.onProbation} icon={<UserCheck />} tone="violet" />
            <Stat label="On notice" value={r.onNotice} icon={<LogOut />} tone="amber" />
          </div>

          <MovementCard report={r} />

          <div className="grid gap-6 lg:grid-cols-2">
            <DepartmentCard report={r} />
            <AttendanceByDept report={r} />
          </div>

          <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
            <DonutCard title="Gender" icon={<Users className="size-4" />} data={r.byGender} />
            <DonutCard title="Employment type" icon={<FileSpreadsheet className="size-4" />} data={r.byEmploymentType} />
            <DonutCard title="Work mode" icon={<Building2 className="size-4" />} data={r.byWorkMode} />
          </div>

          <LeaveUsageCard report={r} />
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- exports
function ExportBar() {
  const [maxMonth] = useState(() => isoDate(new Date()).slice(0, 7))
  const [month, setMonth] = useState(maxMonth)
  const [busy, setBusy] = useState<'emp' | 'att' | null>(null)

  const run = async (kind: 'emp' | 'att') => {
    setBusy(kind)
    try {
      if (kind === 'emp') {
        await api.download('/api/employees/export', 'employees.csv')
        toast.success('Employee export downloaded')
      } else {
        const [y, m] = month.split('-').map(Number)
        await api.download(`/api/attendance/export?year=${y}&month=${m}`, `attendance-${month}.csv`)
        toast.success('Attendance export downloaded')
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Export failed')
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <Button variant="secondary" icon={<Download className="size-4" />} loading={busy === 'emp'} onClick={() => run('emp')}>Export employees</Button>
      <div className="flex items-center gap-2 rounded-xl border border-border bg-surface p-1 pl-2">
        <label htmlFor="att-month" className="sr-only">Attendance month</label>
        <Input id="att-month" type="month" value={month} max={maxMonth}
          onChange={(e) => e.target.value && setMonth(e.target.value)} className="h-8 w-40 border-0 px-1 focus:ring-0" />
        <Button size="sm" icon={<Download className="size-3.5" />} loading={busy === 'att'} onClick={() => run('att')} disabled={!month}>Export attendance</Button>
      </div>
    </>
  )
}

// ---------------------------------------------------------------- headcount movement (two aligned panels — one axis each)
function MovementCard({ report }: { report: HrReport }) {
  const data = report.movement
  const joiners = data.reduce((s, m) => s + m.joiners, 0)
  const exits = data.reduce((s, m) => s + m.exits, 0)
  const first = data[0]?.headcount ?? 0
  const last = data[data.length - 1]?.headcount ?? 0
  const net = last - first

  return (
    <Card>
      <CardHeader title="Headcount movement" subtitle="Last 12 months" icon={<TrendingUp className="size-4" />}
        action={
          <div className="hidden gap-4 text-right text-xs sm:flex">
            <div><div className="text-muted">Joiners</div><div className="text-sm font-semibold tabular">{joiners}</div></div>
            <div><div className="text-muted">Exits</div><div className="text-sm font-semibold tabular">{exits}</div></div>
            <div><div className="text-muted">Net change</div>
              <div className={cn('text-sm font-semibold tabular', net > 0 ? 'text-emerald-600 dark:text-emerald-400' : net < 0 ? 'text-rose-600 dark:text-rose-400' : '')}>{net > 0 ? '+' : ''}{net}</div></div>
          </div>
        } />
      {data.length === 0 ? <EmptyState title="No movement data" className="py-10" /> : (
        <div className="grid gap-2 px-2 pb-4 lg:grid-cols-2 lg:gap-6">
          <div>
            <h4 className="px-3 text-xs font-medium text-muted">Headcount at month end</h4>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data} margin={{ top: 12, right: 16, left: -12, bottom: 0 }}>
                  <defs>
                    <linearGradient id="rep-hc" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={BRAND} stopOpacity={0.25} />
                      <stop offset="100%" stopColor={BRAND} stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 3" />
                  <XAxis dataKey="month" tick={axisTick} tickLine={false} axisLine={false} minTickGap={12} />
                  <YAxis allowDecimals={false} tick={axisTick} tickLine={false} axisLine={false} width={44} domain={['auto', 'auto']} />
                  <Tooltip cursor={{ stroke: 'var(--color-muted)', strokeDasharray: '3 3' }}
                    content={(p) => {
                      const row = p.active ? (p.payload?.[0]?.payload as HrReport['movement'][number] | undefined) : undefined
                      return row ? <ChartTip title={row.month} rows={[{ name: 'Headcount', value: row.headcount, color: BRAND }]} /> : null
                    }} />
                  <Area type="monotone" dataKey="headcount" stroke={BRAND} strokeWidth={2} fill="url(#rep-hc)" dot={false}
                    activeDot={{ r: 5, strokeWidth: 2, stroke: 'var(--color-surface)' }} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
          <div>
            <h4 className="px-3 text-xs font-medium text-muted">Joiners vs exits</h4>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data} margin={{ top: 12, right: 16, left: -12, bottom: 0 }} barGap={2} barCategoryGap="24%">
                  <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 3" />
                  <XAxis dataKey="month" tick={axisTick} tickLine={false} axisLine={false} minTickGap={12} />
                  <YAxis allowDecimals={false} tick={axisTick} tickLine={false} axisLine={false} width={44} />
                  <Tooltip cursor={{ fill: 'var(--color-surface-2)' }}
                    content={(p) => {
                      const row = p.active ? (p.payload?.[0]?.payload as HrReport['movement'][number] | undefined) : undefined
                      return row ? <ChartTip title={row.month} rows={[
                        { name: 'Joiners', value: row.joiners, color: PALETTE[1] },
                        { name: 'Exits', value: row.exits, color: PALETTE[2] },
                        { name: 'Net', value: `${row.joiners - row.exits > 0 ? '+' : ''}${row.joiners - row.exits}` },
                      ]} /> : null
                    }} />
                  <Bar dataKey="joiners" name="Joiners" fill={PALETTE[1]} radius={[4, 4, 0, 0]} maxBarSize={18} />
                  <Bar dataKey="exits" name="Exits" fill={PALETTE[2]} radius={[4, 4, 0, 0]} maxBarSize={18} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <LegendRow items={[{ name: 'Joiners', color: PALETTE[1] }, { name: 'Exits', color: PALETTE[2] }]} />
          </div>
        </div>
      )}
    </Card>
  )
}

// ---------------------------------------------------------------- department distribution
function DepartmentCard({ report }: { report: HrReport }) {
  const data = report.byDepartment
  const height = Math.max(180, data.length * 34 + 24)
  return (
    <Card>
      <CardHeader title="Department distribution" subtitle={`${data.length} departments`} icon={<BarChart3 className="size-4" />} />
      {data.length === 0 ? <EmptyState title="No departments yet" className="py-10" /> : (
        <div className="px-2 pb-4" style={{ height }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} layout="vertical" margin={{ top: 0, right: 36, left: 0, bottom: 0 }} barCategoryGap={8}>
              <CartesianGrid horizontal={false} stroke="var(--color-border)" strokeDasharray="3 3" />
              <XAxis type="number" allowDecimals={false} tick={axisTick} tickLine={false} axisLine={false} />
              <YAxis type="category" dataKey="name" width={118} tick={axisTick} tickLine={false} axisLine={false} />
              <Tooltip cursor={{ fill: 'var(--color-surface-2)' }}
                content={(p) => {
                  const row = p.active ? (p.payload?.[0]?.payload as HrReport['byDepartment'][number] | undefined) : undefined
                  return row ? <ChartTip title={row.name} rows={[
                    { name: 'Employees', value: row.count, color: BRAND },
                    { name: 'Share', value: `${report.headcount ? Math.round((row.count / report.headcount) * 100) : 0}%` },
                  ]} /> : null
                }} />
              <Bar dataKey="count" fill={BRAND} radius={[0, 4, 4, 0]} maxBarSize={20} label={{ position: 'right', fill: 'var(--color-muted)', fontSize: 11 }} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  )
}

// ---------------------------------------------------------------- attendance by department (table with inline bars)
type SortKey = 'department' | 'lateRate' | 'avgHours'
function SortBtn({ k, sort, onSort, children }: { k: SortKey; sort: SortKey; onSort: (k: SortKey) => void; children: ReactNode }) {
  const active = sort === k
  return (
    <button type="button" onClick={() => onSort(k)} aria-pressed={active}
      className={cn('cursor-pointer uppercase hover:text-fg', active && 'text-brand-600 dark:text-brand-300')}>
      {children}{active && (k === 'department' ? ' ↑' : ' ↓')}
    </button>
  )
}
function AttendanceByDept({ report }: { report: HrReport }) {
  const [sort, setSort] = useState<SortKey>('lateRate')
  const rows = useMemo(() => [...report.attendanceByDepartment].sort((a, b) =>
    sort === 'department' ? a.department.localeCompare(b.department) : b[sort] - a[sort]), [report.attendanceByDepartment, sort])
  const maxLate = Math.max(10, ...rows.map((r) => r.lateRate))


  return (
    <Card className="overflow-hidden">
      <CardHeader title="Attendance by department" subtitle="Last 30 days" icon={<Clock className="size-4" />} />
      {rows.length === 0 ? <EmptyState title="No attendance recorded" description="Data appears once employees start clocking in." className="py-10" /> : (
        <Table>
          <thead>
            <tr>
              <Th><SortBtn k="department" sort={sort} onSort={setSort}>Department</SortBtn></Th>
              <Th className="w-[40%]"><SortBtn k="lateRate" sort={sort} onSort={setSort}>Late rate</SortBtn></Th>
              <Th className="text-right"><SortBtn k="avgHours" sort={sort} onSort={setSort}>Avg hours</SortBtn></Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.department} className="transition-colors hover:bg-surface-2">
                <Td className="font-medium">{r.department}</Td>
                <Td>
                  <div className="flex items-center gap-3">
                    <Progress className="flex-1" value={r.lateRate} max={maxLate}
                      color={r.lateRate >= 20 ? '#f43f5e' : r.lateRate >= 10 ? '#f59e0b' : '#10b981'} />
                    <span className="w-12 text-right text-xs tabular">{r.lateRate}%</span>
                  </div>
                </Td>
                <Td className="text-right tabular">
                  <span className={cn(r.avgHours < 7 && 'text-amber-600 dark:text-amber-400')}>{r.avgHours.toFixed(1)} h</span>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Card>
  )
}

// ---------------------------------------------------------------- donuts
function DonutCard({ title, icon, data }: { title: string; icon: ReactNode; data: { name: string; count: number }[] }) {
  const rows = useMemo(() => {
    const sorted = [...data].sort((a, b) => b.count - a.count)
    const top = sorted.slice(0, PALETTE.length - (sorted.length > PALETTE.length ? 1 : 0))
    const rest = sorted.slice(top.length)
    const out = top.map((d, i) => ({ name: humanize(d.name), count: d.count, color: PALETTE[i] }))
    if (rest.length) out.push({ name: 'Other', count: rest.reduce((s, d) => s + d.count, 0), color: OTHER })
    return out
  }, [data])
  const total = rows.reduce((s, r) => s + r.count, 0)

  return (
    <Card>
      <CardHeader title={title} subtitle="Active employees" icon={icon} />
      {total === 0 ? <EmptyState icon={<PieIcon />} title="No data" className="py-10" /> : (
        <div className="flex items-center gap-5 px-5 pb-5">
          <div className="relative size-36 shrink-0">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Tooltip content={(p) => {
                  const row = p.active ? (p.payload?.[0]?.payload as (typeof rows)[number] | undefined) : undefined
                  return row ? <ChartTip rows={[{ name: row.name, value: `${row.count} · ${Math.round((row.count / total) * 100)}%`, color: row.color }]} /> : null
                }} />
                <Pie data={rows} dataKey="count" nameKey="name" innerRadius="64%" outerRadius="100%" paddingAngle={rows.length > 1 ? 2 : 0}
                  stroke="var(--color-surface)" strokeWidth={2}>
                  {rows.map((r) => <Cell key={r.name} fill={r.color} />)}
                </Pie>
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
              <div><div className="text-lg font-semibold tabular">{total}</div><div className="text-[11px] text-muted">total</div></div>
            </div>
          </div>
          <ul className="min-w-0 flex-1 space-y-2">
            {rows.map((r) => (
              <li key={r.name} className="text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-2"><span className="size-2.5 shrink-0 rounded-sm" style={{ background: r.color }} /><span className="truncate">{r.name}</span></span>
                  <span className="shrink-0 text-xs text-muted tabular">{r.count} · {Math.round((r.count / total) * 100)}%</span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  )
}

// ---------------------------------------------------------------- leave usage (stacked by type)
function LeaveUsageCard({ report }: { report: HrReport }) {
  const { rows, types, total } = useMemo(() => {
    const typeMap = new Map<string, { name: string; color: string; days: number }>()
    for (const l of report.leaveUsage) {
      const t = typeMap.get(l.type) ?? { name: l.type, color: l.color, days: 0 }
      t.days += l.days
      typeMap.set(l.type, t)
    }
    const types = [...typeMap.values()].sort((a, b) => b.days - a.days)
    const rows = MONTHS.map((m, i) => {
      const row: Record<string, number | string> = { month: m }
      for (const t of types) row[t.name] = 0
      for (const l of report.leaveUsage) if (l.month === i + 1) row[l.type] = (row[l.type] as number) + l.days
      return row
    })
    return { rows, types, total: types.reduce((s, t) => s + t.days, 0) }
  }, [report.leaveUsage])

  return (
    <Card>
      <CardHeader title="Leave usage by month" subtitle={`Approved leave days this year · ${total} total`} icon={<CalendarDays className="size-4" />} />
      {types.length === 0 ? (
        <EmptyState icon={<Hourglass />} title="No approved leave yet this year" description="Monthly leave usage by type will show up here." className="py-10" />
      ) : (
        <div className="px-2 pb-4">
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={rows} margin={{ top: 12, right: 16, left: -12, bottom: 0 }} barCategoryGap="28%">
                <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 3" />
                <XAxis dataKey="month" tick={axisTick} tickLine={false} axisLine={false} />
                <YAxis allowDecimals tick={axisTick} tickLine={false} axisLine={false} width={44} />
                <Tooltip cursor={{ fill: 'var(--color-surface-2)' }}
                  content={(p) => {
                    if (!p.active || !p.payload?.length) return null
                    const items = p.payload.filter((x) => Number(x.value) > 0)
                    const sum = items.reduce((s, x) => s + Number(x.value), 0)
                    return <ChartTip title={`${p.label} · ${sum} days`} rows={items.length
                      ? [...items].reverse().map((x) => ({ name: String(x.name), value: `${x.value} d`, color: x.color }))
                      : [{ name: 'No leave', value: '0 d' }]} />
                  }} />
                <Legend content={() => <LegendRow items={types} />} />
                {types.map((t, i) => (
                  <Bar key={t.name} dataKey={t.name} stackId="leave" fill={t.color} stroke="var(--color-surface)" strokeWidth={1}
                    radius={i === types.length - 1 ? [4, 4, 0, 0] : 0} maxBarSize={36} />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </Card>
  )
}

// ---------------------------------------------------------------- skeleton
function ReportsSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading reports">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-20 rounded-2xl" />)}</div>
      <Skeleton className="h-80 rounded-2xl" />
      <div className="grid gap-6 lg:grid-cols-2"><Skeleton className="h-72 rounded-2xl" /><Skeleton className="h-72 rounded-2xl" /></div>
      <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-52 rounded-2xl" />)}</div>
      <Skeleton className="h-80 rounded-2xl" />
    </div>
  )
}
