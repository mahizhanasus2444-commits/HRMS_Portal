import { useId, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import { Link } from 'react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Briefcase, Check, ChevronDown, Copy, HeartPulse, KeyRound, Search, ShieldCheck, Sparkles, User, X } from 'lucide-react'
import { api, ApiError, tokenStore } from '../lib/api'
import { ROLE_HINT, ROLE_LABEL, assignableRoles, rankOf, reportsToRoles } from '../lib/rbac'
import { addDemoPerson, demoRoleOf } from '../lib/demoPeople'
import { useAuth } from '../lib/auth'
import { useDepartments, useDesignations, useEmployeeLookup } from '../lib/queries'
import type { EmployeeDetail, EmployeeStatus, EmploymentType, Gender, Role, UpsertEmployee, WorkMode } from '../lib/types'
import { cn, humanize, isoDate } from '../lib/utils'
import { Avatar, Button, Drawer, Field, Input, Modal, Select, Textarea } from './ui'

interface CreatedEmployee { id: number; employeeCode: string; temporaryPassword: string }

const GENDERS: Gender[] = ['Male', 'Female', 'Other']
const EMPLOYMENT_TYPES: EmploymentType[] = ['FullTime', 'PartTime', 'Contract', 'Intern']
const STATUSES: EmployeeStatus[] = ['Active', 'Probation', 'OnNotice', 'Exited']
const WORK_MODES: WorkMode[] = ['Office', 'Hybrid', 'Remote']
const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']

interface FormState {
  firstName: string; lastName: string; email: string; phone: string; gender: Gender; dateOfBirth: string
  employeeCode: string; departmentId: string; designationId: string; managerId: number | null
  employmentType: EmploymentType; status: EmployeeStatus; workMode: WorkMode; workLocation: string
  dateOfJoining: string; dateOfExit: string
  address: string; bloodGroup: string; emergencyContactName: string; emergencyContactPhone: string
  skills: string; bio: string; role: Role
}

function initialState(e?: EmployeeDetail, defaultRole: Role = 'Employee'): FormState {
  return {
    firstName: e?.firstName ?? '', lastName: e?.lastName ?? '', email: e?.email ?? '', phone: e?.phone ?? '',
    gender: e?.gender ?? 'Male', dateOfBirth: e?.dateOfBirth ?? '',
    employeeCode: e?.employeeCode ?? '', departmentId: e ? String(e.departmentId) : '', designationId: e ? String(e.designationId) : '',
    managerId: e?.managerId ?? null, employmentType: e?.employmentType ?? 'FullTime', status: e?.status ?? 'Probation',
    workMode: e?.workMode ?? 'Office', workLocation: e?.workLocation ?? '',
    dateOfJoining: e?.dateOfJoining ?? isoDate(new Date()), dateOfExit: e?.dateOfExit ?? '',
    address: e?.address ?? '', bloodGroup: e?.bloodGroup ?? '', emergencyContactName: e?.emergencyContactName ?? '',
    emergencyContactPhone: e?.emergencyContactPhone ?? '', skills: e?.skills ?? '', bio: e?.bio ?? '', role: e?.role ?? defaultRole,
  }
}

const todayIso = () => isoDate(new Date())
const nullIfEmpty = (s: string) => (s.trim() ? s.trim() : null)

function validate(f: FormState): Record<string, string> {
  const errs: Record<string, string> = {}
  if (!f.firstName.trim()) errs.firstName = 'First name is required.'
  if (!f.lastName.trim()) errs.lastName = 'Last name is required.'
  if (!f.email.trim()) errs.email = 'Email is required.'
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) errs.email = 'Enter a valid email address.'
  if (!f.departmentId) errs.departmentId = 'Select a department.'
  if (!f.designationId) errs.designationId = 'Select a designation.'
  if (!f.dateOfJoining) errs.dateOfJoining = 'Joining date is required.'
  if (f.dateOfExit && f.dateOfJoining && f.dateOfExit < f.dateOfJoining) errs.dateOfExit = 'Exit date cannot be before joining date.'
  if (f.status === 'Exited' && !f.dateOfExit) errs.dateOfExit = 'Set an exit date for exited employees.'
  return errs
}

/** HR create / edit drawer for an employee record. Shows the one-time temporary password after creating. */
export default function EmployeeForm({ open, onClose, employee }: { open: boolean; onClose: () => void; employee?: EmployeeDetail }) {
  const [created, setCreated] = useState<(CreatedEmployee & { name: string; email: string }) | null>(null)
  return (
    <>
      {open && <EmployeeFormDrawer key={employee?.id ?? 'new'} employee={employee} onClose={onClose}
        onCreated={(c) => { setCreated(c); onClose() }} />}
      <TemporaryPasswordModal open={!!created} onClose={() => setCreated(null)} password={created?.temporaryPassword ?? ''}
        title="Employee created"
        description={created ? `${created.name} (${created.employeeCode}) can now sign in with ${created.email}.` : undefined}
        footerExtra={created && <Link to={`/people/${created.id}`} onClick={() => setCreated(null)}><Button variant="secondary">View profile</Button></Link>} />
    </>
  )
}

function EmployeeFormDrawer({ employee, onClose, onCreated }: {
  employee?: EmployeeDetail; onClose: () => void; onCreated: (c: CreatedEmployee & { name: string; email: string }) => void }) {
  const isEdit = !!employee
  const { user } = useAuth()
  const qc = useQueryClient()
  const departments = useDepartments()
  const designations = useDesignations()
  const lookup = useEmployeeLookup()
  const assignable = assignableRoles(user?.role)
  const [form, setForm] = useState<FormState>(() => initialState(employee, assignable.includes('Employee') ? 'Employee' : assignable[assignable.length - 1]))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const formId = useId()

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((f) => ({ ...f, [key]: value }))
    setErrors((e) => {
      if (!e[key]) return e
      const next = { ...e }
      delete next[key]
      return next
    })
  }

  const save = useMutation<CreatedEmployee | void, ApiError, UpsertEmployee>({
    mutationFn: async (body) => {
      if (isEdit) return api.put(`/api/employees/${employee.id}`, body)
      if (tokenStore.isOffline()) {
        // Demo mode: keep the new employee in this browser so they can sign in and appear in lists.
        try {
          return addDemoPerson(body, {
            department: departments.data?.find((d) => d.id === body.departmentId)?.name ?? '',
            designation: designations.data?.find((d) => d.id === body.designationId)?.title ?? '',
            managerName: lookup.data?.find((m) => m.id === body.managerId)?.name ?? null,
          })
        } catch (e) { throw new ApiError(409, e instanceof Error ? e.message : 'Could not add the employee.') }
      }
      return api.post<CreatedEmployee>('/api/employees', body)
    },
    onSuccess: (res, body) => {
      qc.invalidateQueries({ queryKey: ['employees'] })
      qc.invalidateQueries({ queryKey: ['departments'] })
      if (isEdit) {
        qc.invalidateQueries({ queryKey: ['employee', employee.id] })
        if (employee.managerId) qc.invalidateQueries({ queryKey: ['employee', employee.managerId] })
        if (body.managerId) qc.invalidateQueries({ queryKey: ['employee', body.managerId] })
        toast.success(`${body.firstName} ${body.lastName}'s profile was updated`)
        onClose()
      } else if (res) {
        toast.success(`${body.firstName} ${body.lastName} was added`)
        onCreated({ ...res, name: `${body.firstName} ${body.lastName}`, email: body.email })
      }
    },
    onError: (err) => {
      const fieldErrs: Record<string, string> = {}
      for (const key of Object.keys(err.fieldErrors ?? {})) {
        const k = key.charAt(0).toLowerCase() + key.slice(1)
        const msg = err.field(key)
        if (msg) fieldErrs[k] = msg
      }
      if (Object.keys(fieldErrs).length) {
        setErrors(fieldErrs)
        toast.error('Please fix the highlighted fields.')
      } else toast.error(err.message)
    },
  })

  const editingSelf = isEdit && employee.id === user?.employeeId
  // You can only manage people below your own level.
  const targetAtOrAbove = isEdit && rankOf(employee.role) >= rankOf(user?.role) && user?.role !== 'SuperAdmin'
  const roleLocked = editingSelf || targetAtOrAbove
  const roleOptions = roleLocked || !assignable.includes(form.role) ? [form.role, ...assignable.filter((r) => r !== form.role)] : assignable
  const managerRoles = reportsToRoles(form.role)
  const changeRole = (r: Role) => {
    set('role', r)
    // Drop a reporting manager who is no longer a valid choice for this role.
    const m = lookup.data?.find((x) => x.id === form.managerId)
    if (m && !reportsToRoles(r).includes(demoRoleOf(m.id, m.designation))) set('managerId', null)
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const errs = validate(form)
    setErrors(errs)
    if (Object.keys(errs).length) {
      const first = Object.keys(errs)[0]
      document.getElementById(`${formId}-${first}`)?.focus()
      return
    }
    save.mutate({
      firstName: form.firstName.trim(), lastName: form.lastName.trim(), email: form.email.trim(), phone: nullIfEmpty(form.phone),
      gender: form.gender, dateOfBirth: form.dateOfBirth || null, dateOfJoining: form.dateOfJoining, dateOfExit: form.dateOfExit || null,
      departmentId: Number(form.departmentId), designationId: Number(form.designationId), managerId: form.managerId,
      employmentType: form.employmentType, status: form.status, workMode: form.workMode, workLocation: nullIfEmpty(form.workLocation),
      address: nullIfEmpty(form.address), bloodGroup: nullIfEmpty(form.bloodGroup), emergencyContactName: nullIfEmpty(form.emergencyContactName),
      emergencyContactPhone: nullIfEmpty(form.emergencyContactPhone), skills: nullIfEmpty(form.skills), bio: nullIfEmpty(form.bio),
      role: form.role, employeeCode: nullIfEmpty(form.employeeCode),
    })
  }

  const fid = (name: string) => `${formId}-${name}`
  const err = (name: string) => errors[name]
  const designationsSorted = useMemo(() => [...(designations.data ?? [])].sort((a, b) => a.level - b.level || a.title.localeCompare(b.title)), [designations.data])

  return (
    <Drawer open onClose={onClose} width="max-w-2xl"
      title={isEdit ? `Edit ${employee.name}` : 'Add employee'}
      description={isEdit ? `${employee.employeeCode} · ${employee.designation}` : 'Create an employee record and sign-in account.'}
      footer={<>
        <Button variant="secondary" onClick={onClose} disabled={save.isPending}>Cancel</Button>
        <Button type="submit" form={formId} loading={save.isPending} icon={<Check className="size-4" />}>{isEdit ? 'Save changes' : 'Create employee'}</Button>
      </>}>
      <form id={formId} onSubmit={submit} noValidate className="space-y-8">
        <Section icon={<User />} title="Basic information">
          <Field label="First name" required error={err('firstName')}>
            <Input id={fid('firstName')} value={form.firstName} onChange={(e) => set('firstName', e.target.value)} aria-invalid={!!err('firstName')} autoComplete="off" maxLength={100} autoFocus={!isEdit} />
          </Field>
          <Field label="Last name" required error={err('lastName')}>
            <Input id={fid('lastName')} value={form.lastName} onChange={(e) => set('lastName', e.target.value)} aria-invalid={!!err('lastName')} autoComplete="off" maxLength={100} />
          </Field>
          <Field label="Work email" required error={err('email')}>
            <Input id={fid('email')} type="email" value={form.email} onChange={(e) => set('email', e.target.value)} aria-invalid={!!err('email')} autoComplete="off" placeholder="name@company.com" />
          </Field>
          <Field label="Phone" error={err('phone')}>
            <Input id={fid('phone')} type="tel" value={form.phone} onChange={(e) => set('phone', e.target.value)} aria-invalid={!!err('phone')} maxLength={20} placeholder="+91 98765 43210" />
          </Field>
          <Field label="Gender" required error={err('gender')}>
            <Select id={fid('gender')} value={form.gender} onChange={(e) => set('gender', e.target.value as Gender)}>
              {GENDERS.map((g) => <option key={g} value={g}>{g}</option>)}
            </Select>
          </Field>
          <Field label="Date of birth" error={err('dateOfBirth')}>
            <Input id={fid('dateOfBirth')} type="date" value={form.dateOfBirth} max={todayIso()} onChange={(e) => set('dateOfBirth', e.target.value)} aria-invalid={!!err('dateOfBirth')} />
          </Field>
        </Section>

        <Section icon={<ShieldCheck />} title="Role & rights">
          <Field label="Portal role" required error={err('role')} className="sm:col-span-2"
            hint={editingSelf ? 'You cannot change your own role.' : targetAtOrAbove ? 'Only someone above this person can change their role.'
              : `You can give roles below your own (${ROLE_LABEL[user?.role ?? 'Employee']}). The role decides the menu and rights.`}>
            <div role="radiogroup" aria-label="Portal role" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {roleOptions.map((r) => {
                const disabled = roleLocked || !assignable.includes(r)
                const active = form.role === r
                return (
                  <button key={r} type="button" role="radio" aria-checked={active} disabled={disabled} onClick={() => changeRole(r)}
                    className={cn('rounded-xl border px-3 py-2.5 text-left text-sm transition-all cursor-pointer disabled:cursor-not-allowed disabled:opacity-50',
                      active ? 'border-brand-500 bg-brand-50 text-brand-700 ring-4 ring-brand-500/10 dark:bg-brand-500/10 dark:text-brand-200' : 'border-border hover:bg-surface-2')}>
                    <div className="font-medium">{ROLE_LABEL[r]}</div>
                    <div className="mt-0.5 text-[11px] text-muted">{ROLE_HINT[r]}</div>
                  </button>
                )
              })}
            </div>
          </Field>
        </Section>

        <Section icon={<Briefcase />} title="Job details">
          <Field label="Employee code" error={err('employeeCode')} hint={isEdit ? 'Codes cannot be changed after creation.' : 'Leave blank to auto-generate (e.g. STS-0042).'}>
            <Input id={fid('employeeCode')} value={form.employeeCode} disabled={isEdit} onChange={(e) => set('employeeCode', e.target.value.toUpperCase())} aria-invalid={!!err('employeeCode')} placeholder="Auto" maxLength={20} />
          </Field>
          <Field label="Department" required error={err('departmentId')}>
            <Select id={fid('departmentId')} value={form.departmentId} onChange={(e) => set('departmentId', e.target.value)} aria-invalid={!!err('departmentId')} disabled={departments.isLoading}>
              <option value="">{departments.isLoading ? 'Loading…' : 'Select department'}</option>
              {departments.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </Select>
          </Field>
          <Field label="Designation" required error={err('designationId')}>
            <Select id={fid('designationId')} value={form.designationId} onChange={(e) => set('designationId', e.target.value)} aria-invalid={!!err('designationId')} disabled={designations.isLoading}>
              <option value="">{designations.isLoading ? 'Loading…' : 'Select designation'}</option>
              {designationsSorted.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
            </Select>
          </Field>
          <Field label="Reporting manager" error={err('managerId')}
            hint={managerRoles.length ? `Showing ${managerRoles.map((r) => ROLE_LABEL[r] + 's').join(' and ')}` : 'A Super Admin reports to no one.'}>
            <ManagerPicker id={fid('managerId')} value={form.managerId} excludeId={employee?.id} invalid={!!err('managerId')} roles={managerRoles}
              disabled={!managerRoles.length} onChange={(v) => set('managerId', v)} />
          </Field>
          <Field label="Employment type" required>
            <Select id={fid('employmentType')} value={form.employmentType} onChange={(e) => set('employmentType', e.target.value as EmploymentType)}>
              {EMPLOYMENT_TYPES.map((t) => <option key={t} value={t}>{humanize(t)}</option>)}
            </Select>
          </Field>
          <Field label="Status" required error={err('status')}>
            <Select id={fid('status')} value={form.status} onChange={(e) => {
              const status = e.target.value as EmployeeStatus
              set('status', status)
              if (status === 'Exited' && !form.dateOfExit) set('dateOfExit', isoDate(new Date()))
            }}>
              {STATUSES.map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
            </Select>
          </Field>
          <Field label="Work mode" required>
            <Select id={fid('workMode')} value={form.workMode} onChange={(e) => set('workMode', e.target.value as WorkMode)}>
              {WORK_MODES.map((m) => <option key={m} value={m}>{m}</option>)}
            </Select>
          </Field>
          <Field label="Work location" error={err('workLocation')}>
            <Input id={fid('workLocation')} value={form.workLocation} onChange={(e) => set('workLocation', e.target.value)} maxLength={100} placeholder="e.g. Chennai HQ" />
          </Field>
          <Field label="Joining date" required error={err('dateOfJoining')}>
            <Input id={fid('dateOfJoining')} type="date" value={form.dateOfJoining} onChange={(e) => set('dateOfJoining', e.target.value)} aria-invalid={!!err('dateOfJoining')} />
          </Field>
          <Field label="Exit date" error={err('dateOfExit')} hint={form.status === 'Exited' ? undefined : 'Only for employees leaving the company.'}>
            <Input id={fid('dateOfExit')} type="date" value={form.dateOfExit} min={form.dateOfJoining || undefined} onChange={(e) => set('dateOfExit', e.target.value)} aria-invalid={!!err('dateOfExit')} />
          </Field>
        </Section>

        <Section icon={<HeartPulse />} title="Personal details">
          <Field label="Address" error={err('address')} className="sm:col-span-2">
            <Textarea id={fid('address')} value={form.address} onChange={(e) => set('address', e.target.value)} maxLength={400} rows={2} />
          </Field>
          <Field label="Blood group" error={err('bloodGroup')}>
            <Select id={fid('bloodGroup')} value={form.bloodGroup} onChange={(e) => set('bloodGroup', e.target.value)}>
              <option value="">Not specified</option>
              {BLOOD_GROUPS.map((b) => <option key={b} value={b}>{b}</option>)}
            </Select>
          </Field>
          <div className="hidden sm:block" />
          <Field label="Emergency contact name" error={err('emergencyContactName')}>
            <Input id={fid('emergencyContactName')} value={form.emergencyContactName} onChange={(e) => set('emergencyContactName', e.target.value)} maxLength={100} />
          </Field>
          <Field label="Emergency contact phone" error={err('emergencyContactPhone')}>
            <Input id={fid('emergencyContactPhone')} type="tel" value={form.emergencyContactPhone} onChange={(e) => set('emergencyContactPhone', e.target.value)} maxLength={20} />
          </Field>
        </Section>

        <Section icon={<Sparkles />} title="About">
          <Field label="Skills" error={err('skills')} hint="Comma separated, e.g. React, SQL, Recruiting" className="sm:col-span-2">
            <Input id={fid('skills')} value={form.skills} onChange={(e) => set('skills', e.target.value)} maxLength={400} />
          </Field>
          {form.skills.trim() && (
            <div className="-mt-2 flex flex-wrap gap-1.5 sm:col-span-2">
              {splitSkills(form.skills).map((s) => <span key={s} className="rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-medium text-brand-700 dark:bg-brand-500/10 dark:text-brand-300">{s}</span>)}
            </div>
          )}
          <Field label="Bio" error={err('bio')} className="sm:col-span-2" hint={<span className="tabular">{form.bio.length}/2000</span>}>
            <Textarea id={fid('bio')} value={form.bio} onChange={(e) => set('bio', e.target.value)} maxLength={2000} rows={4} placeholder="A short introduction…" />
          </Field>
        </Section>

        {!isEdit && (
          <div className="flex gap-3 rounded-xl border border-border bg-surface-2 p-3 text-xs text-muted">
            <KeyRound className="mt-0.5 size-4 shrink-0 text-brand-500" />
            {tokenStore.isOffline()
              ? 'Demo mode: a temporary password is generated and the employee is saved in this browser only. Sign out and sign in with their email and that password to see their menu.'
              : "A temporary password is generated when you create the employee. They'll be asked to set their own password on first sign-in."}
          </div>
        )}
      </form>
    </Drawer>
  )
}


function splitSkills(s: string | null | undefined) {
  return [...new Set((s ?? '').split(',').map((x) => x.trim()).filter(Boolean))]
}

function Section({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold">
        <span className="grid size-7 place-items-center rounded-lg bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300 [&>svg]:size-4">{icon}</span>
        {title}
      </h3>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </section>
  )
}

/** Searchable combobox over the employee lookup list. */
function ManagerPicker({ id, value, onChange, excludeId, invalid, roles, disabled }: {
  id: string; value: number | null; onChange: (v: number | null) => void; excludeId?: number; invalid?: boolean; roles: Role[]; disabled?: boolean }) {
  const lookup = useEmployeeLookup()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const listId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const selected = lookup.data?.find((e) => e.id === value)

  const options = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (lookup.data ?? [])
      .filter((e) => e.id !== excludeId)
      .filter((e) => roles.includes(demoRoleOf(e.id, e.designation)))
      .filter((e) => !q || e.name.toLowerCase().includes(q) || e.employeeCode.toLowerCase().includes(q) || e.designation.toLowerCase().includes(q) || e.department.toLowerCase().includes(q))
      .slice(0, 50)
  }, [lookup.data, query, excludeId, roles])

  const close = () => { setOpen(false); setQuery('') }
  const choose = (v: number | null) => { onChange(v); close() }

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); if (!open) setOpen(true); else setActive((a) => Math.min(a + 1, options.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)) }
    else if (e.key === 'Enter') { if (open && options[active]) { e.preventDefault(); choose(options[active].id) } }
    else if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); close() }
    else if (e.key === 'Tab') close()
  }

  const showSelected = !!selected && !open
  return (
    <div className="relative" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) close() }}>
      <div className="relative">
        <Input ref={inputRef} id={id} icon={showSelected ? <Avatar name={selected.name} id={selected.id} size="xs" className="ring-0" /> : <Search />}
          className={cn('pr-16', showSelected && 'pl-10')}
          value={showSelected ? `${selected.name} · ${selected.designation}` : query}
          placeholder={lookup.isLoading ? 'Loading…' : selected ? 'Search to change manager' : 'Search by name or code'}
          role="combobox" aria-expanded={open} aria-controls={listId} aria-autocomplete="list" aria-invalid={invalid}
          aria-activedescendant={open && options[active] ? `${listId}-${options[active].id}` : undefined}
          disabled={disabled}
          onFocus={() => { setOpen(true); setActive(0) }} onClick={() => setOpen(true)}
          onChange={(e) => { setQuery(e.target.value); setActive(0); setOpen(true) }} onKeyDown={onKey} />
        <div className="absolute top-1/2 right-1.5 flex -translate-y-1/2 items-center">
          {selected && (
            <button type="button" aria-label="Clear manager" onClick={() => { choose(null); inputRef.current?.focus() }}
              className="grid size-7 cursor-pointer place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-fg"><X className="size-3.5" /></button>
          )}
          <ChevronDown className="pointer-events-none mx-1 size-4 text-muted" />
        </div>
      </div>
      {open && (
        <ul id={listId} role="listbox" className="card absolute z-20 mt-1.5 max-h-64 w-full animate-fade-in overflow-y-auto p-1 shadow-xl"
          onMouseDown={(e) => e.preventDefault()}>
          <li role="option" aria-selected={value === null} onClick={() => choose(null)}
            className="cursor-pointer rounded-lg px-2.5 py-2 text-sm text-muted hover:bg-surface-2">No manager</li>
          {options.length === 0 && <li className="px-2.5 py-3 text-center text-sm text-muted">{lookup.isLoading ? 'Loading…' : 'No matches'}</li>}
          {options.map((o, i) => (
            <li key={o.id} id={`${listId}-${o.id}`} role="option" aria-selected={o.id === value} onClick={() => choose(o.id)} onMouseEnter={() => setActive(i)}
              className={cn('flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2', i === active && 'bg-slate-100 dark:bg-slate-800')}>
              <Avatar name={o.name} id={o.id} size="xs" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{o.name}</span>
                <span className="block truncate text-xs text-muted">{o.designation} · {o.department}</span>
              </span>
              <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[10.5px] font-semibold text-brand-700 dark:bg-brand-500/15 dark:text-brand-200">{ROLE_LABEL[demoRoleOf(o.id, o.designation)]}</span>
              <span className="text-[11px] text-muted tabular">{o.employeeCode}</span>
              {o.id === value && <Check className="size-4 text-brand-600" />}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** Shows a one-time temporary password with a copy button. Shared by create and reset-password flows. */
export function TemporaryPasswordModal({ open, onClose, password, title, description, footerExtra }: {
  open: boolean; onClose: () => void; password: string; title: string; description?: ReactNode; footerExtra?: ReactNode }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(password)
      setCopied(true)
      toast.success('Password copied to clipboard')
      setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.error('Could not copy — select the password and copy it manually.')
    }
  }
  const close = () => { setCopied(false); onClose() }
  return (
    <Modal open={open} onClose={close} title={title} description={description} size="sm"
      footer={<>{footerExtra}<Button onClick={close}>Done</Button></>}>
      <div className="space-y-4">
        <div>
          <div className="mb-1.5 text-xs font-medium text-muted">Temporary password</div>
          <div className="flex items-center gap-2 rounded-xl border border-dashed border-brand-300 bg-brand-50/60 p-2 pl-4 dark:border-brand-500/30 dark:bg-brand-500/5">
            <code className="flex-1 font-mono text-base font-semibold tracking-wider break-all select-all">{password}</code>
            <Button variant={copied ? 'success' : 'secondary'} size="sm" onClick={copy} icon={copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}>
              {copied ? 'Copied' : 'Copy'}
            </Button>
          </div>
        </div>
        <div className="flex gap-3 rounded-xl bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">
          <ShieldCheck className="mt-0.5 size-4 shrink-0" />
          <p>This password is shown only once. Share it securely (in person or via a private channel), never over open email. They'll be asked to choose a new password at first sign-in.</p>
        </div>
      </div>
    </Modal>
  )
}
