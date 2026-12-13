import { useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import {
  ArrowRight, BadgeIndianRupee, CalendarPlus, ClipboardList, IdCard, Landmark, PieChart as PieIcon, Search, Trash2, Users, Wallet,
} from 'lucide-react'
import { api } from '../../lib/api'
import { useAction } from '../../lib/queries'
import type { PayrollOverview, PayrollRunRow, PayrollRunStatus } from '../../lib/types/payroll'
import { fmtDate } from '../../lib/utils'
import {
  Button, Card, CardHeader, ConfirmDialog, EmptyState, ErrorState, Field, Input, Modal, PageHeader, Select, Skeleton, Stat, Table, Td, Th, Textarea,
} from '../../components/ui'
import { RunStatusBadge } from './components'
import { inr0, inrShort, monthLabel, monthShort, MONTHS, runLabel } from './format'

const STATUSES: PayrollRunStatus[] = ['Draft', 'AttendanceVerified', 'VariablesVerified', 'Reviewed', 'Published']

export default function PayrollRuns() {
  const nav = useNavigate()
  const [params, setParams] = useSearchParams()
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<'' | PayrollRunStatus>('')
  const [creating, setCreating] = useState(params.get('new') === '1')
  const [deleting, setDeleting] = useState<PayrollRunRow | null>(null)

  const overview = useQuery({ queryKey: ['payroll', 'overview'], queryFn: () => api.get<PayrollOverview>('/api/payroll/overview') })
  const runs = useQuery({ queryKey: ['payroll', 'runs'], queryFn: () => api.get<PayrollRunRow[]>('/api/payroll/runs') })
  const del = useAction((id: number) => api.del(`/api/payroll/runs/${id}`), {
    success: 'Draft run deleted', invalidate: [['payroll']], onSuccess: () => setDeleting(null),
  })

  const filtered = useMemo(() => (runs.data ?? []).filter((r) =>
    (!status || r.status === status) && (!search.trim() || monthLabel(r.year, r.month).toLowerCase().includes(search.trim().toLowerCase()))), [runs.data, status, search])

  const o = overview.data
  const trend = (o?.trend ?? []).map((t) => ({ name: monthShort(t.year, t.month), Net: t.net, 'Employer cost': t.cost }))

  return (
    <div>
      <PageHeader title="Payroll" subtitle="Monthly payroll runs — attendance, variable pay, payslips and publishing" icon={<Wallet />}
        actions={<>
          <Link to="/payroll/salary"><Button variant="secondary" icon={<IdCard className="size-4" />}>Salaries</Button></Link>
          <Link to="/payroll/cost"><Button variant="secondary" icon={<PieIcon className="size-4" />}>Cost report</Button></Link>
          <Button icon={<CalendarPlus className="size-4" />} onClick={() => setCreating(true)}>New payroll run</Button>
        </>} />

      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {overview.isLoading ? Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-24 rounded-2xl" />) : o && <>
          <Stat label="Employees on payroll" value={o.withSalary} icon={<Users />} tone="brand"
            hint={o.withoutSalary ? `${o.withoutSalary} without a salary yet` : 'Everyone has a salary'} />
          <Stat label="Annual CTC (current)" value={inrShort(o.annualCtc)} icon={<BadgeIndianRupee />} tone="violet" hint={`${inrShort(o.annualCtc / 12)} per month`} />
          <Stat label={o.lastPublished ? `Net paid · ${monthLabel(o.lastPublished.year, o.lastPublished.month)}` : 'Net paid'} value={inrShort(o.lastPublished?.net ?? 0)}
            icon={<Landmark />} tone="green" hint={o.lastPublished ? `${o.lastPublished.headcount} payslips · cost ${inrShort(o.lastPublished.cost)}` : 'No published run yet'}
            onClick={o.lastPublished ? () => nav(`/payroll/runs/${o.lastPublished!.id}`) : undefined} />
          <Stat label="Scorecards pending this month" value={o.pendingScorecards} icon={<ClipboardList />} tone="amber"
            hint={`${o.missingProfiles} pay profiles incomplete`} onClick={() => nav('/payroll/scorecards')} />
        </>}
      </div>

      <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
        <Card>
          <CardHeader title="Payroll runs" subtitle="One run per month. Draft runs can be deleted; published runs are final." icon={<Wallet className="size-4.5" />} />
          <div className="flex flex-wrap gap-2 px-5 pb-4">
            <div className="min-w-48 flex-1"><Input icon={<Search />} placeholder="Search month…" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
            <Select className="w-48" value={status} onChange={(e) => setStatus(e.target.value as PayrollRunStatus | '')}>
              <option value="">All statuses</option>
              {STATUSES.map((s) => <option key={s} value={s}>{runLabel[s]}</option>)}
            </Select>
          </div>
          {runs.isLoading ? <div className="space-y-2 px-5 pb-5">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-14" />)}</div>
            : runs.isError ? <ErrorState error={runs.error} onRetry={() => runs.refetch()} />
            : filtered.length === 0 ? (
              <EmptyState icon={<Wallet />} title={runs.data?.length ? 'No runs match your filters' : 'No payroll runs yet'}
                description="Create a run for a month to start verifying attendance and generating payslips."
                action={<Button size="sm" icon={<CalendarPlus className="size-4" />} onClick={() => setCreating(true)}>New payroll run</Button>} />
            ) : (
              <Table>
                <thead><tr><Th>Month</Th><Th>Status</Th><Th className="text-right">Headcount</Th><Th className="text-right">Gross</Th><Th className="text-right">Net pay</Th><Th className="text-right">Employer cost</Th><Th /></tr></thead>
                <tbody>
                  {filtered.map((r) => (
                    <tr key={r.id} className="cursor-pointer transition-colors hover:bg-brand-50/40 dark:hover:bg-white/[0.03]" onClick={() => nav(`/payroll/runs/${r.id}`)}>
                      <Td>
                        <div className="font-semibold">{monthLabel(r.year, r.month)}</div>
                        <div className="text-xs text-muted">{r.publishedAt ? `Published ${fmtDate(r.publishedAt)}` : `Created ${fmtDate(r.createdAt)}${r.createdBy ? ` by ${r.createdBy}` : ''}`}</div>
                      </Td>
                      <Td><RunStatusBadge status={r.status} /></Td>
                      <Td className="text-right tabular">{r.headcount}</Td>
                      <Td className="text-right tabular">{r.payslips ? inr0(r.gross) : <span className="text-muted">—</span>}</Td>
                      <Td className="text-right font-semibold tabular">{r.payslips ? inr0(r.net) : <span className="text-muted">—</span>}</Td>
                      <Td className="text-right tabular">{r.payslips ? inr0(r.employerCost) : <span className="text-muted">—</span>}</Td>
                      <Td className="text-right whitespace-nowrap">
                        {r.status === 'Draft' && (
                          <Button variant="ghost" size="icon" aria-label="Delete draft run" onClick={(e) => { e.stopPropagation(); setDeleting(r) }}><Trash2 className="size-4" /></Button>
                        )}
                        <ArrowRight className="ml-1 inline size-4 text-muted" />
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
        </Card>

        <Card>
          <CardHeader title="Payroll trend" subtitle="Net pay and employer cost by run" icon={<BadgeIndianRupee className="size-4.5" />} />
          <div className="h-72 px-3 pb-4">
            {overview.isLoading ? <Skeleton className="h-full" /> : trend.length === 0 ? <EmptyState title="No runs yet" description="The trend appears after the first run." /> : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={trend} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="currentColor" className="text-border" />
                  <XAxis dataKey="name" tickLine={false} axisLine={false} fontSize={12} />
                  <YAxis tickLine={false} axisLine={false} fontSize={11} width={56} tickFormatter={(v: number) => inrShort(v)} />
                  <Tooltip formatter={(v) => inr0(Number(v))} contentStyle={{ borderRadius: 12 }} cursor={{ fill: 'rgb(124 92 255 / 0.06)' }} />
                  <Bar dataKey="Net" fill="#7c5cff" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="Employer cost" fill="#22c1a4" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>
      </div>

      <CreateRunModal open={creating} existing={runs.data ?? []} onClose={() => { setCreating(false); if (params.get('new')) setParams({}, { replace: true }) }}
        onCreated={(id) => nav(`/payroll/runs/${id}`)} />
      <ConfirmDialog open={!!deleting} onClose={() => setDeleting(null)} tone="danger" confirmLabel="Delete run" loading={del.isPending}
        title={`Delete the ${deleting ? monthLabel(deleting.year, deleting.month) : ''} run?`}
        description="Attendance verification for this draft will be discarded." onConfirm={() => deleting && del.mutate(deleting.id)} />
    </div>
  )
}

function CreateRunModal({ open, onClose, onCreated, existing }: { open: boolean; onClose: () => void; onCreated: (id: number) => void; existing: PayrollRunRow[] }) {
  const [now] = useState(() => new Date())
  const [year, setYear] = useState(now.getFullYear())
  const [month, setMonth] = useState(now.getMonth() + 1)
  const [notes, setNotes] = useState('')
  const create = useAction((v: { year: number; month: number; notes: string }) => api.post<{ id: number }>('/api/payroll/runs', v), {
    success: 'Payroll run created', invalidate: [['payroll']], onSuccess: (r) => { onClose(); onCreated(r.id) },
  })
  const exists = existing.some((r) => r.year === year && r.month === month)
  const future = year > now.getFullYear() || (year === now.getFullYear() && month > now.getMonth() + 1)
  return (
    <Modal open={open} onClose={onClose} title="New payroll run" description="Attendance and loss-of-pay are computed for every employee with a salary effective that month."
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button loading={create.isPending} disabled={exists || future} onClick={() => create.mutate({ year, month, notes })}>Create run</Button>
      </>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Month" required>
          <Select value={month} onChange={(e) => setMonth(Number(e.target.value))}>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</Select>
        </Field>
        <Field label="Year" required>
          <Select value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {[now.getFullYear(), now.getFullYear() - 1, now.getFullYear() - 2].map((y) => <option key={y} value={y}>{y}</option>)}
          </Select>
        </Field>
        <Field label="Notes" className="sm:col-span-2"><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional" /></Field>
      </div>
      {(exists || future) && (
        <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">
          {exists ? `A run for ${monthLabel(year, month)} already exists.` : "You can't run payroll for a future month."}
        </p>
      )}
    </Modal>
  )
}
