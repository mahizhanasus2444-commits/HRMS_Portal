import { useMemo, useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import {
  ArrowLeft, BadgeCheck, BadgeIndianRupee, Calculator, CalendarCheck, CheckCheck, ClipboardList, Eye, FileText, Landmark, Lock, Pencil,
  RefreshCw, RotateCcw, Rocket, Search, ShieldCheck, TriangleAlert, Undo2, Users, Wallet,
} from 'lucide-react'
import { api } from '../../lib/api'
import { useAction } from '../../lib/queries'
import type { AttendanceLine, PayrollRunDetail, PayrollRunStatus, PayslipDoc, PayslipRow, VariableLine, VariableStatus } from '../../lib/types/payroll'
import { cn, fmtDate } from '../../lib/utils'
import {
  Avatar, Badge, Button, Card, CardHeader, ConfirmDialog, Drawer, EmptyState, ErrorState, Field, Input, Modal, PageHeader, Progress, Select, Skeleton,
  Stat, Table, Td, Textarea, Th,
} from '../../components/ui'
import { Line, MoneyInput, PrintablePayslip, RunStatusBadge, RunStepper, VerifyBadge } from './components'
import { fmtNum, inr, inr0, inrShort, monthLabel, runStepIndex } from './format'

// ---------------------------------------------------------------- selection helper
function useSelection<T extends number>() {
  const [sel, setSel] = useState<Set<T>>(new Set())
  return {
    sel,
    has: (id: T) => sel.has(id),
    toggle: (id: T) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n }),
    setAll: (ids: T[], on: boolean) => setSel(on ? new Set(ids) : new Set()),
    clear: () => setSel(new Set()),
  }
}
function CheckBox({ checked, onChange, disabled, label }: { checked: boolean; onChange: () => void; disabled?: boolean; label: string }) {
  return <input type="checkbox" aria-label={label} className="size-4 cursor-pointer accent-[var(--color-brand-600)] disabled:cursor-not-allowed" checked={checked} disabled={disabled} onChange={onChange} />
}
function BulkBar({ count, children, onClear }: { count: number; children: ReactNode; onClear: () => void }) {
  if (!count) return null
  return (
    <div className="mx-5 mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-brand-200 bg-brand-50/70 px-3 py-2 text-sm dark:border-brand-500/30 dark:bg-brand-500/10">
      <b>{count} selected</b><span className="flex-1" />{children}
      <Button size="sm" variant="ghost" onClick={onClear}>Clear</Button>
    </div>
  )
}

// ================================================================ page
export default function PayrollRun() {
  const { id } = useParams()
  const runId = Number(id)
  const q = useQuery({ queryKey: ['payroll', 'run', runId], queryFn: () => api.get<PayrollRunDetail>(`/api/payroll/runs/${runId}`), enabled: runId > 0 })
  const [step, setStep] = useState<number | null>(null)
  const [confirm, setConfirm] = useState<null | 'reopen' | 'publish'>(null)

  const setStatus = useAction((status: PayrollRunStatus) => api.post(`/api/payroll/runs/${runId}/status`, { status }), {
    success: (_, s) => (s === 'Published' ? 'Payroll published — employees have been notified' : s === 'Draft' ? 'Run reopened' : 'Step completed'),
    invalidate: [['payroll']], onSuccess: (_, s) => { setConfirm(null); setStep(Math.min(3, runStepIndex(s))) },
  })

  if (q.isLoading) return <div className="space-y-4"><Skeleton className="h-28 rounded-3xl" /><Skeleton className="h-20" /><Skeleton className="h-96" /></div>
  if (q.isError || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  const d = q.data
  const status = d.run.status
  const published = status === 'Published'
  const active = step ?? Math.min(3, runStepIndex(status))

  const next: Record<PayrollRunStatus, { label: string; to: PayrollRunStatus; ready: boolean; hint: string } | null> = {
    Draft: { label: 'Complete attendance', to: 'AttendanceVerified', ready: d.attendance.total > 0 && d.attendance.hrVerified === d.attendance.total, hint: `${d.attendance.total - d.attendance.hrVerified} row(s) still need HR verification` },
    AttendanceVerified: { label: 'Complete variables & generate payslips', to: 'VariablesVerified', ready: d.variables.hrVerified === d.variables.applicable, hint: `${d.variables.applicable - d.variables.hrVerified} scorecard(s) still need HR verification` },
    VariablesVerified: { label: 'Mark reviewed', to: 'Reviewed', ready: d.payslips.total > 0 && d.payslips.verified === d.payslips.total, hint: `${d.payslips.total - d.payslips.verified} payslip(s) still need verification` },
    Reviewed: { label: 'Publish payslips', to: 'Published', ready: true, hint: '' },
    Published: null,
  }
  const n = next[status]

  return (
    <div>
      <PageHeader title={`Payroll · ${monthLabel(d.run.year, d.run.month)}`} icon={<Wallet />}
        subtitle={<span className="inline-flex flex-wrap items-center gap-2"><RunStatusBadge status={status} /> {fmtNum(d.run.workingDays)} working days
          {d.run.publishedAt && <> · published {fmtDate(d.run.publishedAt)}</>}{d.run.createdBy && <> · created by {d.run.createdBy}</>}</span>}
        actions={<>
          <Link to="/payroll"><Button variant="ghost" icon={<ArrowLeft className="size-4" />}>All runs</Button></Link>
          {!published && status !== 'Draft' && <Button variant="secondary" icon={<RotateCcw className="size-4" />} onClick={() => setConfirm('reopen')}>Reopen</Button>}
          {n && (
            <Button variant={n.to === 'Published' ? 'success' : 'primary'} icon={n.to === 'Published' ? <Rocket className="size-4" /> : <CheckCheck className="size-4" />}
              disabled={!n.ready} title={n.ready ? undefined : n.hint} loading={setStatus.isPending}
              onClick={() => (n.to === 'Published' ? setConfirm('publish') : setStatus.mutate(n.to))}>{n.label}</Button>
          )}
        </>} />

      {d.run.notes && <p className="-mt-3 mb-4 text-sm text-muted">{d.run.notes}</p>}

      <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-5">
        <Stat label="Headcount" value={d.attendance.total} icon={<Users />} tone="brand" hint={`${d.payslips.total} payslips`} />
        <Stat label="Gross" value={d.payslips.total ? inrShort(d.totals.gross) : '—'} icon={<BadgeIndianRupee />} tone="violet" hint={d.payslips.total ? inr0(d.totals.gross) : 'After step 2'} />
        <Stat label="Deductions" value={d.payslips.total ? inrShort(d.totals.deductions) : '—'} icon={<Calculator />} tone="red" hint={d.payslips.total ? `LOP ${inr0(d.totals.lop)}` : 'After step 2'} />
        <Stat label="Net pay" value={d.payslips.total ? inrShort(d.totals.net) : '—'} icon={<Landmark />} tone="green" hint={d.payslips.total ? inr0(d.totals.net) : 'After step 2'} />
        <Stat label="Employer cost" value={d.payslips.total ? inrShort(d.totals.employerCost) : '—'} icon={<Wallet />} tone="blue" hint="Earned gross + employer PF/ESI" />
      </div>

      <RunStepper status={status} active={active} onSelect={setStep} />
      {n && !n.ready && active === Math.min(3, runStepIndex(status)) && (
        <div className="mt-3 flex items-center gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
          <TriangleAlert className="size-4 shrink-0" /> {n.hint} before you can “{n.label.toLowerCase()}”.
        </div>
      )}

      <div className="mt-5">
        {active === 0 && <AttendanceStep runId={runId} editable={status === 'Draft'} progress={d.attendance} />}
        {active === 1 && <VariablesStep runId={runId} year={d.run.year} month={d.run.month} locked={published} progress={d.variables} />}
        {active === 2 && <PayslipsStep runId={runId} status={status} progress={d.payslips} />}
        {active === 3 && <PublishStep d={d} />}
      </div>

      <ConfirmDialog open={confirm === 'reopen'} onClose={() => setConfirm(null)} title="Reopen this run?" confirmLabel="Reopen" loading={setStatus.isPending}
        description="The run goes back to Draft so attendance, scorecards and payslips can be corrected. Verified rows stay verified until you un-verify them."
        onConfirm={() => setStatus.mutate('Draft')} />
      <ConfirmDialog open={confirm === 'publish'} onClose={() => setConfirm(null)} tone="success" title={`Publish ${monthLabel(d.run.year, d.run.month)} payroll?`}
        confirmLabel="Publish" loading={setStatus.isPending}
        description={`${d.payslips.total} employees will see their payslip and get a notification. Net pay ${inr(d.totals.net)}. Published payroll can't be changed.`}
        onConfirm={() => setStatus.mutate('Published')} />
    </div>
  )
}

function ProgressHeader({ done, total, label }: { done: number; total: number; label: string }) {
  return (
    <div className="flex min-w-44 items-center gap-3">
      <Progress value={done} max={total || 1} className="w-28" />
      <span className="text-xs text-muted tabular">{done}/{total} {label}</span>
    </div>
  )
}

function Filters({ search, setSearch, status, setStatus, options, children }: {
  search: string; setSearch: (v: string) => void; status: string; setStatus: (v: string) => void; options: { value: string; label: string }[]; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap gap-2 px-5 pb-4">
      <div className="min-w-48 flex-1"><Input icon={<Search />} placeholder="Search name, code, department…" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
      <Select className="w-44" value={status} onChange={(e) => setStatus(e.target.value)}>
        <option value="">All statuses</option>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </Select>
      {children}
    </div>
  )
}
const match = (s: string, ...fields: (string | null | undefined)[]) => !s.trim() || fields.some((f) => f?.toLowerCase().includes(s.trim().toLowerCase()))

// ================================================================ Step 1: attendance & LOP
function AttendanceStep({ runId, editable, progress }: { runId: number; editable: boolean; progress: PayrollRunDetail['attendance'] }) {
  const q = useQuery({ queryKey: ['payroll', 'run', runId, 'attendance'], queryFn: () => api.get<AttendanceLine[]>(`/api/payroll/runs/${runId}/attendance`) })
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [lopOnly, setLopOnly] = useState(false)
  const [editing, setEditing] = useState<AttendanceLine | null>(null)
  const sel = useSelection<number>()
  const verify = useAction((v: { ids: number[]; level: 'tl' | 'hr' | 'reset' }) => api.post<{ updated: number }>(`/api/payroll/runs/${runId}/attendance/verify`, v), {
    success: (r) => `${r.updated} row(s) updated`, invalidate: [['payroll', 'run', runId]], onSuccess: () => sel.clear(),
  })
  const refresh = useAction(() => api.post<{ added: number; updated: number; removed: number }>(`/api/payroll/runs/${runId}/attendance/refresh`), {
    success: (r) => `Attendance refreshed: ${r.updated} updated, ${r.added} added, ${r.removed} removed`, invalidate: [['payroll', 'run', runId]],
  })
  const rows = useMemo(() => (q.data ?? []).filter((r) => match(search, r.name, r.employeeCode, r.department, r.manager)
    && (!status || r.status === status) && (!lopOnly || r.finalLop > 0)), [q.data, search, status, lopOnly])
  const allSel = rows.length > 0 && rows.every((r) => sel.has(r.id))

  return (
    <Card>
      <CardHeader title="Attendance & loss of pay" icon={<CalendarCheck className="size-4.5" />}
        subtitle="Computed from attendance, approved leave (LOP leave type counts as loss of pay) and the holiday calendar. Adjust final LOP, then verify."
        action={<div className="flex flex-wrap items-center gap-2">
          <ProgressHeader done={progress.hrVerified} total={progress.total} label="HR verified" />
          {editable && <Button size="sm" variant="secondary" icon={<RefreshCw className="size-3.5" />} loading={refresh.isPending} onClick={() => refresh.mutate()}>Refresh</Button>}
        </div>} />
      <Filters search={search} setSearch={setSearch} status={status} setStatus={setStatus}
        options={[{ value: 'Pending', label: 'Pending' }, { value: 'TlVerified', label: 'TL verified' }, { value: 'HrVerified', label: 'HR verified' }]}>
        <label className="flex items-center gap-2 rounded-xl border border-border px-3 text-sm"><CheckBox label="Only LOP" checked={lopOnly} onChange={() => setLopOnly((v) => !v)} /> With LOP only</label>
        {editable && rows.length > 0 && (
          <Button variant="outline" icon={<ShieldCheck className="size-4" />} loading={verify.isPending}
            onClick={() => verify.mutate({ ids: rows.filter((r) => r.status !== 'HrVerified').map((r) => r.id), level: 'hr' })}>HR-verify all shown</Button>
        )}
      </Filters>
      {editable && (
        <BulkBar count={sel.sel.size} onClear={sel.clear}>
          <Button size="sm" variant="secondary" loading={verify.isPending} onClick={() => verify.mutate({ ids: [...sel.sel], level: 'tl' })}>TL verify</Button>
          <Button size="sm" loading={verify.isPending} onClick={() => verify.mutate({ ids: [...sel.sel], level: 'hr' })}>HR verify</Button>
          <Button size="sm" variant="ghost" icon={<Undo2 className="size-3.5" />} onClick={() => verify.mutate({ ids: [...sel.sel], level: 'reset' })}>Un-verify</Button>
        </BulkBar>
      )}
      {!editable && <p className="mx-5 mb-3 flex items-center gap-2 text-xs text-muted"><Lock className="size-3.5" /> Attendance is locked. Reopen the run to change it.</p>}
      {q.isLoading ? <div className="space-y-2 px-5 pb-5">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-12" />)}</div>
        : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} />
        : rows.length === 0 ? <EmptyState icon={<CalendarCheck />} title="No rows match" description="Try clearing the filters." />
        : (
          <Table>
            <thead><tr>
              {editable && <Th className="w-10"><CheckBox label="Select all" checked={allSel} onChange={() => sel.setAll(rows.map((r) => r.id), !allSel)} /></Th>}
              <Th>Employee</Th><Th className="text-right">Working</Th><Th className="text-right">Present</Th><Th className="text-right">Paid leave</Th>
              <Th className="text-right">Absent</Th><Th className="text-right">LOP leave</Th><Th className="text-right">Computed</Th><Th className="text-right">Final LOP</Th><Th>Status</Th><Th />
            </tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className={cn(sel.has(r.id) && 'bg-brand-50/50 dark:bg-brand-500/5')}>
                  {editable && <Td><CheckBox label={`Select ${r.name}`} checked={sel.has(r.id)} onChange={() => sel.toggle(r.id)} /></Td>}
                  <Td>
                    <div className="flex items-center gap-2.5">
                      <Avatar name={r.name} id={r.employeeId} size="sm" />
                      <div className="min-w-0"><div className="truncate font-medium">{r.name}</div><div className="truncate text-xs text-muted">{r.employeeCode} · {r.department}</div></div>
                    </div>
                  </Td>
                  <Td className="text-right tabular">{fmtNum(r.workingDays)}{r.notJoinedDays > 0 && <div className="text-[11px] text-muted">{fmtNum(r.notJoinedDays)} not employed</div>}</Td>
                  <Td className="text-right tabular">{fmtNum(r.presentDays)}</Td>
                  <Td className="text-right tabular">{fmtNum(r.paidLeaveDays)}</Td>
                  <Td className={cn('text-right tabular', r.absentDays > 0 && 'font-semibold text-rose-600 dark:text-rose-400')}>{fmtNum(r.absentDays)}</Td>
                  <Td className="text-right tabular">{fmtNum(r.lopLeaveDays)}</Td>
                  <Td className="text-right text-muted tabular">{fmtNum(r.computedLop)}</Td>
                  <Td className="text-right">
                    <span className={cn('font-bold tabular', r.finalLop > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400')}>{fmtNum(r.finalLop)}</span>
                    {r.finalLop !== r.computedLop && <div className="max-w-40 truncate text-[11px] text-muted" title={r.remarks ?? ''}>{r.remarks}</div>}
                  </Td>
                  <Td><VerifyBadge status={r.status} /></Td>
                  <Td className="text-right">
                    {editable && r.status !== 'HrVerified' && <Button size="icon" variant="ghost" aria-label="Edit LOP" onClick={() => setEditing(r)}><Pencil className="size-4" /></Button>}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      {editing && <EditLopModal runId={runId} line={editing} onClose={() => setEditing(null)} />}
    </Card>
  )
}

function EditLopModal({ runId, line, onClose }: { runId: number; line: AttendanceLine; onClose: () => void }) {
  const [lop, setLop] = useState(line.finalLop)
  const [remarks, setRemarks] = useState(line.remarks ?? '')
  const save = useAction(() => api.put(`/api/payroll/runs/${runId}/attendance/${line.id}`, { finalLop: lop, remarks }), {
    success: 'LOP updated', invalidate: [['payroll', 'run', runId]], onSuccess: onClose,
  })
  const changed = lop !== line.computedLop
  return (
    <Modal open onClose={onClose} title={`Final LOP · ${line.name}`} description={`${line.employeeCode} · ${line.department}`} size="sm"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} disabled={changed && !remarks.trim()} onClick={() => save.mutate()}>Save</Button></>}>
      <div className="mb-4 grid grid-cols-3 gap-2 text-center text-xs">
        {[['Absent', line.absentDays], ['LOP leave', line.lopLeaveDays], ['Computed', line.computedLop]].map(([k, v]) => (
          <div key={k} className="rounded-xl bg-surface-2 p-2"><div className="text-muted">{k}</div><div className="text-base font-bold tabular">{fmtNum(Number(v))}</div></div>
        ))}
      </div>
      <Field label="Final LOP days" hint={`Whole or half days, 0 – ${fmtNum(line.workingDays)}`} error={save.error?.field('finalLop')}>
        <Input type="number" min={0} max={line.workingDays} step={0.5} value={lop} onChange={(e) => setLop(Math.max(0, Number(e.target.value) || 0))} />
      </Field>
      <Field label="Remarks" className="mt-3" required={changed} error={save.error?.field('remarks')}>
        <Textarea value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder={changed ? 'Why is the LOP different from the computed value?' : 'Optional'} />
      </Field>
    </Modal>
  )
}

// ================================================================ Step 2: variable pay
function VariablesStep({ runId, year, month, locked, progress }: { runId: number; year: number; month: number; locked: boolean; progress: PayrollRunDetail['variables'] }) {
  const q = useQuery({ queryKey: ['payroll', 'run', runId, 'variables'], queryFn: () => api.get<VariableLine[]>(`/api/payroll/runs/${runId}/variables`) })
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const sel = useSelection<number>()
  const verify = useAction((ids: number[]) => api.post<{ verified: number }>('/api/payroll/scorecards/verify', { year, month, employeeIds: ids, level: 'hr' }), {
    success: (r) => `${r.verified} scorecard(s) HR-verified`, invalidate: [['payroll']], onSuccess: () => sel.clear(),
  })
  const rows = useMemo(() => (q.data ?? []).filter((r) => match(search, r.name, r.employeeCode, r.department, r.manager) && (!status || r.status === status)), [q.data, search, status])
  const verifiable = (r: VariableLine) => r.hasVariable && (r.status === 'Pending' || r.status === 'TlVerified')
  const selectable = rows.filter(verifiable)
  const allSel = selectable.length > 0 && selectable.every((r) => sel.has(r.employeeId))
  const statusOpts: { value: VariableStatus; label: string }[] = [
    { value: 'NotScored', label: 'Not scored' }, { value: 'Pending', label: 'Pending' }, { value: 'TlVerified', label: 'TL verified' },
    { value: 'HrVerified', label: 'HR verified' }, { value: 'NotApplicable', label: 'No variable' },
  ]

  return (
    <Card>
      <CardHeader title="Variable pay verification" icon={<ClipboardList className="size-4.5" />}
        subtitle="Scorecards are filled by reporting managers. HR verification here locks the final score used for the PI line."
        action={<div className="flex flex-wrap items-center gap-2">
          <ProgressHeader done={progress.hrVerified} total={progress.applicable} label="HR verified" />
          <Link to={`/payroll/scorecards?year=${year}&month=${month}`}><Button size="sm" variant="secondary" icon={<Pencil className="size-3.5" />}>Open scorecards</Button></Link>
        </div>} />
      <Filters search={search} setSearch={setSearch} status={status} setStatus={setStatus} options={statusOpts}>
        {!locked && selectable.length > 0 && <Button variant="outline" icon={<ShieldCheck className="size-4" />} loading={verify.isPending} onClick={() => verify.mutate(selectable.map((r) => r.employeeId))}>HR-verify all shown</Button>}
      </Filters>
      {!locked && <BulkBar count={sel.sel.size} onClear={sel.clear}><Button size="sm" loading={verify.isPending} onClick={() => verify.mutate([...sel.sel])}>HR verify</Button></BulkBar>}
      {q.isLoading ? <div className="space-y-2 px-5 pb-5">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-12" />)}</div>
        : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} />
        : rows.length === 0 ? <EmptyState icon={<ClipboardList />} title="No rows match" description="Try clearing the filters." />
        : (
          <Table>
            <thead><tr>
              {!locked && <Th className="w-10"><CheckBox label="Select all" checked={allSel} disabled={!selectable.length} onChange={() => sel.setAll(selectable.map((r) => r.employeeId), !allSel)} /></Th>}
              <Th>Employee</Th><Th>Manager</Th><Th className="text-right">Monthly PI</Th><Th className="text-right">Att /20</Th><Th className="text-right">Perf /40</Th>
              <Th className="text-right">Tech /30</Th><Th className="text-right">Disc /10</Th><Th className="text-right">Extra</Th><Th className="text-right">Final</Th><Th className="text-right">PI payable</Th><Th>Status</Th>
            </tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.employeeId} className={cn(!r.hasVariable && 'opacity-60')}>
                  {!locked && <Td><CheckBox label={`Select ${r.name}`} checked={sel.has(r.employeeId)} disabled={!verifiable(r)} onChange={() => sel.toggle(r.employeeId)} /></Td>}
                  <Td><div className="font-medium">{r.name}</div><div className="text-xs text-muted">{r.employeeCode} · {r.department}</div></Td>
                  <Td className="text-muted">{r.manager ?? '—'}</Td>
                  <Td className="text-right tabular">{r.hasVariable ? inr0(r.piMonthly) : '—'}</Td>
                  {[r.attendance, r.performance, r.technical, r.discipline, r.additional].map((v, i) => <Td key={i} className="text-right tabular">{v ?? '—'}</Td>)}
                  <Td className="text-right font-bold tabular">{r.final !== null ? `${fmtNum(r.final)}%` : '—'}</Td>
                  <Td className="text-right tabular">{r.hasVariable && r.final !== null ? inr0((r.piMonthly * r.final) / 100) : '—'}</Td>
                  <Td><VerifyBadge status={r.status} /></Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
    </Card>
  )
}

// ================================================================ Step 3: payslips
function PayslipsStep({ runId, status, progress }: { runId: number; status: PayrollRunStatus; progress: PayrollRunDetail['payslips'] }) {
  const q = useQuery({ queryKey: ['payroll', 'run', runId, 'payslips'], queryFn: () => api.get<PayslipRow[]>(`/api/payroll/runs/${runId}/payslips`) })
  const editable = status !== 'Published' && status !== 'Reviewed'
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('')
  const [editing, setEditing] = useState<PayslipRow | null>(null)
  const [preview, setPreview] = useState<number | null>(null)
  const sel = useSelection<number>()
  const generate = useAction(() => api.post<{ generated: number }>(`/api/payroll/runs/${runId}/payslips/generate`), {
    success: (r) => `${r.generated} payslip(s) computed`, invalidate: [['payroll', 'run', runId]],
  })
  const verify = useAction((v: { ids: number[]; verified: boolean }) => api.post<{ updated: number; blocked: number }>(`/api/payroll/runs/${runId}/payslips/verify`, v), {
    success: (r) => `${r.updated} payslip(s) updated${r.blocked ? ` · ${r.blocked} blocked (attendance or variable not HR-verified)` : ''}`,
    invalidate: [['payroll', 'run', runId]], onSuccess: () => sel.clear(),
  })
  const rows = useMemo(() => (q.data ?? []).filter((r) => match(search, r.name, r.employeeCode, r.department)
    && (!filter || (filter === 'verified' ? r.verified : filter === 'blocked' ? !(r.attendanceOk && r.variableOk) : !r.verified))), [q.data, search, filter])
  const allSel = rows.length > 0 && rows.every((r) => sel.has(r.id))
  const sum = (k: keyof PayslipRow) => rows.reduce((a, r) => a + (r[k] as number), 0)

  return (
    <Card>
      <CardHeader title="Payslip generation & review" icon={<FileText className="size-4.5" />}
        subtitle="Earned = monthly head × paid days ÷ working days. PF 12% of earned basic (max ₹1,800), ESI 0.75% when gross ≤ ₹21,000. PT, LWF, TDS and loan are editable."
        action={<div className="flex flex-wrap items-center gap-2">
          <ProgressHeader done={progress.verified} total={progress.total} label="verified" />
          {editable && <Button size="sm" variant="secondary" icon={<Calculator className="size-3.5" />} loading={generate.isPending} onClick={() => generate.mutate()}>{progress.total ? 'Recompute' : 'Generate'}</Button>}
        </div>} />
      <Filters search={search} setSearch={setSearch} status={filter} setStatus={setFilter}
        options={[{ value: 'unverified', label: 'Not verified' }, { value: 'verified', label: 'Verified' }, { value: 'blocked', label: 'Blocked by gate' }]}>
        {editable && rows.some((r) => !r.verified) && (
          <Button variant="outline" icon={<BadgeCheck className="size-4" />} loading={verify.isPending}
            onClick={() => verify.mutate({ ids: rows.filter((r) => !r.verified).map((r) => r.id), verified: true })}>Verify all shown</Button>
        )}
      </Filters>
      {editable && (
        <BulkBar count={sel.sel.size} onClear={sel.clear}>
          <Button size="sm" loading={verify.isPending} onClick={() => verify.mutate({ ids: [...sel.sel], verified: true })}>Verify</Button>
          <Button size="sm" variant="ghost" icon={<Undo2 className="size-3.5" />} onClick={() => verify.mutate({ ids: [...sel.sel], verified: false })}>Un-verify</Button>
        </BulkBar>
      )}
      {q.isLoading ? <div className="space-y-2 px-5 pb-5">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-12" />)}</div>
        : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} />
        : (q.data ?? []).length === 0 ? (
          <EmptyState icon={<FileText />} title="No payslips yet" description="Payslips are generated when variable verification is completed (or click Generate to preview them now)."
            action={editable && <Button size="sm" icon={<Calculator className="size-4" />} loading={generate.isPending} onClick={() => generate.mutate()}>Generate payslips</Button>} />
        ) : rows.length === 0 ? <EmptyState title="No payslips match" description="Try clearing the filters." />
        : (
          <Table>
            <thead><tr>
              {editable && <Th className="w-10"><CheckBox label="Select all" checked={allSel} onChange={() => sel.setAll(rows.map((r) => r.id), !allSel)} /></Th>}
              <Th>Employee</Th><Th className="text-right">Paid days</Th><Th className="text-right">Gross</Th><Th className="text-right">PI</Th><Th className="text-right">LOP</Th>
              <Th className="text-right">PF</Th><Th className="text-right">ESI</Th><Th className="text-right">PT</Th><Th className="text-right">TDS / other</Th>
              <Th className="text-right">Net pay</Th><Th>Status</Th><Th />
            </tr></thead>
            <tbody>
              {rows.map((r) => {
                const gated = !(r.attendanceOk && r.variableOk)
                return (
                  <tr key={r.id} className={cn(sel.has(r.id) && 'bg-brand-50/50 dark:bg-brand-500/5')}>
                    {editable && <Td><CheckBox label={`Select ${r.name}`} checked={sel.has(r.id)} onChange={() => sel.toggle(r.id)} /></Td>}
                    <Td><div className="font-medium">{r.name}</div><div className="text-xs text-muted">{r.employeeCode} · {r.department}</div></Td>
                    <Td className="text-right tabular">{fmtNum(r.workingDays - r.lopDays)}<span className="text-muted">/{fmtNum(r.workingDays)}</span></Td>
                    <Td className="text-right tabular">{inr0(r.gross)}</Td>
                    <Td className="text-right tabular">{r.variablePercent === null ? <span className="text-muted">—</span> : <>{inr0(r.piEarned)}<div className="text-[11px] text-muted">{fmtNum(r.variablePercent)}%</div></>}</Td>
                    <Td className={cn('text-right tabular', r.lopAmount > 0 && 'text-rose-600 dark:text-rose-400')}>{r.lopAmount ? inr0(r.lopAmount) : '—'}</Td>
                    <Td className="text-right tabular">{inr0(r.pf)}</Td>
                    <Td className="text-right tabular">{r.esi ? inr0(r.esi) : '—'}</Td>
                    <Td className="text-right tabular">{r.pt ? inr0(r.pt) : '—'}</Td>
                    <Td className="text-right tabular">{r.tds + r.lwf + r.loan ? inr0(r.tds + r.lwf + r.loan) : '—'}</Td>
                    <Td className="text-right font-bold tabular">{inr0(r.net)}</Td>
                    <Td>
                      {r.verified ? <Badge tone="green" dot>Verified</Badge> : gated
                        ? <span title={`${r.attendanceOk ? '' : 'Attendance not HR-verified. '}${r.variableOk ? '' : 'Variable not HR-verified.'}`}><Badge tone="red" dot>Blocked</Badge></span>
                        : <Badge tone="amber" dot>To review</Badge>}
                    </Td>
                    <Td className="text-right whitespace-nowrap">
                      <Button size="icon" variant="ghost" aria-label="Preview payslip" onClick={() => setPreview(r.id)}><Eye className="size-4" /></Button>
                      {editable && !r.verified && <Button size="icon" variant="ghost" aria-label="Edit deductions" onClick={() => setEditing(r)}><Pencil className="size-4" /></Button>}
                    </Td>
                  </tr>
                )
              })}
              <tr className="bg-surface-2/60 font-semibold">
                {editable && <Td />}
                <Td>Total · {rows.length}</Td><Td />
                <Td className="text-right tabular">{inr0(sum('gross'))}</Td><Td className="text-right tabular">{inr0(sum('piEarned'))}</Td>
                <Td className="text-right tabular">{inr0(sum('lopAmount'))}</Td><Td className="text-right tabular">{inr0(sum('pf'))}</Td>
                <Td className="text-right tabular">{inr0(sum('esi'))}</Td><Td className="text-right tabular">{inr0(sum('pt'))}</Td>
                <Td className="text-right tabular">{inr0(sum('tds') + sum('lwf') + sum('loan'))}</Td>
                <Td className="text-right tabular">{inr0(sum('net'))}</Td><Td /><Td />
              </tr>
            </tbody>
          </Table>
        )}
      {editing && <EditPayslipDrawer runId={runId} row={editing} onClose={() => setEditing(null)} />}
      {preview !== null && <PreviewDrawer id={preview} onClose={() => setPreview(null)} />}
    </Card>
  )
}

function EditPayslipDrawer({ runId, row, onClose }: { runId: number; row: PayslipRow; onClose: () => void }) {
  const [v, setV] = useState({ pt: row.pt, lwf: row.lwf, tds: row.tds, loan: row.loan, remarks: row.remarks ?? '' })
  const save = useAction(() => api.put(`/api/payroll/runs/${runId}/payslips/${row.id}`, v), {
    success: 'Payslip recomputed', invalidate: [['payroll', 'run', runId]], onSuccess: onClose,
  })
  const ded = row.lopAmount + row.pf + row.esi + v.pt + v.lwf + v.tds + v.loan
  const net = Math.round(row.gross - ded)
  return (
    <Drawer open onClose={onClose} title={`Edit payslip · ${row.name}`} description={`${row.employeeCode} · ${row.designation ?? ''}`}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} onClick={() => save.mutate()}>Save & recompute</Button></>}>
      <div className="grid gap-5 sm:grid-cols-2">
        <div className="rounded-2xl border border-border p-4">
          <div className="mb-1 text-xs font-semibold tracking-wider text-emerald-600 uppercase">Earnings</div>
          <Line label="Basic" value={inr(row.basic)} /><Line label="HRA" value={inr(row.hra)} /><Line label="Conveyance" value={inr(row.conveyance)} />
          <Line label="Other allowance" value={inr(row.otherAllowance)} />
          {row.variablePercent !== null && <Line label={`PI (${fmtNum(row.variablePercent)}%)`} value={inr(row.piEarned)} />}
          <Line label="Gross" value={inr(row.gross)} strong className="border-t border-border" />
        </div>
        <div className="rounded-2xl border border-border p-4">
          <div className="mb-1 text-xs font-semibold tracking-wider text-rose-600 uppercase">Statutory (auto)</div>
          <Line label={`LOP (${fmtNum(row.lopDays)} d)`} value={inr(row.lopAmount)} /><Line label="PF" value={inr(row.pf)} /><Line label="ESI" value={inr(row.esi)} />
          <Line label="Employer PF / ESI" value={`${inr0(row.employerPf)} / ${inr0(row.employerEsi)}`} muted />
        </div>
      </div>
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <Field label="Professional tax" error={save.error?.field('pt')}><MoneyInput value={v.pt} onChange={(pt) => setV({ ...v, pt })} /></Field>
        <Field label="Labour welfare fund"><MoneyInput value={v.lwf} onChange={(lwf) => setV({ ...v, lwf })} /></Field>
        <Field label="Income tax (TDS)" error={save.error?.field('tds')}><MoneyInput value={v.tds} onChange={(tds) => setV({ ...v, tds })} /></Field>
        <Field label="Loan / advance recovery"><MoneyInput value={v.loan} onChange={(loan) => setV({ ...v, loan })} /></Field>
        <Field label="Remarks" className="sm:col-span-2"><Textarea value={v.remarks} onChange={(e) => setV({ ...v, remarks: e.target.value })} placeholder="Optional" /></Field>
      </div>
      <div className="mt-5 flex items-center justify-between rounded-2xl bg-aurora p-4">
        <div><div className="text-xs text-muted">Total deductions</div><div className="font-bold tabular">{inr(ded)}</div></div>
        <div className="text-right"><div className="text-xs text-muted">Net pay (rounded)</div><div className="font-display text-2xl font-extrabold tabular">{inr(net)}</div></div>
      </div>
    </Drawer>
  )
}

function PreviewDrawer({ id, onClose }: { id: number; onClose: () => void }) {
  const q = useQuery({ queryKey: ['payroll', 'payslip', id], queryFn: () => api.get<PayslipDoc>(`/api/payroll/payslips/${id}`) })
  return (
    <Drawer open onClose={onClose} title="Payslip preview" description="Exactly what the employee will see" width="max-w-4xl">
      {q.isLoading ? <Skeleton className="h-[600px] rounded-2xl" /> : q.isError || !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : <PrintablePayslip doc={q.data} />}
    </Drawer>
  )
}

// ================================================================ Step 4: publish
function PublishStep({ d }: { d: PayrollRunDetail }) {
  const checks = [
    { ok: d.attendance.total > 0 && d.attendance.hrVerified === d.attendance.total, label: 'Attendance & LOP HR-verified', detail: `${d.attendance.hrVerified}/${d.attendance.total}` },
    { ok: d.variables.hrVerified === d.variables.applicable, label: 'Variable scorecards HR-verified', detail: `${d.variables.hrVerified}/${d.variables.applicable}` },
    { ok: d.payslips.total > 0 && d.payslips.verified === d.payslips.total, label: 'Payslips verified', detail: `${d.payslips.verified}/${d.payslips.total}` },
    { ok: runStepIndex(d.run.status) >= 3, label: 'Run marked as reviewed', detail: d.run.status === 'Published' ? 'Done' : runStepIndex(d.run.status) >= 3 ? 'Done' : 'Pending' },
  ]
  const chart = d.byDepartment.map((x) => ({ name: x.department, Net: x.net, 'Employer cost': x.employerCost }))
  return (
    <div className="grid gap-6 xl:grid-cols-[360px_1fr]">
      <Card className="p-5">
        <h3 className="mb-3 flex items-center gap-2 font-bold"><Rocket className="size-4.5 text-brand-500" /> Ready to publish?</h3>
        <ul className="space-y-2.5">
          {checks.map((c) => (
            <li key={c.label} className="flex items-center gap-3 text-sm">
              <span className={cn('grid size-6 place-items-center rounded-full text-white', c.ok ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700')}>{c.ok ? <CheckCheck className="size-3.5" /> : null}</span>
              <span className="flex-1">{c.label}</span><span className="text-xs text-muted tabular">{c.detail}</span>
            </li>
          ))}
        </ul>
        <div className="mt-5 space-y-1 rounded-2xl bg-surface-2/70 p-4">
          <Line label="Headcount" value={d.totals.headcount} />
          <Line label="Gross" value={inr(d.totals.gross)} />
          <Line label="Deductions" value={inr(d.totals.deductions)} />
          <Line label="Net pay" value={inr(d.totals.net)} strong />
          <Line label="Employer cost" value={inr(d.totals.employerCost)} muted />
        </div>
        {d.run.status === 'Published' && <p className="mt-4 flex items-center gap-2 text-sm text-emerald-600 dark:text-emerald-400"><BadgeCheck className="size-4" /> Published on {fmtDate(d.run.publishedAt)} — employees can see their payslips.</p>}
      </Card>
      <Card>
        <CardHeader title="Cost by department" subtitle="Net pay vs employer cost" icon={<BadgeIndianRupee className="size-4.5" />} />
        <div className="h-80 px-3 pb-4">
          {chart.length === 0 ? <EmptyState title="No payslips yet" description="Generate payslips to see the department split." /> : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chart} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="currentColor" className="text-border" />
                <XAxis dataKey="name" tickLine={false} axisLine={false} fontSize={11} interval={0} angle={-15} textAnchor="end" height={50} />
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
  )
}
