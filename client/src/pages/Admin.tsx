import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { keepPreviousData, useQuery, type QueryKey } from '@tanstack/react-query'
import { toast } from 'sonner'
import { format, isWeekend } from 'date-fns'
import {
  BadgeCheck, Building2, CalendarDays, FolderKanban, Megaphone, Pencil, Pin, Plus, RefreshCw, ScrollText, Trash2, TreePalm,
} from 'lucide-react'
import { api, qs, type ApiError } from '../lib/api'
import { useAction, useDepartments, useDesignations, useEmployeeLookup, useLeaveTypes, useProjects } from '../lib/queries'
import type { Announcement, AuditEntry, Department, Designation, Holiday, LeaveType, Paged, Project } from '../lib/types'
import { ago, cn, fmtDate, isoDate, toDate } from '../lib/utils'
import {
  Avatar, Badge, Button, Card, CardHeader, ConfirmDialog, EmptyState, ErrorState, Field, Input, Modal, PageHeader, Pagination, Select, Skeleton,
  StatusBadge, Table, Td, Textarea, Th, type Tone,
} from '../components/ui'

type Section = 'departments' | 'designations' | 'leave-types' | 'holidays' | 'projects' | 'announcements' | 'audit'
const SECTIONS: { value: Section; label: string; icon: ReactNode; hint: string }[] = [
  { value: 'departments', label: 'Departments', icon: <Building2 />, hint: 'Teams, heads & headcount' },
  { value: 'designations', label: 'Designations', icon: <BadgeCheck />, hint: 'Job titles & levels' },
  { value: 'leave-types', label: 'Leave types', icon: <TreePalm />, hint: 'Quotas & rules' },
  { value: 'holidays', label: 'Holidays', icon: <CalendarDays />, hint: 'Company holiday calendar' },
  { value: 'projects', label: 'Projects', icon: <FolderKanban />, hint: 'Timesheet projects' },
  { value: 'announcements', label: 'Announcements', icon: <Megaphone />, hint: 'News on the dashboard' },
  { value: 'audit', label: 'Audit log', icon: <ScrollText />, hint: 'Who did what, when' },
]

const COLORS = ['#6366f1', '#0ea5e9', '#22c55e', '#14b8a6', '#f59e0b', '#f97316', '#ef4444', '#ec4899', '#8b5cf6', '#64748b']
const CATEGORIES = ['General', 'Policy', 'Event', 'Celebration', 'IT', 'Holiday']

// ---------------- shared bits ----------------
/** Save helper: inline field errors from the API, toast for everything else. */
function useSave<V>(fn: (v: V) => Promise<unknown>, success: string, invalidate: QueryKey[], onDone: () => void) {
  const m = useAction(fn, { success, invalidate, onSuccess: onDone, silentError: true })
  return {
    save: (v: V) => m.mutate(v, { onError: (e: ApiError) => { if (!Object.keys(e.fieldErrors).length) toast.error(e.message) } }),
    pending: m.isPending,
    err: (k: string) => m.error?.field(k),
  }
}

function useDelete(fn: (id: number) => Promise<unknown>, success: string, invalidate: QueryKey[], onDone: () => void) {
  const m = useAction(fn, { success, invalidate, onSuccess: onDone, silentError: true })
  return {
    remove: (id: number) => m.mutate(id, { onError: (e: ApiError) => { toast.error("Couldn't delete", { description: e.message }); onDone() } }),
    pending: m.isPending,
  }
}

function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  const id = useId()
  return (
    <div className="flex items-start justify-between gap-3 rounded-xl border border-border p-3">
      <div className="min-w-0">
        <div className="text-sm font-medium" id={id}>{label}</div>
        {hint && <div className="text-xs text-muted">{hint}</div>}
      </div>
      <button type="button" role="switch" aria-checked={checked} aria-labelledby={id} onClick={() => onChange(!checked)}
        className={cn('relative h-6 w-10 shrink-0 cursor-pointer rounded-full transition-colors', checked ? 'bg-brand-600' : 'bg-slate-300 dark:bg-slate-700')}>
        <span className={cn('absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow transition-transform', checked && 'translate-x-4')} />
      </button>
    </div>
  )
}

function ColorPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div>
      <div className="mb-1.5 text-xs font-medium text-muted">Colour</div>
      <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label="Colour">
        {COLORS.map((c) => (
          <button key={c} type="button" role="radio" aria-checked={value.toLowerCase() === c} aria-label={c} onClick={() => onChange(c)}
            className={cn('size-7 cursor-pointer rounded-full ring-2 ring-offset-2 ring-offset-surface transition', value.toLowerCase() === c ? 'ring-fg' : 'ring-transparent hover:scale-110')}
            style={{ background: c }} />
        ))}
        <label className="relative grid size-7 cursor-pointer place-items-center overflow-hidden rounded-full ring-1 ring-border"
          style={{ background: 'conic-gradient(red, yellow, lime, aqua, blue, magenta, red)' }} title="Custom colour">
          <input type="color" value={value} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 cursor-pointer opacity-0" aria-label="Custom colour" />
        </label>
        <span className="ml-1 inline-flex items-center gap-1.5 rounded-lg bg-surface-2 px-2 py-1 font-mono text-xs">
          <span className="size-3 rounded-sm" style={{ background: value }} />{value}
        </span>
      </div>
    </div>
  )
}

function TableSkeleton({ rows = 5 }: { rows?: number }) {
  return <div className="space-y-2 p-5">{Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-11" />)}</div>
}

function RowActions({ onEdit, onDelete, label }: { onEdit?: () => void; onDelete?: () => void; label: string }) {
  return (
    <div className="flex justify-end gap-1">
      {onEdit && <Button variant="ghost" size="icon" onClick={onEdit} aria-label={`Edit ${label}`} title="Edit"><Pencil className="size-4" /></Button>}
      {onDelete && <Button variant="ghost" size="icon" onClick={onDelete} aria-label={`Delete ${label}`} title="Delete" className="hover:text-rose-600"><Trash2 className="size-4" /></Button>}
    </div>
  )
}

const req = (touched: boolean, v: string, msg: string) => (touched && !v.trim() ? msg : undefined)

// ---------------- page ----------------
export default function Admin() {
  const [params, setParams] = useSearchParams()
  const raw = params.get('section') as Section | null
  const section: Section = raw && SECTIONS.some((s) => s.value === raw) ? raw : 'departments'
  const go = (s: Section) => setParams((p) => { const n = new URLSearchParams(p); n.set('section', s); return n }, { replace: true })

  return (
    <div className="space-y-6">
      <PageHeader title="HR settings" subtitle="Organisation structure, policies and the company calendar." />
      <div className="grid gap-6 lg:grid-cols-[230px_1fr]">
        <nav aria-label="Settings sections" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0">
          {SECTIONS.map((s) => (
            <button key={s.value} type="button" onClick={() => go(s.value)} aria-current={section === s.value ? 'page' : undefined}
              className={cn('flex shrink-0 cursor-pointer items-center gap-3 rounded-xl px-3 py-2 text-left text-sm transition-colors [&>svg]:size-4',
                section === s.value ? 'bg-brand-50 font-medium text-brand-700 dark:bg-brand-500/10 dark:text-brand-200' : 'text-muted hover:bg-surface-2 hover:text-fg')}>
              {s.icon}
              <span className="min-w-0">
                <span className="block whitespace-nowrap">{s.label}</span>
                <span className="hidden truncate text-xs font-normal text-muted lg:block">{s.hint}</span>
              </span>
            </button>
          ))}
        </nav>
        <div className="min-w-0 animate-fade-in" key={section}>
          {section === 'departments' && <Departments />}
          {section === 'designations' && <Designations />}
          {section === 'leave-types' && <LeaveTypes />}
          {section === 'holidays' && <Holidays />}
          {section === 'projects' && <Projects />}
          {section === 'announcements' && <Announcements />}
          {section === 'audit' && <AuditLog />}
        </div>
      </div>
    </div>
  )
}

// ---------------- departments ----------------
function Departments() {
  const q = useDepartments()
  const [editing, setEditing] = useState<Department | 'new' | null>(null)
  const [deleting, setDeleting] = useState<Department | null>(null)
  const del = useDelete((id) => api.del(`/api/departments/${id}`), 'Department deleted', [['departments'], ['admin']], () => setDeleting(null))

  return (
    <Card>
      <CardHeader title="Departments" icon={<Building2 className="size-4" />} subtitle={q.data ? `${q.data.length} departments` : 'Loading…'}
        action={<Button size="sm" icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>Add department</Button>} />
      {q.isPending ? <TableSkeleton /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.data.length === 0 ? (
        <EmptyState icon={<Building2 />} title="No departments yet" description="Create your first department to start organising people."
          action={<Button size="sm" onClick={() => setEditing('new')}>Add department</Button>} />
      ) : (
        <Table>
          <thead><tr><Th>Department</Th><Th>Head</Th><Th className="text-right">Headcount</Th><Th className="w-24" /></tr></thead>
          <tbody>
            {q.data.map((d) => (
              <tr key={d.id} className="transition-colors hover:bg-surface-2">
                <Td>
                  <div className="flex items-center gap-2"><span className="font-medium">{d.name}</span><Badge tone="gray">{d.code}</Badge></div>
                  {d.description && <div className="mt-0.5 max-w-md truncate text-xs text-muted" title={d.description}>{d.description}</div>}
                </Td>
                <Td>
                  {d.headName ? <span className="inline-flex items-center gap-2"><Avatar name={d.headName} id={d.headId ?? undefined} size="xs" />{d.headName}</span>
                    : <span className="text-muted">Not assigned</span>}
                </Td>
                <Td className="text-right font-medium tabular">{d.headcount}</Td>
                <Td><RowActions label={d.name} onEdit={() => setEditing(d)} onDelete={() => setDeleting(d)} /></Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      {editing && <DepartmentModal dept={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      <ConfirmDialog open={!!deleting} onClose={() => setDeleting(null)} tone="danger" confirmLabel="Delete" loading={del.pending}
        title={`Delete ${deleting?.name ?? 'department'}?`}
        description={deleting && deleting.headcount > 0 ? `${deleting.headcount} active employee(s) are in this department — move them out first.` : 'This permanently removes the department.'}
        onConfirm={() => deleting && del.remove(deleting.id)} />
    </Card>
  )
}

function DepartmentModal({ dept, onClose }: { dept: Department | null; onClose: () => void }) {
  const people = useEmployeeLookup()
  const [name, setName] = useState(dept?.name ?? '')
  const [code, setCode] = useState(dept?.code ?? '')
  const [description, setDescription] = useState(dept?.description ?? '')
  const [headId, setHeadId] = useState<number | ''>(dept?.headId ?? '')
  const [touched, setTouched] = useState(false)
  const s = useSave((body: object) => (dept ? api.put(`/api/departments/${dept.id}`, body) : api.post('/api/departments', body)),
    dept ? 'Department updated' : 'Department created', [['departments'], ['employees'], ['admin']], onClose)

  const submit = (e: FormEvent) => {
    e.preventDefault(); setTouched(true)
    if (!name.trim() || !code.trim()) return
    s.save({ name: name.trim(), code: code.trim(), description: description.trim() || null, headId: headId === '' ? null : headId })
  }
  return (
    <Modal open onClose={onClose} title={dept ? 'Edit department' : 'New department'}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="dept-form" loading={s.pending}>{dept ? 'Save changes' : 'Create'}</Button></>}>
      <form id="dept-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-3" noValidate>
        <Field label="Name" required className="sm:col-span-2" error={req(touched, name, 'Name is required.') ?? s.err('name')}>
          <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Engineering" maxLength={100} />
        </Field>
        <Field label="Code" required error={req(touched, code, 'Code is required.') ?? s.err('code')}>
          <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="ENG" maxLength={20} className="uppercase" />
        </Field>
        <Field label="Department head" className="sm:col-span-3" hint="Optional — usually the senior-most manager.">
          <Select value={headId} onChange={(e) => setHeadId(e.target.value ? Number(e.target.value) : '')} disabled={people.isPending}>
            <option value="">{people.isPending ? 'Loading people…' : 'No head assigned'}</option>
            {people.data?.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.designation} ({p.department})</option>)}
          </Select>
        </Field>
        <Field label="Description" className="sm:col-span-3">
          <Textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} placeholder="What does this team do?" />
        </Field>
      </form>
    </Modal>
  )
}

// ---------------- designations ----------------
function Designations() {
  const q = useDesignations()
  const [editing, setEditing] = useState<Designation | 'new' | null>(null)
  return (
    <Card>
      <CardHeader title="Designations" icon={<BadgeCheck className="size-4" />} subtitle="Job titles, ordered by level (1 = entry)"
        action={<Button size="sm" icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>Add designation</Button>} />
      {q.isPending ? <TableSkeleton /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.data.length === 0 ? (
        <EmptyState icon={<BadgeCheck />} title="No designations yet" action={<Button size="sm" onClick={() => setEditing('new')}>Add designation</Button>} />
      ) : (
        <Table>
          <thead><tr><Th>Title</Th><Th>Level</Th><Th className="w-20" /></tr></thead>
          <tbody>
            {q.data.map((d) => (
              <tr key={d.id} className="transition-colors hover:bg-surface-2">
                <Td className="font-medium">{d.title}</Td>
                <Td><Badge tone="brand">L{d.level}</Badge></Td>
                <Td><RowActions label={d.title} onEdit={() => setEditing(d)} /></Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      {editing && <DesignationModal item={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </Card>
  )
}

function DesignationModal({ item, onClose }: { item: Designation | null; onClose: () => void }) {
  const [title, setTitle] = useState(item?.title ?? '')
  const [level, setLevel] = useState(String(item?.level ?? 1))
  const [touched, setTouched] = useState(false)
  const s = useSave((body: object) => (item ? api.put(`/api/designations/${item.id}`, body) : api.post('/api/designations', body)),
    item ? 'Designation updated' : 'Designation created', [['designations'], ['employees']], onClose)
  const lvl = Number(level)
  const levelErr = touched && (!Number.isInteger(lvl) || lvl < 0 || lvl > 50) ? 'Enter a whole number between 0 and 50.' : undefined
  const submit = (e: FormEvent) => {
    e.preventDefault(); setTouched(true)
    if (!title.trim() || !Number.isInteger(lvl) || lvl < 0 || lvl > 50) return
    s.save({ title: title.trim(), level: lvl })
  }
  return (
    <Modal open onClose={onClose} size="sm" title={item ? 'Edit designation' : 'New designation'}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="des-form" loading={s.pending}>{item ? 'Save changes' : 'Create'}</Button></>}>
      <form id="des-form" onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Title" required error={req(touched, title, 'Title is required.') ?? s.err('title')}>
          <Input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Senior Software Engineer" maxLength={100} />
        </Field>
        <Field label="Level" required error={levelErr ?? s.err('level')} hint="Higher numbers are more senior.">
          <Input type="number" min={0} max={50} step={1} value={level} onChange={(e) => setLevel(e.target.value)} className="tabular" />
        </Field>
      </form>
    </Modal>
  )
}

// ---------------- leave types ----------------
function LeaveTypes() {
  const q = useLeaveTypes()
  const [editing, setEditing] = useState<LeaveType | 'new' | null>(null)
  return (
    <Card>
      <CardHeader title="Leave types" icon={<TreePalm className="size-4" />} subtitle="Annual quotas and rules applied to every employee"
        action={<Button size="sm" icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>Add leave type</Button>} />
      {q.isPending ? <TableSkeleton /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.data.length === 0 ? (
        <EmptyState icon={<TreePalm />} title="No leave types" action={<Button size="sm" onClick={() => setEditing('new')}>Add leave type</Button>} />
      ) : (
        <Table>
          <thead><tr><Th>Leave type</Th><Th className="text-right">Annual quota</Th><Th>Paid</Th><Th>Half-day</Th><Th>Status</Th><Th className="w-20" /></tr></thead>
          <tbody>
            {q.data.map((t) => (
              <tr key={t.id} className={cn('transition-colors hover:bg-surface-2', !t.isActive && 'opacity-60')}>
                <Td>
                  <div className="flex items-center gap-2.5">
                    <span className="size-3 shrink-0 rounded-full" style={{ background: t.color }} />
                    <span className="font-medium">{t.name}</span>
                    <Badge tone="gray">{t.code}</Badge>
                  </div>
                </Td>
                <Td className="text-right tabular">{t.annualQuota === 0 && !t.isPaid ? <span className="text-muted">Unlimited</span> : `${t.annualQuota} days`}</Td>
                <Td>{t.isPaid ? <Badge tone="green">Paid</Badge> : <Badge tone="amber">Unpaid</Badge>}</Td>
                <Td>{t.allowHalfDay ? 'Allowed' : <span className="text-muted">No</span>}</Td>
                <Td><StatusBadge status={t.isActive ? 'Active' : 'Exited'} label={t.isActive ? 'Active' : 'Inactive'} /></Td>
                <Td><RowActions label={t.name} onEdit={() => setEditing(t)} /></Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      {editing && <LeaveTypeModal item={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </Card>
  )
}

function LeaveTypeModal({ item, onClose }: { item: LeaveType | null; onClose: () => void }) {
  const [name, setName] = useState(item?.name ?? '')
  const [code, setCode] = useState(item?.code ?? '')
  const [quota, setQuota] = useState(String(item?.annualQuota ?? 12))
  const [isPaid, setPaid] = useState(item?.isPaid ?? true)
  const [allowHalfDay, setHalf] = useState(item?.allowHalfDay ?? true)
  const [isActive, setActive] = useState(item?.isActive ?? true)
  const [color, setColor] = useState(item?.color ?? '#22c55e')
  const [touched, setTouched] = useState(false)
  const s = useSave((body: object) => (item ? api.put(`/api/leave/types/${item.id}`, body) : api.post('/api/leave/types', body)),
    item ? 'Leave type updated' : 'Leave type created', [['leave'], ['dashboard']], onClose)
  const q = Number(quota)
  const quotaErr = touched && (quota === '' || Number.isNaN(q) || q < 0 || q > 365) ? 'Enter 0–365 days.' : undefined

  const submit = (e: FormEvent) => {
    e.preventDefault(); setTouched(true)
    if (!name.trim() || !code.trim() || quota === '' || Number.isNaN(q) || q < 0 || q > 365) return
    s.save({ name: name.trim(), code: code.trim(), annualQuota: q, isPaid, allowHalfDay, color, isActive })
  }
  return (
    <Modal open onClose={onClose} title={item ? `Edit ${item.name}` : 'New leave type'}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="lt-form" loading={s.pending}>{item ? 'Save changes' : 'Create'}</Button></>}>
      <form id="lt-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-3" noValidate>
        <Field label="Name" required className="sm:col-span-2" error={req(touched, name, 'Name is required.') ?? s.err('name')}>
          <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Casual Leave" maxLength={60} />
        </Field>
        <Field label="Code" required error={req(touched, code, 'Code is required.') ?? s.err('code')} hint={item ? "Code can't be changed." : undefined}>
          <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="CL" maxLength={10} disabled={!!item} className="uppercase" />
        </Field>
        <Field label="Annual quota (days)" required className="sm:col-span-3" error={quotaErr ?? s.err('annualQuota')}
          hint={!isPaid && q === 0 ? 'Unpaid with 0 quota = unlimited (e.g. Loss of Pay).' : 'Allocated to each employee every year.'}>
          <Input type="number" min={0} max={365} step={0.5} value={quota} onChange={(e) => setQuota(e.target.value)} className="tabular" />
        </Field>
        <div className="grid gap-2 sm:col-span-3 sm:grid-cols-3">
          <Toggle label="Paid" hint="Salary is not deducted" checked={isPaid} onChange={setPaid} />
          <Toggle label="Half-day" hint="Allow ½-day requests" checked={allowHalfDay} onChange={setHalf} />
          <Toggle label="Active" hint="Employees can apply" checked={isActive} onChange={setActive} />
        </div>
        <div className="sm:col-span-3"><ColorPicker value={color} onChange={setColor} /></div>
      </form>
    </Modal>
  )
}

// ---------------- holidays ----------------
function Holidays() {
  const [now] = useState(() => new Date())
  const [year, setYear] = useState(now.getFullYear())
  const q = useQuery({ queryKey: ['holidays', year], queryFn: () => api.get<Holiday[]>(`/api/holidays${qs({ year })}`) })
  const [adding, setAdding] = useState(false)
  const [deleting, setDeleting] = useState<Holiday | null>(null)
  const del = useDelete((id) => api.del(`/api/holidays/${id}`), 'Holiday removed', [['holidays'], ['leave'], ['dashboard'], ['attendance']], () => setDeleting(null))
  const today = isoDate(now)
  const years = [now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1, now.getFullYear() + 2]

  return (
    <Card>
      <CardHeader title="Holidays" icon={<CalendarDays className="size-4" />}
        subtitle={q.data ? `${q.data.filter((h) => !h.isOptional).length} public · ${q.data.filter((h) => h.isOptional).length} optional in ${year}` : 'Loading…'}
        action={
          <div className="flex items-center gap-2">
            <Select aria-label="Year" value={year} onChange={(e) => setYear(Number(e.target.value))} className="h-8 w-24 text-xs">
              {years.map((y) => <option key={y} value={y}>{y}</option>)}
            </Select>
            <Button size="sm" icon={<Plus className="size-4" />} onClick={() => setAdding(true)}>Add holiday</Button>
          </div>
        } />
      {q.isPending ? <TableSkeleton /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.data.length === 0 ? (
        <EmptyState icon={<CalendarDays />} title={`No holidays for ${year}`} description="Publish the holiday calendar so leave and attendance skip these days."
          action={<Button size="sm" onClick={() => setAdding(true)}>Add holiday</Button>} />
      ) : (
        <Table>
          <thead><tr><Th>Date</Th><Th>Holiday</Th><Th>Type</Th><Th className="w-16" /></tr></thead>
          <tbody>
            {q.data.map((h) => {
              const d = toDate(h.date)!
              return (
                <tr key={h.id} className={cn('transition-colors hover:bg-surface-2', h.date < today && 'opacity-60')}>
                  <Td className="whitespace-nowrap"><span className="font-medium tabular">{format(d, 'dd MMM')}</span> <span className="text-xs text-muted">{format(d, 'EEEE')}</span></Td>
                  <Td>
                    <span className="font-medium">{h.name}</span>
                    {isWeekend(d) && <span className="ml-2 text-xs text-muted">(weekend)</span>}
                  </Td>
                  <Td>{h.isOptional ? <Badge tone="violet">Optional</Badge> : <Badge tone="brand">Public</Badge>}</Td>
                  <Td><RowActions label={h.name} onDelete={() => setDeleting(h)} /></Td>
                </tr>
              )
            })}
          </tbody>
        </Table>
      )}
      {adding && <HolidayModal year={year} onClose={() => setAdding(false)} />}
      <ConfirmDialog open={!!deleting} onClose={() => setDeleting(null)} tone="danger" confirmLabel="Remove" loading={del.pending}
        title={`Remove ${deleting?.name ?? 'holiday'}?`} description={deleting ? `${fmtDate(deleting.date, 'EEEE, dd MMM yyyy')} will become a working day.` : undefined}
        onConfirm={() => deleting && del.remove(deleting.id)} />
    </Card>
  )
}

function HolidayModal({ year, onClose }: { year: number; onClose: () => void }) {
  const [date, setDate] = useState('')
  const [name, setName] = useState('')
  const [isOptional, setOptional] = useState(false)
  const [touched, setTouched] = useState(false)
  const s = useSave((body: object) => api.post('/api/holidays', body), 'Holiday added', [['holidays'], ['leave'], ['dashboard'], ['attendance']], onClose)
  const d = toDate(date)
  const submit = (e: FormEvent) => {
    e.preventDefault(); setTouched(true)
    if (!date || !name.trim()) return
    s.save({ date, name: name.trim(), isOptional })
  }
  return (
    <Modal open onClose={onClose} size="sm" title="Add holiday"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="hol-form" loading={s.pending}>Add holiday</Button></>}>
      <form id="hol-form" onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Date" required error={req(touched, date, 'Pick a date.') ?? s.err('date')}
          hint={d ? `${format(d, 'EEEE')}${isWeekend(d) ? ' — falls on a weekend' : ''}` : undefined}>
          <Input type="date" autoFocus value={date} min={`${year - 1}-01-01`} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Name" required error={req(touched, name, 'Name is required.') ?? s.err('name')}>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Diwali" maxLength={100} />
        </Field>
        <Toggle label="Optional holiday" hint="Employees may choose to take it (counts as leave)" checked={isOptional} onChange={setOptional} />
      </form>
    </Modal>
  )
}

// ---------------- projects ----------------
function Projects() {
  const q = useProjects(true)
  const [editing, setEditing] = useState<Project | 'new' | null>(null)
  return (
    <Card>
      <CardHeader title="Projects" icon={<FolderKanban className="size-4" />} subtitle="Available for time logging on timesheets"
        action={<Button size="sm" icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>Add project</Button>} />
      {q.isPending ? <TableSkeleton /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.data.length === 0 ? (
        <EmptyState icon={<FolderKanban />} title="No projects yet" action={<Button size="sm" onClick={() => setEditing('new')}>Add project</Button>} />
      ) : (
        <Table>
          <thead><tr><Th>Project</Th><Th>Client</Th><Th>Status</Th><Th className="w-20" /></tr></thead>
          <tbody>
            {q.data.map((p) => (
              <tr key={p.id} className={cn('transition-colors hover:bg-surface-2', !p.isActive && 'opacity-60')}>
                <Td>
                  <div className="flex items-center gap-2.5">
                    <span className="size-3 shrink-0 rounded-full" style={{ background: p.color }} />
                    <span className="font-medium">{p.name}</span>
                    <Badge tone="gray">{p.code}</Badge>
                  </div>
                </Td>
                <Td>{p.client ?? <span className="text-muted">Internal</span>}</Td>
                <Td><StatusBadge status={p.isActive ? 'Active' : 'Exited'} label={p.isActive ? 'Active' : 'Archived'} /></Td>
                <Td><RowActions label={p.name} onEdit={() => setEditing(p)} /></Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      {editing && <ProjectModal item={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </Card>
  )
}

function ProjectModal({ item, onClose }: { item: Project | null; onClose: () => void }) {
  const [code, setCode] = useState(item?.code ?? '')
  const [name, setName] = useState(item?.name ?? '')
  const [client, setClient] = useState(item?.client ?? '')
  const [color, setColor] = useState(item?.color ?? '#6366f1')
  const [isActive, setActive] = useState(item?.isActive ?? true)
  const [touched, setTouched] = useState(false)
  const s = useSave((body: object) => (item ? api.put(`/api/projects/${item.id}`, body) : api.post('/api/projects', body)),
    item ? 'Project updated' : 'Project created', [['projects'], ['timesheet']], onClose)
  const submit = (e: FormEvent) => {
    e.preventDefault(); setTouched(true)
    if (!code.trim() || !name.trim()) return
    s.save({ code: code.trim(), name: name.trim(), client: client.trim() || null, color, isActive })
  }
  return (
    <Modal open onClose={onClose} title={item ? `Edit ${item.name}` : 'New project'}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="proj-form" loading={s.pending}>{item ? 'Save changes' : 'Create'}</Button></>}>
      <form id="proj-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-3" noValidate>
        <Field label="Code" required error={req(touched, code, 'Code is required.') ?? s.err('code')} hint={item ? "Code can't be changed." : undefined}>
          <Input autoFocus={!item} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="ACME-01" maxLength={20} disabled={!!item} className="uppercase" />
        </Field>
        <Field label="Name" required className="sm:col-span-2" error={req(touched, name, 'Name is required.') ?? s.err('name')}>
          <Input autoFocus={!!item} value={name} onChange={(e) => setName(e.target.value)} placeholder="Website redesign" maxLength={100} />
        </Field>
        <Field label="Client" className="sm:col-span-3" hint="Leave empty for internal projects.">
          <Input value={client} onChange={(e) => setClient(e.target.value)} placeholder="Acme Corp" maxLength={100} />
        </Field>
        <div className="sm:col-span-3"><ColorPicker value={color} onChange={setColor} /></div>
        <div className="sm:col-span-3"><Toggle label="Active" hint="Inactive projects are hidden from timesheets" checked={isActive} onChange={setActive} /></div>
      </form>
    </Modal>
  )
}

// ---------------- announcements ----------------
const categoryTone = (c: string): Tone => ({ Policy: 'amber', Event: 'violet', Celebration: 'green', IT: 'blue', Holiday: 'brand' } as Record<string, Tone>)[c] ?? 'gray'

function Announcements() {
  const q = useQuery({ queryKey: ['admin', 'announcements'], queryFn: () => api.get<Announcement[]>('/api/announcements?take=100') })
  const [adding, setAdding] = useState(false)
  const [deleting, setDeleting] = useState<Announcement | null>(null)
  const del = useDelete((id) => api.del(`/api/announcements/${id}`), 'Announcement deleted', [['admin', 'announcements'], ['announcements'], ['dashboard']], () => setDeleting(null))
  return (
    <Card>
      <CardHeader title="Announcements" icon={<Megaphone className="size-4" />} subtitle="Shown on everyone's dashboard — pinned posts stay on top"
        action={<Button size="sm" icon={<Plus className="size-4" />} onClick={() => setAdding(true)}>New announcement</Button>} />
      {q.isPending ? <TableSkeleton rows={3} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.data.length === 0 ? (
        <EmptyState icon={<Megaphone />} title="No announcements" description="Share news, policy updates or celebrations with the whole company."
          action={<Button size="sm" onClick={() => setAdding(true)}>New announcement</Button>} />
      ) : (
        <ul className="space-y-3 px-5 pb-5">
          {q.data.map((a) => (
            <li key={a.id} className={cn('group rounded-xl border p-4 transition-colors', a.pinned ? 'border-brand-200 bg-brand-50/40 dark:border-brand-500/30 dark:bg-brand-500/5' : 'border-border hover:bg-surface-2')}>
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {a.pinned && <Pin className="size-3.5 text-brand-600 dark:text-brand-300" aria-label="Pinned" />}
                    <h4 className="text-sm font-semibold">{a.title}</h4>
                    <Badge tone={categoryTone(a.category)}>{a.category}</Badge>
                  </div>
                  <p className="mt-1.5 line-clamp-3 text-sm whitespace-pre-line text-muted">{a.body}</p>
                  <p className="mt-2 text-xs text-muted">{a.author} · <span title={fmtDate(a.createdAt, 'dd MMM yyyy, hh:mm a')}>{ago(a.createdAt)}</span></p>
                </div>
                <RowActions label={a.title} onDelete={() => setDeleting(a)} />
              </div>
            </li>
          ))}
        </ul>
      )}
      {adding && <AnnouncementModal onClose={() => setAdding(false)} />}
      <ConfirmDialog open={!!deleting} onClose={() => setDeleting(null)} tone="danger" confirmLabel="Delete" loading={del.pending}
        title="Delete this announcement?" description={deleting ? `"${deleting.title}" will be removed from everyone's dashboard.` : undefined}
        onConfirm={() => deleting && del.remove(deleting.id)} />
    </Card>
  )
}

function AnnouncementModal({ onClose }: { onClose: () => void }) {
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [category, setCategory] = useState('General')
  const [pinned, setPinned] = useState(false)
  const [touched, setTouched] = useState(false)
  const s = useSave((b: object) => api.post('/api/announcements', b), 'Announcement published', [['admin', 'announcements'], ['announcements'], ['dashboard'], ['notifications']], onClose)
  const submit = (e: FormEvent) => {
    e.preventDefault(); setTouched(true)
    if (!title.trim() || !body.trim()) return
    s.save({ title: title.trim(), body: body.trim(), category, pinned })
  }
  return (
    <Modal open onClose={onClose} size="lg" title="New announcement" description="Everyone in the company will see this on their dashboard."
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="ann-form" loading={s.pending} icon={<Megaphone className="size-4" />}>Publish</Button></>}>
      <form id="ann-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-3" noValidate>
        <Field label="Title" required className="sm:col-span-2" error={req(touched, title, 'Title is required.') ?? s.err('title')}>
          <Input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Office closed on Friday" maxLength={200} />
        </Field>
        <Field label="Category">
          <Select value={category} onChange={(e) => setCategory(e.target.value)}>
            {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
        </Field>
        <Field label="Message" required className="sm:col-span-3" error={req(touched, body, 'Message is required.') ?? s.err('body')}>
          <Textarea value={body} onChange={(e) => setBody(e.target.value)} className="min-h-32" maxLength={4000} placeholder="Write the details here…" />
        </Field>
        <div className="sm:col-span-3"><Toggle label="Pin to top" hint="Pinned announcements stay above newer posts" checked={pinned} onChange={setPinned} /></div>
      </form>
    </Modal>
  )
}

// ---------------- audit log ----------------
function actionTone(action: string): Tone {
  const a = action.toLowerCase()
  if (/(delete|remove|reject|revoke|fail|lock)/.test(a)) return 'red'
  if (/(create|add|approve|apply|submit)/.test(a)) return 'green'
  if (/(update|edit|adjust|change|reset)/.test(a)) return 'blue'
  if (/(login|logout|refresh|password)/.test(a)) return 'violet'
  if (/(cancel|recall)/.test(a)) return 'amber'
  return 'gray'
}

function AuditLog() {
  const [page, setPage] = useState(1)
  const pageSize = 25
  const q = useQuery({
    queryKey: ['admin', 'audit', page, pageSize],
    queryFn: () => api.get<Paged<AuditEntry>>(`/api/audit${qs({ page, pageSize })}`),
    placeholderData: keepPreviousData,
  })
  return (
    <Card>
      <CardHeader title="Audit log" icon={<ScrollText className="size-4" />} subtitle="Every change made in the portal, newest first"
        action={<Button size="sm" variant="secondary" icon={<RefreshCw className={cn('size-3.5', q.isFetching && 'animate-spin')} />} onClick={() => q.refetch()}>Refresh</Button>} />
      {q.isPending ? <TableSkeleton rows={8} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.data.items.length === 0 ? (
        <EmptyState icon={<ScrollText />} title="No activity yet" />
      ) : (
        <div className={cn('transition-opacity', q.isPlaceholderData && 'opacity-60')}>
          <Table>
            <thead><tr><Th>Time</Th><Th>User</Th><Th>Action</Th><Th>Entity</Th><Th>Id</Th><Th>Details</Th><Th>IP</Th></tr></thead>
            <tbody>
              {q.data.items.map((a) => (
                <tr key={a.id} className="transition-colors hover:bg-surface-2">
                  <Td className="whitespace-nowrap">
                    <div className="tabular">{fmtDate(a.at, 'dd MMM yyyy, HH:mm')}</div>
                    <div className="text-xs text-muted">{ago(a.at)}</div>
                  </Td>
                  <Td className="whitespace-nowrap">
                    <span className="inline-flex items-center gap-2"><Avatar name={a.user} size="xs" />{a.user}</span>
                  </Td>
                  <Td><Badge tone={actionTone(a.action)}>{a.action}</Badge></Td>
                  <Td className="whitespace-nowrap">{a.entity}</Td>
                  <Td className="text-xs text-muted tabular">{a.entityId ? `#${a.entityId}` : '—'}</Td>
                  <Td><div className="max-w-xs truncate text-xs text-muted" title={a.details ?? undefined}>{a.details ?? '—'}</div></Td>
                  <Td className="font-mono text-xs whitespace-nowrap text-muted">{a.ipAddress ?? '—'}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <Pagination page={q.data.page} pageSize={q.data.pageSize} total={q.data.total} onPage={setPage} />
        </div>
      )}
    </Card>
  )
}
