import { useMemo, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { endOfMonth, startOfMonth } from 'date-fns'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import {
  AlarmClock, ArrowDown, ArrowUp, BadgeIndianRupee, Cake, CalendarClock, Clock4, Download, FileBarChart2, Hourglass, LogOut, MoonStar, Search, Users,
} from 'lucide-react'
import { api, qs } from '../../lib/api'
import { useDepartments } from '../../lib/queries'
import { useAuth } from '../../lib/auth'
import type { ReportColumn, ReportKey, ReportRow, ReportTable } from '../../lib/types/attendance-ops'
import { cn, fmtDate, isoDate } from '../../lib/utils'
import { Badge, Button, Card, EmptyState, ErrorState, Input, PageHeader, Segmented, Select, Skeleton, Stat, StatusBadge, Tabs, useDebounced } from '../../components/ui'
import { EmployeeSelect, MonthNav } from './components'
import { fmtMins, fmtNum } from './meta'

type Period = 'month' | 'range' | 'year' | 'none' | 'calendar-month'
const REPORTS: { value: ReportKey; label: string; icon: ReactNode; period: Period; description: string }[] = [
  { value: 'monthly', label: 'Monthly summary', icon: <FileBarChart2 />, period: 'month', description: 'Working days, presence, leave, LOP, lates and hours per employee.' },
  { value: 'late', label: 'Late coming', icon: <AlarmClock />, period: 'month', description: 'Every arrival after shift start + grace, with waivers.' },
  { value: 'early', label: 'Early going', icon: <LogOut />, period: 'month', description: 'Out-punches before the shift end.' },
  { value: 'below-hours', label: 'Below working hours', icon: <Hourglass />, period: 'month', description: 'Days worked under 8 hours, with permission / leave context.' },
  { value: 'overtime', label: 'Late sitting / overtime', icon: <MoonStar />, period: 'month', description: 'Approved late sittings and days worked ≥ 90 min past shift end.' },
  { value: 'lop', label: 'LOP', icon: <BadgeIndianRupee />, period: 'year', description: 'Loss-of-pay days per employee per month (LOP leave + unexplained absence).' },
  { value: 'service-age', label: 'Service & age', icon: <Users />, period: 'none', description: 'Headcount by years of service and age band.' },
  { value: 'birthdays', label: 'Birthdays & anniversaries', icon: <Cake />, period: 'calendar-month', description: 'Celebrations in the selected month.' },
]

export default function AttendanceReports() {
  const { isHr } = useAuth()
  const [params, setParams] = useSearchParams()
  const raw = params.get('report') as ReportKey | null
  const report: ReportKey = raw && REPORTS.some((r) => r.value === raw) ? raw : 'monthly'
  const def = REPORTS.find((r) => r.value === report)!
  const setReport = (r: ReportKey) => setParams((p) => { const n = new URLSearchParams(p); n.set('report', r); return n }, { replace: true })

  const [now] = useState(() => new Date())
  const [month, setMonth] = useState(() => startOfMonth(now))
  const [mode, setMode] = useState<'month' | 'range'>('month')
  const [from, setFrom] = useState(isoDate(startOfMonth(now)))
  const [to, setTo] = useState(isoDate(now))
  const [year, setYear] = useState(now.getFullYear())
  const [dept, setDept] = useState('')
  const [emp, setEmp] = useState<number | null>(null)
  const [search, setSearch] = useState('')
  const [exporting, setExporting] = useState(false)
  const depts = useDepartments()

  const filters = useMemo(() => {
    const base = { departmentId: dept, employeeId: emp }
    if (def.period === 'year') return { ...base, year }
    if (def.period === 'calendar-month') return { ...base, year: month.getFullYear(), month: month.getMonth() + 1 }
    if (def.period === 'none') return base
    return mode === 'month' ? { ...base, from: isoDate(month), to: isoDate(endOfMonth(month)) } : { ...base, from, to }
  }, [def.period, dept, emp, year, month, mode, from, to])

  const q = useQuery({
    queryKey: ['attendance-ops', 'report', report, filters],
    queryFn: () => api.get<ReportTable>(`/api/attendance-reports/${report}${qs(filters)}`),
    placeholderData: keepPreviousData,
  })

  const exportCsv = async () => {
    setExporting(true)
    try { await api.download(`/api/attendance-reports/${report}${qs({ ...filters, format: 'csv' })}`, `attendance-${report}.csv`) }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Export failed') }
    finally { setExporting(false) }
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Attendance reports" icon={<FileBarChart2 />}
        subtitle={isHr ? 'Company-wide attendance analytics with CSV export.' : 'Attendance analytics for your team.'}
        actions={<Button variant="secondary" icon={<Download className="size-4" />} loading={exporting} disabled={!q.data} onClick={exportCsv}>Export CSV</Button>} />

      <Card>
        <div className="px-2 sm:px-3"><Tabs value={report} onChange={(r) => { setReport(r); setSearch('') }} tabs={REPORTS.map((r) => ({ value: r.value, label: r.label }))} /></div>
        <div className="flex flex-col gap-3 px-4 py-3 sm:px-5 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            {(def.period === 'month') && <Segmented size="sm" value={mode} onChange={setMode} options={[{ value: 'month', label: 'Month' }, { value: 'range', label: 'Date range' }]} />}
            {(def.period === 'calendar-month' || (def.period === 'month' && mode === 'month')) && <MonthNav value={month} onChange={setMonth} now={now} />}
            {def.period === 'month' && mode === 'range' && (
              <>
                <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-8 w-38 text-xs" aria-label="From" />
                <span className="text-muted">–</span>
                <Input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className="h-8 w-38 text-xs" aria-label="To" />
              </>
            )}
            {def.period === 'year' && (
              <Select value={year} onChange={(e) => setYear(Number(e.target.value))} className="h-8 w-28 text-xs" aria-label="Year">
                {[0, 1, 2].map((i) => <option key={i} value={now.getFullYear() - i}>{now.getFullYear() - i}</option>)}
              </Select>
            )}
            {isHr && (
              <Select value={dept} onChange={(e) => setDept(e.target.value)} className="h-8 w-44 text-xs" aria-label="Department">
                <option value="">All departments</option>
                {(depts.data ?? []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </Select>
            )}
            <div className="w-60"><EmployeeSelect value={emp} onChange={setEmp} allowAll="All employees" className="h-8 text-xs" /></div>
          </div>
          <div className="w-full xl:w-56"><Input icon={<Search />} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Filter rows…" className="h-8" /></div>
        </div>
        <p className="px-4 pb-3 text-xs text-muted sm:px-5">{def.description}{q.data && def.period !== 'none' && ` · ${fmtDate(q.data.from)} – ${fmtDate(q.data.to)}`}</p>
      </Card>

      {q.data && <Highlights report={report} data={q.data} />}

      <Card className={cn('overflow-hidden transition-opacity', q.isPlaceholderData && 'opacity-60')}>
        {q.isPending ? (
          <div className="space-y-2 p-5">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-9" />)}</div>
        ) : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : <ReportGrid data={q.data} search={search} />}
      </Card>
    </div>
  )
}

// ---------------- highlights per report ----------------
const axisTick = { fill: 'var(--color-muted)', fontSize: 11 }

function Highlights({ report, data }: { report: ReportKey; data: ReportTable }) {
  const t = data.totals ?? {}
  const n = (k: string) => Number(t[k] ?? 0)
  if (report === 'monthly') {
    return (
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <Stat label="Employees" value={data.rows.length} icon={<Users />} />
        <Stat label="Present days" value={n('present')} icon={<CalendarClock />} tone="green" />
        <Stat label="Absent / LOP" value={`${fmtNum(n('absent'))} / ${fmtNum(n('lop'))}`} icon={<BadgeIndianRupee />} tone="red" />
        <Stat label="Late arrivals" value={n('late')} hint={`${fmtNum(n('lateLeave'))} day(s) late leave`} icon={<AlarmClock />} tone="amber" />
        <Stat label="Hours worked" value={Math.round(n('worked') / 60)} hint={`avg ${fmtMins(n('avgWorked'))} / day`} icon={<Clock4 />} tone="violet" />
      </div>
    )
  }
  if (report === 'late' && data.summary?.topLate?.length) {
    return (
      <Card className="p-5">
        <div className="mb-3 text-sm font-semibold">Most late arrivals</div>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
          {data.summary.topLate.slice(0, 5).map((p) => (
            <div key={p.employee} className="rounded-xl bg-surface-2/70 p-3">
              <div className="truncate text-sm font-medium">{p.employee}</div>
              <div className="font-display text-2xl font-extrabold tabular">{p.late}</div>
              <div className="text-xs text-muted">{p.waived} waived · {fmtNum(p.lateLeave)}d late leave · {p.residual} residual</div>
            </div>
          ))}
        </div>
      </Card>
    )
  }
  if (report === 'service-age' && data.summary?.service) {
    return (
      <div className="grid gap-6 lg:grid-cols-2">
        <BucketChart title={`Years of service · avg ${data.summary.avgService ?? 0} yrs`} data={data.summary.service} color="var(--color-brand-500)" />
        <BucketChart title={`Age · avg ${data.summary.avgAge ?? 0} yrs`} data={data.summary.age ?? []} color="#d946ef" />
      </div>
    )
  }
  return null
}

function BucketChart({ title, data, color }: { title: string; data: { bucket: string; count: number }[]; color: string }) {
  return (
    <Card className="p-5">
      <div className="mb-2 text-sm font-semibold">{title}</div>
      <div className="h-48">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 3" />
            <XAxis dataKey="bucket" tick={axisTick} tickLine={false} axisLine={false} />
            <YAxis allowDecimals={false} tick={axisTick} tickLine={false} axisLine={false} />
            <Tooltip cursor={{ fill: 'var(--color-surface-2)' }} contentStyle={{ borderRadius: 12, border: '1px solid var(--color-border)', background: 'var(--color-surface)', fontSize: 12 }} />
            <Bar dataKey="count" name="Employees" fill={color} radius={[6, 6, 0, 0]} maxBarSize={44} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Card>
  )
}

// ---------------- generic report grid ----------------
const NUMERIC = new Set(['number', 'minutes'])

function ReportGrid({ data, search }: { data: ReportTable; search: string }) {
  const term = useDebounced(search, 150).trim().toLowerCase()
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null)
  const rows = useMemo(() => {
    let list = data.rows
    if (term) list = list.filter((r) => data.columns.some((c) => String(r[c.key] ?? '').toLowerCase().includes(term)))
    if (sort) list = [...list].sort((a, b) => {
      const x = a[sort.key], y = b[sort.key]
      if (x == null) return 1
      if (y == null) return -1
      return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))) * sort.dir
    })
    return list
  }, [data, term, sort])

  if (data.rows.length === 0) return <EmptyState icon={<FileBarChart2 />} title="No data for these filters" description="Try another period, department or employee." />
  const toggle = (key: string) => setSort((s) => (s?.key === key ? (s.dir === 1 ? { key, dir: -1 } : null) : { key, dir: 1 }))

  return (
    <div>
      <div className="flex items-center justify-between px-5 py-3">
        <div className="text-sm font-semibold">{data.title}</div>
        <div className="text-xs text-muted tabular">{rows.length} of {data.rows.length} rows</div>
      </div>
      <div className="max-h-[68vh] overflow-auto border-t border-border">
        <table className="w-full border-separate border-spacing-0 text-sm">
          <thead>
            <tr>
              {data.columns.map((c, i) => (
                <th key={c.key} onClick={() => toggle(c.key)}
                  className={cn('sticky top-0 z-10 cursor-pointer border-b border-border bg-surface-2 px-3 py-2.5 text-left text-[11px] font-semibold tracking-[0.06em] whitespace-nowrap text-muted uppercase select-none hover:text-fg',
                    NUMERIC.has(c.kind) && 'text-right', i === 0 && 'left-0 z-20')}>
                  <span className="inline-flex items-center gap-1">{c.label}{sort?.key === c.key && (sort.dir === 1 ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="hover:bg-surface-2/60">
                {data.columns.map((c, j) => (
                  <td key={c.key} className={cn('border-b border-border px-3 py-2 whitespace-nowrap', NUMERIC.has(c.kind) && 'text-right tabular', j === 0 && 'sticky left-0 bg-surface')}>
                    <Cell col={c} row={r} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          {data.totals && (
            <tfoot>
              <tr>
                {data.columns.map((c, j) => (
                  <td key={c.key} className={cn('sticky bottom-0 border-t-2 border-brand-200 bg-brand-50 px-3 py-2.5 font-semibold whitespace-nowrap dark:border-brand-500/30 dark:bg-[color-mix(in_srgb,var(--color-brand-500)_14%,var(--color-surface))]',
                    NUMERIC.has(c.kind) && 'text-right tabular', j === 0 && 'left-0 z-10')}>
                    {data.totals![c.key] == null ? '' : NUMERIC.has(c.kind) && typeof data.totals![c.key] === 'number' ? <Cell col={c} row={data.totals!} /> : String(data.totals![c.key])}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  )
}

function Cell({ col, row }: { col: ReportColumn; row: ReportRow }) {
  const v = row[col.key]
  if (v == null || v === '') return <span className="text-muted/60">–</span>
  switch (col.kind) {
    case 'employee': return <span className="font-medium">{String(v)}</span>
    case 'number': return <>{typeof v === 'number' ? (v === 0 ? <span className="text-muted/60">0</span> : fmtNum(v)) : String(v)}</>
    case 'minutes': return <>{typeof v === 'number' ? (v === 0 ? <span className="text-muted/60">–</span> : fmtMins(v)) : String(v)}</>
    case 'date': return <>{fmtDate(String(v), 'dd MMM yyyy')}</>
    case 'time': return <span className="tabular">{String(v)}</span>
    case 'bool': return v ? <Badge tone="green">Yes</Badge> : <span className="text-muted/60">No</span>
    case 'status': return <StatusBadge status={String(v)} />
    case 'shift': return <Badge tone="brand">{String(v)}</Badge>
    case 'badge': {
      const s = String(v)
      const tone = /approved|birthday/i.test(s) ? 'violet' : /punch/i.test(s) ? 'amber' : /anniversary/i.test(s) ? 'blue' : 'gray'
      return <Badge tone={tone}>{s}</Badge>
    }
    default: return <span className="max-w-80 truncate" title={String(v)}>{String(v)}</span>
  }
}

