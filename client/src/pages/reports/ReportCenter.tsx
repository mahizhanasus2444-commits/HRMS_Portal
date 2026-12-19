import { useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { endOfMonth, endOfWeek, format, startOfMonth, startOfWeek, startOfYear, subMonths } from 'date-fns'
import { ArrowDown, ArrowUp, CalendarRange, ClipboardList, Download, FileBarChart2, Fingerprint, Hourglass, PieChart, Plane, Search, Timer } from 'lucide-react'
import { toast } from 'sonner'
import { Avatar, Button, Card, EmptyState, ErrorState, Input, PageHeader, Segmented, Select, Skeleton, StatusBadge, useDebounced } from '../../components/ui'
import { api, qs } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { useDepartments, useEmployeeLookup } from '../../lib/queries'
import { cn, fmtDate, minutesToHm } from '../../lib/utils'

interface Column { key: string; label: string; type: 'text' | 'date' | 'time' | 'number' | 'hours' | 'minutes' | 'status' | 'person' | 'percent' }
interface ReportTable { title: string; columns: Column[]; rows: Record<string, unknown>[]; summary: { key: string; value: string }[]; total: number }

type ReportKey = 'inout' | 'attendance' | 'timesheet' | 'leave' | 'balance' | 'permission'
const REPORTS: { key: ReportKey; api: string; label: string; description: string; icon: ReactNode; tint: string; statuses?: string[]; views?: { value: string; label: string }[] }[] = [
  { key: 'inout', api: 'inout', label: 'In / out punches', description: 'Daily biometric in and out times, late and early', icon: <Fingerprint />, tint: 'from-brand-500 to-fuchsia-600', statuses: ['Present', 'Late', 'HalfDay'] },
  { key: 'attendance', api: 'attendance', label: 'Attendance summary', description: 'Present, absent, leave, LOP and hours per person', icon: <CalendarRange />, tint: 'from-emerald-400 to-teal-600' },
  { key: 'timesheet', api: 'timesheet', label: 'Timesheet', description: 'Hours by entry, person or project', icon: <Timer />, tint: 'from-sky-400 to-blue-600', statuses: ['Draft', 'Submitted', 'Approved', 'Rejected'],
    views: [{ value: 'detail', label: 'Entries' }, { value: 'employee', label: 'By person' }, { value: 'project', label: 'By project' }] },
  { key: 'leave', api: 'leave', label: 'Leave', description: 'Every leave request with status and approver', icon: <Plane />, tint: 'from-gold-400 to-gold-600', statuses: ['Pending', 'Approved', 'Rejected', 'Cancelled'] },
  { key: 'balance', api: 'leave', label: 'Leave balances', description: 'Used vs allotted for each leave type this year', icon: <PieChart />, tint: 'from-violet-400 to-violet-700' },
  { key: 'permission', api: 'permission', label: 'Permission', description: 'Short permissions with timings and approver', icon: <Hourglass />, tint: 'from-rose-400 to-rose-600', statuses: ['Pending', 'Approved', 'Rejected', 'Cancelled'] },
]

type Range = 'month' | 'last' | 'week' | 'year' | 'custom'
const iso = (d: Date) => format(d, 'yyyy-MM-dd')
function rangeFor(r: Range): [string, string] {
  const now = new Date()
  if (r === 'week') return [iso(startOfWeek(now, { weekStartsOn: 1 })), iso(endOfWeek(now, { weekStartsOn: 1 }))]
  if (r === 'last') { const l = subMonths(now, 1); return [iso(startOfMonth(l)), iso(endOfMonth(l))] }
  if (r === 'year') return [iso(startOfYear(now)), iso(now)]
  return [iso(startOfMonth(now)), iso(now)]
}

export default function ReportCenter() {
  const { isTeamLead: isManager, isHr } = useAuth()
  const [report, setReport] = useState<ReportKey>('inout')
  const [range, setRange] = useState<Range>('month')
  const [custom, setCustom] = useState<[string, string]>(() => rangeFor('month'))
  const [department, setDepartment] = useState('')
  const [employee, setEmployee] = useState('')
  const [status, setStatus] = useState('')
  const [view, setView] = useState('detail')
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null)
  const depts = useDepartments()
  const people = useEmployeeLookup()
  const meta = REPORTS.find((r) => r.key === report)!
  const [from, to] = range === 'custom' ? custom : rangeFor(range)
  const q2 = useDebounced(search)
  const params = qs({ from, to, departmentId: department, employeeId: employee, status, view: report === 'balance' ? 'balance' : meta.views ? view : undefined, search: q2 })
  const data = useQuery({
    queryKey: ['report-center', meta.api, params],
    queryFn: () => api.get<ReportTable>(`/api/report-center/${meta.api}${params}`),
    placeholderData: keepPreviousData,
  })

  const pick = (k: ReportKey) => { setReport(k); setStatus(''); setSort(null); setView('detail') }
  const rows = useMemo(() => {
    const r = data.data?.rows ?? []
    if (!sort) return r
    return [...r].sort((a, b) => {
      const x = a[sort.key], y = b[sort.key]
      if (x == null) return 1
      if (y == null) return -1
      return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true })) * sort.dir
    })
  }, [data.data, sort])

  const exportCsv = () => api.download(`/api/report-center/${meta.api}/csv${params}`, `${meta.key}.csv`).catch((e: Error) => toast.error(e.message))
  const scope = isHr ? 'Everyone' : isManager ? 'You and your team' : 'Only you'

  return (
    <div className="space-y-6">
      <PageHeader title="Report centre" icon={<FileBarChart2 />} subtitle={`In/out, attendance, timesheet, leave and permission reports with Excel-ready export. Showing: ${scope}.`}
        actions={<Button icon={<Download className="size-4" />} onClick={exportCsv} disabled={!data.data?.rows.length}>Export CSV</Button>} />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
        {REPORTS.map((r) => (
          <button key={r.key} type="button" onClick={() => pick(r.key)}
            className={cn('card group cursor-pointer p-4 text-left transition', report === r.key ? 'ring-2 ring-brand-500/60' : 'card-hover')}>
            <span className={cn('grid size-10 place-items-center rounded-xl bg-gradient-to-br text-white shadow-md ring-1 ring-white/25 ring-inset [&>svg]:size-5', r.tint)}>{r.icon}</span>
            <div className="mt-3 font-display text-sm font-bold">{r.label}</div>
            <div className="mt-0.5 line-clamp-2 text-xs text-muted">{r.description}</div>
          </button>
        ))}
      </div>

      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-border p-4">
          {report !== 'balance' && (
            <Segmented size="sm" value={range} onChange={setRange}
              options={[{ value: 'week', label: 'This week' }, { value: 'month', label: 'This month' }, { value: 'last', label: 'Last month' }, { value: 'year', label: 'This year' }, { value: 'custom', label: 'Custom' }]} />
          )}
          {range === 'custom' && report !== 'balance' && (
            <>
              <Input type="date" value={custom[0]} onChange={(e) => setCustom([e.target.value, custom[1]])} className="w-40" aria-label="From" />
              <span className="text-xs text-muted">to</span>
              <Input type="date" value={custom[1]} onChange={(e) => setCustom([custom[0], e.target.value])} className="w-40" aria-label="To" />
            </>
          )}
          {meta.views && <Segmented size="sm" value={view} onChange={setView} options={meta.views} />}
          {isHr && (
            <Select value={department} onChange={(e) => setDepartment(e.target.value)} className="w-44">
              <option value="">All departments</option>{depts.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </Select>
          )}
          {isManager && (
            <Select value={employee} onChange={(e) => setEmployee(e.target.value)} className="w-48">
              <option value="">{isHr ? 'All people' : 'Me and my team'}</option>{people.data?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          )}
          {meta.statuses && (!meta.views || view === 'detail') && (
            <Select value={status} onChange={(e) => setStatus(e.target.value)} className="w-36">
              <option value="">Any status</option>{meta.statuses.map((s) => <option key={s}>{s}</option>)}
            </Select>
          )}
          {isManager && <div className="w-full max-w-56"><Input icon={<Search />} placeholder="Name or Emp ID…" value={search} onChange={(e) => setSearch(e.target.value)} /></div>}
          <span className="ml-auto text-xs text-muted">{report === 'balance' ? `Year ${to.slice(0, 4)}` : `${fmtDate(from)} – ${fmtDate(to)}`}</span>
        </div>

        {data.data && data.data.summary.length > 0 && (
          <div className="grid grid-cols-2 gap-px border-b border-border bg-border sm:grid-cols-3 lg:grid-cols-5">
            {data.data.summary.map((s) => (
              <div key={s.key} className="bg-surface px-4 py-3">
                <div className="text-[11px] font-semibold tracking-wider text-muted uppercase">{s.key}</div>
                <div className="mt-0.5 font-display text-xl font-extrabold tabular">{s.value}</div>
              </div>
            ))}
          </div>
        )}

        {data.isError ? <ErrorState error={data.error} onRetry={() => data.refetch()} /> : !data.data ? (
          <div className="space-y-2 p-4">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-10" />)}</div>
        ) : rows.length === 0 ? (
          <EmptyState icon={<ClipboardList />} title="Nothing in this range" description="Try a wider date range or clear the filters." />
        ) : (
          <div className={cn('relative max-h-[68vh] overflow-auto transition-opacity', data.isFetching && 'opacity-60')}>
            <table className="w-full min-w-[900px] text-sm">
              <thead className="sticky top-0 z-10">
                <tr className="bg-surface-2/95 backdrop-blur">
                  {data.data.columns.map((c) => (
                    <th key={c.key} className={cn('border-b border-border px-3 py-2.5 text-left text-[11px] font-semibold tracking-wider whitespace-nowrap text-muted uppercase', isNum(c) && 'text-right')}>
                      <button type="button" className="inline-flex cursor-pointer items-center gap-1 hover:text-fg"
                        onClick={() => setSort((s) => s?.key === c.key ? (s.dir === 1 ? { key: c.key, dir: -1 } : null) : { key: c.key, dir: 1 })}>
                        {c.label}{sort?.key === c.key && (sort.dir === 1 ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((r, i) => (
                  <tr key={i} className="transition-colors hover:bg-brand-50/40 dark:hover:bg-white/[0.03]">
                    {data.data.columns.map((c) => <td key={c.key} className={cn('px-3 py-2 whitespace-nowrap', isNum(c) && 'text-right tabular')}><Cell c={c} row={r} /></td>)}
                  </tr>
                ))}
              </tbody>
            </table>
            {data.data.total > rows.length && <div className="p-3 text-center text-xs text-muted">Showing the first {rows.length} of {data.data.total} rows. Export CSV for all of them.</div>}
          </div>
        )}
      </Card>
    </div>
  )
}

const isNum = (c: Column) => ['number', 'hours', 'minutes', 'percent'].includes(c.type)

function Cell({ c, row }: { c: Column; row: Record<string, unknown> }) {
  const v = row[c.key]
  if (v === null || v === undefined || v === '') return <span className="text-muted/60">—</span>
  switch (c.type) {
    case 'person': {
      const id = row.employeeId as number | undefined
      return id ? <Link to={`/people/${id}`} className="flex items-center gap-2 font-medium hover:text-brand-600"><Avatar id={id} name={String(v)} size="xs" />{String(v)}</Link> : <>{String(v)}</>
    }
    case 'date': return <>{fmtDate(String(v), 'dd MMM yyyy')}</>
    case 'status': return <StatusBadge status={String(v)} />
    case 'minutes': return Number(v) > 0 ? <span className={c.key === 'late' || c.key === 'early' ? 'font-medium text-amber-600 dark:text-amber-400' : undefined}>{minutesToHm(Number(v))}</span> : <span className="text-muted/60">—</span>
    case 'hours': return <>{Number(v).toFixed(1)}</>
    case 'percent': {
      const n = Number(v)
      return (
        <span className="inline-flex items-center gap-2">
          <span className="h-1.5 w-14 overflow-hidden rounded-full bg-border"><span className={cn('block h-full rounded-full', n >= 90 ? 'bg-emerald-500' : n >= 75 ? 'bg-amber-500' : 'bg-rose-500')} style={{ width: `${Math.min(100, n)}%` }} /></span>
          {n}%
        </span>
      )
    }
    case 'time': return <span className="font-mono text-xs">{String(v)}</span>
    default: return <span className={c.key === 'reason' || c.key === 'task' ? 'inline-block max-w-64 truncate align-bottom' : undefined} title={String(v)}>{String(v)}</span>
  }
}
