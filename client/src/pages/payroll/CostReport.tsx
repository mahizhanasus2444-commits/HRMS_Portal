import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Building2, Clock3, FolderKanban, Gauge, Info, PieChart as PieIcon, Search, Users, Wallet } from 'lucide-react'
import { api } from '../../lib/api'
import type { CostReport as CostData } from '../../lib/types/payroll'
import { Badge, Card, CardHeader, EmptyState, ErrorState, Input, PageHeader, Progress, Segmented, Skeleton, Stat, Table, Td, Th } from '../../components/ui'
import { MonthNav } from './components'
import { fmtNum, inr, inr0, inrShort, monthLabel, shiftMonth } from './format'

const PALETTE = ['#7c5cff', '#22c1a4', '#f59e0b', '#0ea5e9', '#ec4899', '#64748b', '#a855f7', '#14b8a6']

export default function CostReport() {
  const [params, setParams] = useSearchParams()
  const [now] = useState(() => new Date())
  const def = shiftMonth(now.getFullYear(), now.getMonth() + 1, -1)
  const year = Number(params.get('year')) || def.year
  const month = Number(params.get('month')) || def.month
  const [view, setView] = useState<'department' | 'project'>('department')
  const [search, setSearch] = useState('')

  const q = useQuery({
    queryKey: ['payroll', 'cost', year, month], placeholderData: keepPreviousData,
    queryFn: () => api.get<CostData>(`/api/payroll/cost?year=${year}&month=${month}`),
  })
  const d = q.data
  const s = search.trim().toLowerCase()
  const depts = useMemo(() => (d?.byDepartment ?? []).filter((x) => x.department.toLowerCase().includes(s)), [d, s])
  const projects = useMemo(() => (d?.byProject ?? []).filter((x) => x.name.toLowerCase().includes(s) || x.code.toLowerCase().includes(s)), [d, s])
  const maxCost = Math.max(1, ...depts.map((x) => x.cost))

  return (
    <div>
      <PageHeader title="Cost report" subtitle="Salary cost against hours logged in timesheets — by department and project" icon={<PieIcon />}
        actions={<MonthNav year={year} month={month} onChange={(v) => setParams({ year: String(v.year), month: String(v.month) }, { replace: true })}
          max={{ year: now.getFullYear(), month: now.getMonth() + 1 }} />} />

      {q.isLoading ? <div className="grid gap-4 sm:grid-cols-4">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-24 rounded-2xl" />)}</div>
        : q.isError || !d ? <ErrorState error={q.error} onRetry={() => q.refetch()} />
        : (
          <>
            <div className="mb-2 flex items-center gap-2 text-xs text-muted"><Info className="size-3.5" /> Cost basis: <Badge tone={d.basis.startsWith('Published') ? 'green' : 'amber'}>{d.basis}</Badge> for {monthLabel(d.year, d.month)}</div>
            <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
              <Stat label="Total monthly cost" value={inrShort(d.totalCost)} icon={<Wallet />} tone="brand" hint={inr0(d.totalCost)} />
              <Stat label="Headcount" value={d.headcount} icon={<Users />} tone="violet" />
              <Stat label="Hours logged" value={Math.round(d.totalHours)} icon={<Clock3 />} tone="blue" hint="Timesheet entries this month" />
              <Stat label="Cost per hour" value={d.costPerHour ? inr0(d.costPerHour) : '—'} icon={<Gauge />} tone="green" hint={`${inrShort(d.unallocatedCost)} not on any timesheet`} />
            </div>

            <div className="mb-4 flex flex-wrap items-center gap-2">
              <Segmented value={view} onChange={setView} options={[
                { value: 'department', label: <span className="inline-flex items-center gap-1.5"><Building2 className="size-4" /> Departments</span> },
                { value: 'project', label: <span className="inline-flex items-center gap-1.5"><FolderKanban className="size-4" /> Projects</span> },
              ]} />
              <div className="min-w-48 flex-1 sm:max-w-xs"><Input icon={<Search />} placeholder={`Search ${view}s…`} value={search} onChange={(e) => setSearch(e.target.value)} /></div>
            </div>

            {view === 'department' ? (
              <div className="grid gap-6 xl:grid-cols-[1fr_420px]">
                <Card>
                  <CardHeader title="By department" subtitle="Monthly cost, hours from timesheets, and cost per logged hour" icon={<Building2 className="size-4.5" />} />
                  {depts.length === 0 ? <EmptyState title="No departments match" /> : (
                    <Table>
                      <thead><tr><Th>Department</Th><Th className="text-right">People</Th><Th>Cost</Th><Th className="text-right">Hours</Th><Th className="text-right">Cost / hour</Th></tr></thead>
                      <tbody>
                        {depts.map((x) => (
                          <tr key={x.department}>
                            <Td className="font-medium">{x.department}</Td>
                            <Td className="text-right tabular">{x.headcount}<div className="text-[11px] text-muted">{x.logging} logging time</div></Td>
                            <Td className="min-w-48"><div className="mb-1 font-semibold tabular">{inr0(x.cost)}</div><Progress value={x.cost} max={maxCost} /></Td>
                            <Td className="text-right tabular">{x.hours ? fmtNum(x.hours) : '—'}</Td>
                            <Td className="text-right font-semibold tabular">{x.costPerHour ? inr(x.costPerHour) : <span className="text-xs font-normal text-muted">No timesheets</span>}</Td>
                          </tr>
                        ))}
                      </tbody>
                    </Table>
                  )}
                </Card>
                <Card>
                  <CardHeader title="Cost share" subtitle="Share of monthly salary cost" icon={<PieIcon className="size-4.5" />} />
                  <div className="h-80 px-2 pb-4">
                    {depts.length === 0 ? <EmptyState title="No data" /> : (
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie data={depts} dataKey="cost" nameKey="department" innerRadius={70} outerRadius={110} paddingAngle={2} stroke="none">
                            {depts.map((x, i) => <Cell key={x.department} fill={PALETTE[i % PALETTE.length]} />)}
                          </Pie>
                          <Tooltip formatter={(v) => inr0(Number(v))} contentStyle={{ borderRadius: 12 }} />
                        </PieChart>
                      </ResponsiveContainer>
                    )}
                  </div>
                </Card>
              </div>
            ) : (
              <div className="grid gap-6 xl:grid-cols-[1fr_420px]">
                <Card>
                  <CardHeader title="By project" subtitle="Each person's monthly cost is split across projects in proportion to their logged hours" icon={<FolderKanban className="size-4.5" />} />
                  {projects.length === 0 ? <EmptyState icon={<FolderKanban />} title="No project hours" description="No timesheet hours were logged for this month." /> : (
                    <Table>
                      <thead><tr><Th>Project</Th><Th className="text-right">People</Th><Th className="text-right">Hours</Th><Th className="text-right">Allocated cost</Th><Th className="text-right">Cost / hour</Th></tr></thead>
                      <tbody>
                        {projects.map((x) => (
                          <tr key={x.projectId}>
                            <Td><div className="flex items-center gap-2"><span className="size-2.5 rounded-full" style={{ background: x.color }} /><span className="font-medium">{x.name}</span><span className="text-xs text-muted">{x.code}</span></div></Td>
                            <Td className="text-right tabular">{x.people}</Td>
                            <Td className="text-right tabular">{fmtNum(x.hours)}</Td>
                            <Td className="text-right font-semibold tabular">{inr0(x.cost)}</Td>
                            <Td className="text-right tabular">{inr(x.costPerHour)}</Td>
                          </tr>
                        ))}
                      </tbody>
                    </Table>
                  )}
                </Card>
                <Card>
                  <CardHeader title="Allocated cost" subtitle="Per project" icon={<Wallet className="size-4.5" />} />
                  <div className="h-80 px-3 pb-4">
                    {projects.length === 0 ? <EmptyState title="No data" /> : (
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={projects} layout="vertical" margin={{ top: 4, right: 12, left: 8, bottom: 0 }}>
                          <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="currentColor" className="text-border" />
                          <XAxis type="number" tickLine={false} axisLine={false} fontSize={11} tickFormatter={(v: number) => inrShort(v)} />
                          <YAxis type="category" dataKey="code" tickLine={false} axisLine={false} fontSize={11} width={70} />
                          <Tooltip formatter={(v) => inr0(Number(v))} contentStyle={{ borderRadius: 12 }} cursor={{ fill: 'rgb(124 92 255 / 0.06)' }} />
                          <Bar dataKey="cost" name="Cost" radius={[0, 6, 6, 0]}>{projects.map((x) => <Cell key={x.projectId} fill={x.color} />)}</Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    )}
                  </div>
                </Card>
              </div>
            )}
          </>
        )}
    </div>
  )
}
