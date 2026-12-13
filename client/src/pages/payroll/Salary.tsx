import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import {
  BadgeIndianRupee, Banknote, CircleAlert, FilePlus2, FileSignature, IdCard, Layers, Pencil, Plus, Search, Sparkles, Trash2, Wand2,
} from 'lucide-react'
import { api } from '../../lib/api'
import { useAction, useDepartments } from '../../lib/queries'
import type {
  EmployeeSalary, GradeInput, PayProfileInput, ProfileRow, RevisionInput, SalaryGrade, SalaryListRow, SalaryRevision, SalaryRevisionType,
} from '../../lib/types/payroll'
import { cn, fmtDate, isoDate } from '../../lib/utils'
import {
  Avatar, Badge, Button, Card, CardHeader, ConfirmDialog, Drawer, EmptyState, ErrorState, Field, Input, Modal, PageHeader, Select, Skeleton, Stat,
  Table, Tabs, Td, Textarea, Th, useDebounced,
} from '../../components/ui'
import { EmployeePicker, MoneyInput } from './components'
import { inr, inr0, inrShort } from './format'

type Tab = 'grades' | 'employees' | 'profiles'
const r2 = (v: number) => Math.round(v * 100) / 100
const autoPf = (basic: number) => Math.min(1800, Math.round(basic * 0.12))
const autoEsi = (gross: number, rate: number) => (gross <= 21000 ? Math.ceil(gross * rate) : 0)

export default function Salary() {
  const [params, setParams] = useSearchParams()
  const tab = (['grades', 'employees', 'profiles'].includes(params.get('tab') ?? '') ? params.get('tab') : 'employees') as Tab
  const setTab = (t: Tab) => setParams((p) => { p.set('tab', t); return p }, { replace: true })
  return (
    <div>
      <PageHeader title="Salaries" subtitle="Salary structures, employee salary letters and bank / statutory details" icon={<BadgeIndianRupee />} />
      <Tabs value={tab} onChange={setTab} tabs={[
        { value: 'grades', label: <><Layers className="size-4" /> Salary structures</> },
        { value: 'employees', label: <><FileSignature className="size-4" /> Employee salaries</> },
        { value: 'profiles', label: <><Banknote className="size-4" /> Pay profiles</> },
      ]} />
      <div className="mt-5">
        {tab === 'grades' && <GradesTab />}
        {tab === 'employees' && <EmployeesTab />}
        {tab === 'profiles' && <ProfilesTab />}
      </div>
    </div>
  )
}

// ================================================================ Grades
const useGrades = () => useQuery({ queryKey: ['payroll', 'grades'], queryFn: () => api.get<SalaryGrade[]>('/api/payroll/grades') })

function GradesTab() {
  const q = useGrades()
  const [search, setSearch] = useState('')
  const [show, setShow] = useState<'active' | 'all'>('active')
  const [editing, setEditing] = useState<SalaryGrade | 'new' | null>(null)
  const [deleting, setDeleting] = useState<SalaryGrade | null>(null)
  const del = useAction((id: number) => api.del(`/api/payroll/grades/${id}`), { success: 'Grade deleted', invalidate: [['payroll', 'grades']], onSuccess: () => setDeleting(null) })
  const rows = (q.data ?? []).filter((g) => (show === 'all' || g.isActive) && g.name.toLowerCase().includes(search.trim().toLowerCase()))
  return (
    <Card>
      <CardHeader title="Salary structures" subtitle="Monthly templates. Picking one on a salary letter pre-fills the amounts." icon={<Layers className="size-4.5" />}
        action={<Button size="sm" icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>New grade</Button>} />
      <div className="flex flex-wrap gap-2 px-5 pb-4">
        <div className="min-w-48 flex-1"><Input icon={<Search />} placeholder="Search grades…" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
        <Select className="w-40" value={show} onChange={(e) => setShow(e.target.value as 'active' | 'all')}><option value="active">Active only</option><option value="all">All grades</option></Select>
      </div>
      {q.isLoading ? <div className="space-y-2 px-5 pb-5">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-12" />)}</div>
        : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} />
        : rows.length === 0 ? <EmptyState icon={<Layers />} title="No grades" description="Create your first salary structure." action={<Button size="sm" onClick={() => setEditing('new')}>New grade</Button>} />
        : (
          <Table>
            <thead><tr><Th>Grade</Th><Th className="text-right">Basic</Th><Th className="text-right">Gross</Th><Th className="text-right">Deduction</Th><Th className="text-right">Net</Th><Th className="text-right">CTC / month</Th><Th className="text-right">Staff</Th><Th>Effective</Th><Th /></tr></thead>
            <tbody>
              {rows.map((g) => (
                <tr key={g.id} className="hover:bg-brand-50/40 dark:hover:bg-white/[0.03]">
                  <Td><div className="font-semibold">{g.name}</div>{g.notes && <div className="max-w-64 truncate text-xs text-muted">{g.notes}</div>}</Td>
                  <Td className="text-right tabular">{inr0(g.basic)}</Td>
                  <Td className="text-right tabular">{inr0(g.gross)}</Td>
                  <Td className="text-right tabular">{inr0(g.deduction)}</Td>
                  <Td className="text-right tabular">{inr0(g.net)}</Td>
                  <Td className="text-right font-bold tabular">{inr0(g.ctc)}</Td>
                  <Td className="text-right tabular">{g.staff}</Td>
                  <Td className="text-xs whitespace-nowrap">{fmtDate(g.effectiveFrom, 'MMM yyyy')} – {g.effectiveTo ? fmtDate(g.effectiveTo, 'MMM yyyy') : 'open'} {!g.isActive && <Badge>Inactive</Badge>}</Td>
                  <Td className="text-right whitespace-nowrap">
                    <Button size="icon" variant="ghost" aria-label="Edit grade" onClick={() => setEditing(g)}><Pencil className="size-4" /></Button>
                    <Button size="icon" variant="ghost" aria-label="Delete grade" onClick={() => setDeleting(g)}><Trash2 className="size-4" /></Button>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      {editing && <GradeDrawer grade={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      <ConfirmDialog open={!!deleting} onClose={() => setDeleting(null)} tone="danger" title={`Delete ${deleting?.name}?`} confirmLabel="Delete" loading={del.isPending}
        description="Grades linked to salary letters can't be deleted — mark them inactive instead." onConfirm={() => deleting && del.mutate(deleting.id)} />
    </Card>
  )
}

function GradeDrawer({ grade, onClose }: { grade: SalaryGrade | null; onClose: () => void }) {
  const [v, setV] = useState<GradeInput>(() => grade ? { ...grade } : {
    name: '', basic: 0, hra: 0, conveyance: 1600, otherAllowance: 0, employeePf: 0, employeeEsi: 0, employerPf: null, employerEsi: 0,
    effectiveFrom: isoDate(new Date(new Date().getFullYear(), 3, 1)), effectiveTo: null, isActive: true, notes: null,
  })
  const set = <K extends keyof GradeInput>(k: K, val: GradeInput[K]) => setV((s) => ({ ...s, [k]: val }))
  const gross = v.basic + v.hra + v.conveyance + v.otherAllowance
  const ded = v.employeePf + v.employeeEsi
  const erPf = v.employerPf ?? v.employeePf
  const save = useAction(() => (grade ? api.put(`/api/payroll/grades/${grade.id}`, v) : api.post('/api/payroll/grades', v)), {
    success: grade ? 'Grade updated' : 'Grade created', invalidate: [['payroll', 'grades']], onSuccess: onClose,
  })
  const fe = (k: string) => save.error?.field(k)
  const autoCalc = () => setV((s) => {
    const g = s.basic + s.hra + s.conveyance + s.otherAllowance
    return { ...s, employeePf: autoPf(s.basic), employerPf: autoPf(s.basic), employeeEsi: autoEsi(g, 0.0075), employerEsi: autoEsi(g, 0.0325) }
  })
  return (
    <Drawer open onClose={onClose} title={grade ? `Edit ${grade.name}` : 'New salary grade'} description="All amounts are monthly."
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} onClick={() => save.mutate()}>{grade ? 'Save changes' : 'Create grade'}</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Grade name" required className="sm:col-span-2" error={fe('name')}><Input value={v.name} onChange={(e) => set('name', e.target.value)} placeholder="e.g. G3 · Professional" /></Field>
        <Field label="Basic" required error={fe('basic')}><MoneyInput value={v.basic} onChange={(x) => set('basic', x)} /></Field>
        <Field label="HRA"><MoneyInput value={v.hra} onChange={(x) => set('hra', x)} /></Field>
        <Field label="Conveyance"><MoneyInput value={v.conveyance} onChange={(x) => set('conveyance', x)} /></Field>
        <Field label="Other allowance"><MoneyInput value={v.otherAllowance} onChange={(x) => set('otherAllowance', x)} /></Field>
        <div className="flex items-center justify-between sm:col-span-2">
          <span className="text-xs font-semibold tracking-wider text-muted uppercase">Statutory</span>
          <Button size="sm" variant="ghost" icon={<Wand2 className="size-3.5" />} onClick={autoCalc}>Auto-calculate PF / ESI</Button>
        </div>
        <Field label="Employee PF"><MoneyInput value={v.employeePf} onChange={(x) => set('employeePf', x)} /></Field>
        <Field label="Employee ESI"><MoneyInput value={v.employeeEsi} onChange={(x) => set('employeeEsi', x)} /></Field>
        <Field label="Employer PF" hint="Defaults to employee PF"><MoneyInput value={erPf} onChange={(x) => set('employerPf', x)} /></Field>
        <Field label="Employer ESI"><MoneyInput value={v.employerEsi} onChange={(x) => set('employerEsi', x)} /></Field>
        <Field label="Effective from" required><Input type="date" value={v.effectiveFrom} onChange={(e) => set('effectiveFrom', e.target.value)} /></Field>
        <Field label="Effective to" error={fe('effectiveTo')}><Input type="date" value={v.effectiveTo ?? ''} onChange={(e) => set('effectiveTo', e.target.value || null)} /></Field>
        <Field label="Notes" className="sm:col-span-2"><Textarea value={v.notes ?? ''} onChange={(e) => set('notes', e.target.value || null)} /></Field>
        <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" className="size-4 accent-[var(--color-brand-600)]" checked={v.isActive} onChange={(e) => set('isActive', e.target.checked)} /> Active</label>
      </div>
      <div className="mt-5 grid grid-cols-2 gap-3 rounded-2xl bg-aurora p-4 sm:grid-cols-4">
        {[['Gross', gross], ['Deduction', ded], ['Net', gross - ded], ['Fixed CTC', gross + erPf + v.employerEsi]].map(([k, x]) => (
          <div key={k as string}><div className="text-xs text-muted">{k}</div><div className={cn('font-bold tabular', k === 'Fixed CTC' && 'text-gradient text-lg')}>{inr(x as number)}</div></div>
        ))}
        <div className="col-span-2 text-xs text-muted sm:col-span-4">Annual fixed CTC: <b className="text-fg">{inr((gross + erPf + v.employerEsi) * 12)}</b></div>
      </div>
    </Drawer>
  )
}

// ================================================================ Employee salaries
function EmployeesTab() {
  const [params, setParams] = useSearchParams()
  const selected = Number(params.get('emp')) || null
  const select = (id: number | null) => setParams((p) => { if (id) p.set('emp', String(id)); else p.delete('emp'); return p }, { replace: true })
  const [search, setSearch] = useState('')
  const [dept, setDept] = useState('')
  const term = useDebounced(search)
  const depts = useDepartments()
  const list = useQuery({
    queryKey: ['payroll', 'salaries', term, dept],
    queryFn: () => api.get<SalaryListRow[]>(`/api/payroll/salaries?search=${encodeURIComponent(term)}${dept ? `&departmentId=${dept}` : ''}`),
  })
  const rows = list.data ?? []
  const totalCtc = rows.reduce((a, r) => a + (r.annualCtc ?? 0), 0)
  const missing = rows.filter((r) => r.annualCtc === null).length

  return (
    <div className="grid gap-6 xl:grid-cols-[400px_1fr]">
      <Card className="flex max-h-[calc(100vh-14rem)] min-h-96 flex-col">
        <div className="space-y-2 p-4">
          <Input icon={<Search />} placeholder="Search employee or code…" value={search} onChange={(e) => setSearch(e.target.value)} />
          <Select value={dept} onChange={(e) => setDept(e.target.value)}>
            <option value="">All departments</option>
            {depts.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </Select>
          <div className="flex justify-between text-xs text-muted"><span>{rows.length} employees · {inrShort(totalCtc)} CTC</span>{missing > 0 && <span className="text-amber-600">{missing} without salary</span>}</div>
        </div>
        <div className="flex-1 overflow-y-auto border-t border-border">
          {list.isLoading ? <div className="space-y-2 p-4">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-12" />)}</div>
            : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} />
            : rows.length === 0 ? <EmptyState title="No employees found" />
            : rows.map((r) => (
              <button key={r.id} type="button" onClick={() => select(r.id)}
                className={cn('flex w-full cursor-pointer items-center gap-3 border-b border-border/60 px-4 py-2.5 text-left transition-colors hover:bg-brand-50/50 dark:hover:bg-white/[0.03]',
                  selected === r.id && 'bg-brand-50 dark:bg-brand-500/10')}>
                <Avatar name={r.name} id={r.id} size="sm" />
                <div className="min-w-0 flex-1"><div className="truncate text-sm font-medium">{r.name}</div><div className="truncate text-xs text-muted">{r.employeeCode} · {r.designation}</div></div>
                <div className="text-right">
                  {r.annualCtc !== null ? <div className="text-sm font-semibold tabular">{inrShort(r.annualCtc)}</div> : <Badge tone="amber">No salary</Badge>}
                  {!r.hasProfile && <div className="text-[10px] text-rose-500">No bank details</div>}
                </div>
              </button>
            ))}
        </div>
      </Card>
      {selected ? <EmployeeSalaryPanel employeeId={selected} /> : (
        <Card className="grid place-items-center">
          <EmptyState icon={<FileSignature />} title="Select an employee" description="See their current salary, salary-letter history and add a revision."
            action={<div className="w-80 text-left"><EmployeePicker value={null} onChange={select} /></div>} />
        </Card>
      )}
    </div>
  )
}

function EmployeeSalaryPanel({ employeeId }: { employeeId: number }) {
  const q = useQuery({ queryKey: ['payroll', 'employee-salary', employeeId], queryFn: () => api.get<EmployeeSalary>(`/api/payroll/employees/${employeeId}/salary`) })
  const [editing, setEditing] = useState<SalaryRevision | 'new' | null>(null)
  const [deleting, setDeleting] = useState<SalaryRevision | null>(null)
  const [profileOpen, setProfileOpen] = useState(false)
  const del = useAction((id: number) => api.del(`/api/payroll/revisions/${id}`), { success: 'Revision deleted', invalidate: [['payroll']], onSuccess: () => setDeleting(null) })
  if (q.isLoading) return <div className="space-y-4"><Skeleton className="h-48 rounded-2xl" /><Skeleton className="h-72 rounded-2xl" /></div>
  if (q.isError || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  const { employee: e, current: c, revisions, profile } = q.data
  return (
    <div className="space-y-6">
      <div className="relative overflow-hidden rounded-3xl border border-border bg-aurora p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-4">
            <Avatar name={e.name} id={e.id} size="lg" />
            <div>
              <h2 className="font-display text-xl font-extrabold">{e.name}</h2>
              <p className="text-sm text-muted">{e.employeeCode} · {e.designation} · {e.department}</p>
              <p className="text-xs text-muted">Joined {fmtDate(e.dateOfJoining)}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" icon={<Banknote className="size-4" />} onClick={() => setProfileOpen(true)}>Pay profile</Button>
            <Button size="sm" icon={<FilePlus2 className="size-4" />} onClick={() => setEditing('new')}>Add revision</Button>
          </div>
        </div>
        {c ? (
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Annual CTC" value={inrShort(c.annualCtc)} tone="brand" icon={<BadgeIndianRupee />} hint={inr0(c.annualCtc)} />
            <Stat label="Monthly gross" value={inrShort(c.gross)} tone="violet" icon={<Layers />} hint={`Net ${inr0(c.net)}`} />
            <Stat label="Variable (PI)" value={c.pi ? inrShort(c.pi) : '—'} tone="amber" icon={<Sparkles />} hint={c.pi ? `${inr0(c.annualPi)} / year` : 'No variable pay'} />
            <Stat label="Effective" value={fmtDate(c.effectiveFrom, 'MMM yy')} tone="green" icon={<FileSignature />} hint={`${c.type} · ${c.letterNumber}`} />
          </div>
        ) : (
          <div className="mt-5 flex items-center gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
            <CircleAlert className="size-4" /> No accepted salary is effective yet — add a joining letter so this employee is included in payroll.
          </div>
        )}
        {!profile.accountNumber && <p className="mt-3 text-xs text-rose-600">Bank details are missing — payslips will show a blank account number.</p>}
      </div>

      <Card>
        <CardHeader title="Salary history" subtitle="All amounts monthly unless marked annual. The latest accepted, effective letter is the current salary." icon={<FileSignature className="size-4.5" />} />
        {revisions.length === 0 ? <EmptyState icon={<FileSignature />} title="No salary letters yet" action={<Button size="sm" onClick={() => setEditing('new')}>Add revision</Button>} /> : (
          <Table>
            <thead>
              <tr>
                <Th className="border-r">Letter</Th><GroupTh span={3} className="border-r text-center !text-brand-600">Annual</GroupTh>
                <GroupTh span={5} className="border-r text-center !text-emerald-600">Earnings</GroupTh><GroupTh span={2} className="border-r text-center !text-rose-600">Deductions</GroupTh>
                <GroupTh span={2} className="text-center !text-sky-600">Company contribution</GroupTh><Th />
              </tr>
              <tr>
                <Th className="border-r">Type · effective</Th><Th className="text-right">Fixed</Th><Th className="text-right">PI</Th><Th className="border-r text-right">CTC</Th>
                <Th className="text-right">Basic</Th><Th className="text-right">HRA</Th><Th className="text-right">Conv.</Th><Th className="text-right">Other</Th><Th className="border-r text-right">PI</Th>
                <Th className="text-right">PF</Th><Th className="border-r text-right">ESI</Th><Th className="text-right">PF</Th><Th className="text-right">ESI</Th><Th />
              </tr>
            </thead>
            <tbody>
              {revisions.map((r) => (
                <tr key={r.id} className={cn(c?.id === r.id && 'bg-emerald-50/50 dark:bg-emerald-500/5', !r.accepted && 'opacity-70')}>
                  <Td className="border-r whitespace-nowrap">
                    <div className="flex items-center gap-1.5 font-medium">{r.type}{c?.id === r.id && <Badge tone="green">Current</Badge>}{!r.accepted && <Badge tone="amber">Not accepted</Badge>}</div>
                    <div className="text-xs text-muted">{fmtDate(r.effectiveFrom, 'MMM yyyy')} · {r.letterNumber}{r.grade ? ` · ${r.grade}` : ''}</div>
                  </Td>
                  <Td className="text-right tabular">{inr0(r.annualFixed)}</Td><Td className="text-right tabular">{inr0(r.annualPi)}</Td><Td className="border-r text-right font-bold tabular">{inr0(r.annualCtc)}</Td>
                  <Td className="text-right tabular">{inr0(r.basic)}</Td><Td className="text-right tabular">{inr0(r.hra)}</Td><Td className="text-right tabular">{inr0(r.conveyance)}</Td>
                  <Td className="text-right tabular">{inr0(r.otherAllowance)}</Td><Td className="border-r text-right tabular">{inr0(r.pi)}</Td>
                  <Td className="text-right tabular">{inr0(r.pf)}</Td><Td className="border-r text-right tabular">{inr0(r.esi)}</Td>
                  <Td className="text-right tabular">{inr0(r.employerPf)}</Td><Td className="text-right tabular">{inr0(r.employerEsi)}</Td>
                  <Td className="text-right whitespace-nowrap">
                    <Button size="icon" variant="ghost" aria-label="Edit revision" onClick={() => setEditing(r)}><Pencil className="size-4" /></Button>
                    <Button size="icon" variant="ghost" aria-label="Delete revision" onClick={() => setDeleting(r)}><Trash2 className="size-4" /></Button>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      {editing && <RevisionDrawer employeeId={employeeId} designation={e.designation} revision={editing === 'new' ? null : editing} base={c} onClose={() => setEditing(null)} />}
      {profileOpen && <ProfileModal employeeId={employeeId} name={e.name} initial={profile} onClose={() => setProfileOpen(false)} />}
      <ConfirmDialog open={!!deleting} onClose={() => setDeleting(null)} tone="danger" title="Delete this salary letter?" confirmLabel="Delete" loading={del.isPending}
        description="Letters already used in payroll can't be deleted." onConfirm={() => deleting && del.mutate(deleting.id)} />
    </div>
  )
}

const TYPES: SalaryRevisionType[] = ['Joining', 'Confirmation', 'Increment']

function RevisionDrawer({ employeeId, designation, revision, base, onClose }: { employeeId: number; designation: string; revision: SalaryRevision | null; base: SalaryRevision | null; onClose: () => void }) {
  const grades = useGrades()
  const [now] = useState(() => new Date())
  const [v, setV] = useState<RevisionInput>(() => {
    const src = revision ?? base
    return {
      employeeId, gradeId: src?.gradeId ?? null, type: revision?.type ?? (base ? 'Increment' : 'Joining'),
      letterNumber: revision?.letterNumber ?? `STS/HR/${now.getFullYear()}/`, givenDate: revision?.givenDate ?? isoDate(now),
      effectiveFrom: (revision?.effectiveFrom ?? isoDate(new Date(now.getFullYear(), now.getMonth() + 1, 1))).slice(0, 7),
      designation: revision?.designation ?? designation, annualPi: revision?.annualPi ?? 0,
      basic: src?.basic ?? 0, hra: src?.hra ?? 0, conveyance: src?.conveyance ?? 1600, otherAllowance: src?.otherAllowance ?? 0, pi: src?.pi ?? 0,
      pf: src?.pf ?? 0, esi: src?.esi ?? 0, employerPf: src?.employerPf ?? 0, employerEsi: src?.employerEsi ?? 0,
      accepted: revision?.accepted ?? true, remarks: revision?.remarks ?? null,
    }
  })
  const set = <K extends keyof RevisionInput>(k: K, val: RevisionInput[K]) => setV((s) => ({ ...s, [k]: val }))
  const pickGrade = (id: number | null) => {
    const g = grades.data?.find((x) => x.id === id)
    setV((s) => g ? { ...s, gradeId: g.id, basic: g.basic, hra: g.hra, conveyance: g.conveyance, otherAllowance: g.otherAllowance, pf: g.employeePf, esi: g.employeeEsi, employerPf: g.employerPf, employerEsi: g.employerEsi } : { ...s, gradeId: null })
  }
  const scale = (pct: number) => setV((s) => {
    const k = 1 + pct / 100
    const basic = Math.round(s.basic * k), hra = Math.round(s.hra * k), other = Math.round(s.otherAllowance * k), pi = Math.round(s.pi * k)
    const gross = basic + hra + s.conveyance + other
    return { ...s, basic, hra, otherAllowance: other, pi, pf: autoPf(basic), employerPf: autoPf(basic), esi: autoEsi(gross, 0.0075), employerEsi: autoEsi(gross, 0.0325) }
  })
  const gross = v.basic + v.hra + v.conveyance + v.otherAllowance
  const annualFixed = (gross + v.employerPf + v.employerEsi) * 12
  const annualPi = v.annualPi > 0 ? v.annualPi : v.pi * 12
  const body = { ...v, effectiveFrom: `${v.effectiveFrom}-01` }
  const save = useAction(() => (revision ? api.put(`/api/payroll/revisions/${revision.id}`, body) : api.post('/api/payroll/revisions', body)), {
    success: revision ? 'Salary letter updated' : 'Salary letter added', invalidate: [['payroll']], onSuccess: onClose,
  })
  const fe = (k: string) => save.error?.field(k)
  return (
    <Drawer open onClose={onClose} title={revision ? 'Edit salary letter' : 'New salary letter'} description="Monthly amounts. Choosing a grade pre-fills the numbers." width="max-w-2xl"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} onClick={() => save.mutate()}>{revision ? 'Save changes' : 'Add letter'}</Button></>}>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Type" required><Select value={v.type} onChange={(e) => set('type', e.target.value as SalaryRevisionType)}>{TYPES.map((t) => <option key={t}>{t}</option>)}</Select></Field>
        <Field label="Letter number" required error={fe('letterNumber')}><Input value={v.letterNumber} onChange={(e) => set('letterNumber', e.target.value)} /></Field>
        <Field label="Given on" required error={fe('givenDate')}><Input type="date" value={v.givenDate} onChange={(e) => set('givenDate', e.target.value)} /></Field>
        <Field label="Effective month" required><Input type="month" value={v.effectiveFrom} onChange={(e) => set('effectiveFrom', e.target.value)} /></Field>
        <Field label="Designation"><Input value={v.designation ?? ''} onChange={(e) => set('designation', e.target.value)} /></Field>
        <Field label="Salary grade">
          <Select value={v.gradeId ?? ''} onChange={(e) => pickGrade(e.target.value ? Number(e.target.value) : null)}>
            <option value="">Custom (no grade)</option>
            {grades.data?.filter((g) => g.isActive || g.id === v.gradeId).map((g) => <option key={g.id} value={g.id}>{g.name} · {inr0(g.ctc)}</option>)}
          </Select>
        </Field>
      </div>
      {base && !revision && (
        <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-muted">Quick increment on current salary:
          {[5, 8, 10, 12, 15].map((p) => <Button key={p} size="sm" variant="outline" onClick={() => scale(p)}>+{p}%</Button>)}
        </div>
      )}
      <div className="mt-4 grid gap-4 sm:grid-cols-3">
        <Field label="Basic" required error={fe('basic')}><MoneyInput value={v.basic} onChange={(x) => set('basic', x)} /></Field>
        <Field label="HRA"><MoneyInput value={v.hra} onChange={(x) => set('hra', x)} /></Field>
        <Field label="Conveyance"><MoneyInput value={v.conveyance} onChange={(x) => set('conveyance', x)} /></Field>
        <Field label="Other allowance"><MoneyInput value={v.otherAllowance} onChange={(x) => set('otherAllowance', x)} /></Field>
        <Field label="Performance incentive" hint="Monthly, at 100% score"><MoneyInput value={v.pi} onChange={(x) => set('pi', x)} /></Field>
        <Field label="Annual PI" hint="Blank = monthly PI × 12"><MoneyInput value={v.annualPi} onChange={(x) => set('annualPi', x)} /></Field>
        <Field label="Employee PF"><MoneyInput value={v.pf} onChange={(x) => set('pf', x)} /></Field>
        <Field label="Employee ESI"><MoneyInput value={v.esi} onChange={(x) => set('esi', x)} /></Field>
        <div className="flex items-end"><Button variant="ghost" size="sm" icon={<Wand2 className="size-3.5" />} onClick={() => setV((s) => {
          const g = s.basic + s.hra + s.conveyance + s.otherAllowance
          return { ...s, pf: autoPf(s.basic), employerPf: autoPf(s.basic), esi: autoEsi(g, 0.0075), employerEsi: autoEsi(g, 0.0325) }
        })}>Auto PF / ESI</Button></div>
        <Field label="Employer PF"><MoneyInput value={v.employerPf} onChange={(x) => set('employerPf', x)} /></Field>
        <Field label="Employer ESI"><MoneyInput value={v.employerEsi} onChange={(x) => set('employerEsi', x)} /></Field>
        <Field label="Status">
          <Select value={v.accepted ? '1' : '0'} onChange={(e) => set('accepted', e.target.value === '1')}><option value="1">Accepted</option><option value="0">Not accepted</option></Select>
        </Field>
        <Field label="Remarks" className="sm:col-span-3"><Textarea value={v.remarks ?? ''} onChange={(e) => set('remarks', e.target.value || null)} /></Field>
      </div>
      <div className="mt-5 grid grid-cols-2 gap-3 rounded-2xl bg-aurora p-4 sm:grid-cols-4">
        {[['Monthly gross', gross], ['Monthly net', gross - v.pf - v.esi], ['Annual fixed', annualFixed], ['Annual CTC', r2(annualFixed + annualPi)]].map(([k, x]) => (
          <div key={k as string}><div className="text-xs text-muted">{k}</div><div className={cn('font-bold tabular', k === 'Annual CTC' && 'text-gradient text-lg')}>{inr(x as number)}</div></div>
        ))}
      </div>
    </Drawer>
  )
}

// ================================================================ Pay profiles
function ProfilesTab() {
  const [search, setSearch] = useState('')
  const [missing, setMissing] = useState(false)
  const [dept, setDept] = useState('')
  const term = useDebounced(search)
  const depts = useDepartments()
  const q = useQuery({
    queryKey: ['payroll', 'profiles', term, missing, dept],
    queryFn: () => api.get<ProfileRow[]>(`/api/payroll/profiles?search=${encodeURIComponent(term)}&missingOnly=${missing}${dept ? `&departmentId=${dept}` : ''}`),
  })
  const [editing, setEditing] = useState<ProfileRow | null>(null)
  const rows = q.data ?? []
  return (
    <Card>
      <CardHeader title="Pay profiles" subtitle="Bank account and statutory numbers used on payslips. Employees see their own masked." icon={<IdCard className="size-4.5" />} />
      <div className="flex flex-wrap gap-2 px-5 pb-4">
        <div className="min-w-48 flex-1"><Input icon={<Search />} placeholder="Search employee or code…" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
        <Select className="w-48" value={dept} onChange={(e) => setDept(e.target.value)}>
          <option value="">All departments</option>{depts.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </Select>
        <label className="flex items-center gap-2 rounded-xl border border-border px-3 text-sm">
          <input type="checkbox" className="size-4 accent-[var(--color-brand-600)]" checked={missing} onChange={(e) => setMissing(e.target.checked)} /> Incomplete only
        </label>
      </div>
      {q.isLoading ? <div className="space-y-2 px-5 pb-5">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-12" />)}</div>
        : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} />
        : rows.length === 0 ? <EmptyState icon={<IdCard />} title={missing ? 'Every profile is complete' : 'No employees found'} />
        : (
          <Table>
            <thead><tr><Th>Employee</Th><Th>Bank</Th><Th>Account</Th><Th>IFSC</Th><Th>PAN</Th><Th>UAN</Th><Th>PF / ESI no.</Th><Th /></tr></thead>
            <tbody>
              {rows.map((r) => {
                const p = r.profile
                return (
                  <tr key={r.id} className="hover:bg-brand-50/40 dark:hover:bg-white/[0.03]">
                    <Td><div className="flex items-center gap-2.5"><Avatar name={r.name} id={r.id} size="sm" /><div><div className="font-medium">{r.name}</div><div className="text-xs text-muted">{r.employeeCode} · {r.department}</div></div></div></Td>
                    <Td>{p?.bankName ?? <span className="text-muted">—</span>}</Td>
                    <Td className="font-mono text-xs">{p?.accountNumber ?? <Badge tone="red">Missing</Badge>}</Td>
                    <Td className="font-mono text-xs">{p?.ifsc ?? '—'}</Td>
                    <Td className="font-mono text-xs">{p?.pan ?? <Badge tone="red">Missing</Badge>}</Td>
                    <Td className="font-mono text-xs">{p?.uan ?? '—'}</Td>
                    <Td className="text-xs"><div className="font-mono">{p?.pfNumber ?? '—'}</div><div className="font-mono text-muted">{p?.esiNumber ?? ''}</div></Td>
                    <Td className="text-right"><Button size="icon" variant="ghost" aria-label="Edit pay profile" onClick={() => setEditing(r)}><Pencil className="size-4" /></Button></Td>
                  </tr>
                )
              })}
            </tbody>
          </Table>
        )}
      {editing && <ProfileModal employeeId={editing.id} name={editing.name} initial={editing.profile} onClose={() => setEditing(null)} />}
    </Card>
  )
}

function ProfileModal({ employeeId, name, initial, onClose }: { employeeId: number; name: string; initial: Partial<PayProfileInput> | null; onClose: () => void }) {
  const [v, setV] = useState<PayProfileInput>({
    bankName: initial?.bankName ?? '', accountNumber: initial?.accountNumber ?? '', ifsc: initial?.ifsc ?? '', pan: initial?.pan ?? '',
    uan: initial?.uan ?? '', pfNumber: initial?.pfNumber ?? '', esiNumber: initial?.esiNumber ?? '',
  })
  const save = useAction(() => api.put(`/api/payroll/profiles/${employeeId}`, v), { success: 'Pay profile saved', invalidate: [['payroll']], onSuccess: onClose })
  const fe = (k: string) => save.error?.field(k)
  const fields = useMemo(() => ([
    ['bankName', 'Bank name', ''], ['accountNumber', 'Account number', '6–20 digits'], ['ifsc', 'IFSC', 'ABCD0123456'], ['pan', 'PAN', 'ABCDE1234F'],
    ['uan', 'UAN', '12 digits'], ['pfNumber', 'PF number', ''], ['esiNumber', 'ESI number', ''],
  ] as const), [])
  return (
    <Modal open onClose={onClose} title={`Pay profile · ${name}`} description="Bank details are never written to the audit log."
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} onClick={() => save.mutate()}>Save</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        {fields.map(([k, label, ph]) => (
          <Field key={k} label={label} error={fe(k)} className={k === 'bankName' ? 'sm:col-span-2' : undefined}>
            <Input value={v[k] ?? ''} placeholder={ph} onChange={(e) => setV({ ...v, [k]: e.target.value })} className={k !== 'bankName' ? 'font-mono uppercase' : undefined} />
          </Field>
        ))}
      </div>
    </Modal>
  )
}

function GroupTh({ span, className, children }: { span: number; className?: string; children: string }) {
  return <th colSpan={span} className={cn('border-b border-border bg-surface-2/70 px-4 pt-3 pb-1 text-[11px] font-bold tracking-[0.08em] uppercase whitespace-nowrap', className)}>{children}</th>
}
