import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { differenceInCalendarMonths } from 'date-fns'
import { Briefcase, Check, Circle, Eye, EyeOff, KeyRound, Lock, Mail, Pencil, ShieldAlert, ShieldCheck, Sparkles, UserRound, X } from 'lucide-react'
import { api, ApiError } from '../lib/api'
import { useAuth } from '../lib/auth'
import { useAction } from '../lib/queries'
import type { EmployeeDetail } from '../lib/types'
import { cn, fmtDate, humanize, toDate } from '../lib/utils'
import { Avatar, Badge, Button, Card, CardHeader, ErrorState, Field, Input, PageHeader, Select, Skeleton, StatusBadge, Tabs, Textarea } from '../components/ui'

type Tab = 'profile' | 'security'
interface SelfForm { phone: string; address: string; bloodGroup: string; emergencyContactName: string; emergencyContactPhone: string; skills: string; bio: string }

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']
const splitSkills = (s: string | null | undefined) => [...new Set((s ?? '').split(',').map((x) => x.trim()).filter(Boolean))]

export default function Profile() {
  const { user } = useAuth()
  const [params, setParams] = useSearchParams()
  const forced = params.get('first') === '1' || !!user?.mustChangePassword
  const tab: Tab = forced || params.get('tab') === 'security' ? 'security' : 'profile'
  const setTab = (t: Tab) => setParams(t === 'profile' ? {} : { tab: t }, { replace: true })

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="My profile" subtitle="Keep your details up to date and manage how you sign in." />

      {forced && (
        <div role="alert" className="mb-6 flex gap-4 rounded-2xl border border-amber-200 bg-linear-to-r from-amber-50 to-orange-50 p-4 sm:p-5 dark:border-amber-500/20 dark:from-amber-500/10 dark:to-orange-500/5">
          <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300">
            <ShieldAlert className="size-5" />
          </div>
          <div>
            <h2 className="font-semibold text-amber-900 dark:text-amber-100">Set a new password to continue</h2>
            <p className="mt-0.5 text-sm text-amber-800/90 dark:text-amber-200/80">
              You signed in with a temporary password. For your security, choose your own password now — you'll be able to use the rest of the portal right after.
            </p>
          </div>
        </div>
      )}

      {!forced && (
        <div className="mb-6">
          <Tabs<Tab> value={tab} onChange={setTab} tabs={[
            { value: 'profile', label: <span className="flex items-center gap-2"><UserRound className="size-4" />Profile</span> },
            { value: 'security', label: <span className="flex items-center gap-2"><Lock className="size-4" />Security</span> },
          ]} />
        </div>
      )}

      <div key={tab} className="animate-fade-in">
        {tab === 'profile' ? <ProfileTab employeeId={user?.employeeId} /> : <SecurityTab forced={forced} />}
      </div>
    </div>
  )
}

// ---------------- Profile tab ----------------
function ProfileTab({ employeeId }: { employeeId?: number }) {
  const q = useQuery({
    queryKey: ['employee', employeeId],
    queryFn: () => api.get<EmployeeDetail>(`/api/employees/${employeeId}`),
    enabled: !!employeeId,
  })
  const [editing, setEditing] = useState(false)

  if (q.isError) return <Card><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card>
  if (!q.data) return <ProfileSkeleton />
  const e = q.data

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-6">
        <Card className="overflow-hidden">
          <div className="h-20 bg-linear-to-r from-brand-600 via-violet-600 to-fuchsia-500" />
          <div className="-mt-10 flex flex-col items-center px-5 pb-5 text-center">
            <Avatar name={e.name} id={e.id} size="xl" className="ring-4" />
            <h2 className="mt-3 text-lg font-semibold">{e.name}</h2>
            <p className="text-sm text-muted">{e.designation}</p>
            <div className="mt-2 flex flex-wrap justify-center gap-1.5">
              <StatusBadge status={e.status} />
              <StatusBadge status={e.workMode} />
            </div>
            <a href={`mailto:${e.email}`} className="mt-4 inline-flex max-w-full items-center gap-1.5 truncate text-sm text-muted hover:text-brand-600">
              <Mail className="size-4 shrink-0" /><span className="truncate">{e.email}</span>
            </a>
            <Link to={`/people/${e.id}`} className="mt-3 text-xs font-medium text-brand-600 hover:underline dark:text-brand-300">View public profile →</Link>
          </div>
        </Card>

        <Card>
          <CardHeader icon={<Briefcase className="size-4" />} title="Job information" subtitle="Managed by HR" />
          <dl className="space-y-3 px-5 pb-5 text-sm">
            <Row label="Employee code"><span className="tabular">{e.employeeCode}</span></Row>
            <Row label="Department">{e.department}</Row>
            <Row label="Reports to">{e.managerId ? <Link to={`/people/${e.managerId}`} className="text-brand-600 hover:underline dark:text-brand-300">{e.managerName}</Link> : '—'}</Row>
            <Row label="Employment">{humanize(e.employmentType)}</Row>
            <Row label="Location">{e.workLocation ?? '—'}</Row>
            <Row label="Joined"><span className="tabular">{fmtDate(e.dateOfJoining)}</span></Row>
            <Row label="Tenure">{tenure(e.dateOfJoining)}</Row>
          </dl>
          <p className="border-t border-border px-5 py-3 text-xs text-muted">Something wrong here? Contact HR to update your job details.</p>
        </Card>
      </div>

      <div className="lg:col-span-2">
        {editing ? <EditSelf e={e} onDone={() => setEditing(false)} /> : <ViewSelf e={e} onEdit={() => setEditing(true)} />}
      </div>
    </div>
  )
}

function ViewSelf({ e, onEdit }: { e: EmployeeDetail; onEdit: () => void }) {
  const skills = splitSkills(e.skills)
  return (
    <Card>
      <CardHeader icon={<UserRound className="size-4" />} title="Personal details" subtitle="Only you, your managers and HR can see these"
        action={<Button variant="secondary" size="sm" icon={<Pencil className="size-3.5" />} onClick={onEdit}>Edit</Button>} />
      <dl className="grid gap-x-6 gap-y-4 px-5 pb-5 sm:grid-cols-2">
        <Item label="Phone">{e.phone ? <span className="tabular">{e.phone}</span> : <Missing />}</Item>
        <Item label="Blood group">{e.bloodGroup ?? <Missing />}</Item>
        <Item label="Gender">{e.gender}</Item>
        <Item label="Date of birth"><span className="tabular">{fmtDate(e.dateOfBirth)}</span></Item>
        <Item label="Address" className="sm:col-span-2">{e.address ? <span className="whitespace-pre-line">{e.address}</span> : <Missing />}</Item>
        <Item label="Emergency contact">{e.emergencyContactName ?? <Missing />}</Item>
        <Item label="Emergency phone">{e.emergencyContactPhone ? <span className="tabular">{e.emergencyContactPhone}</span> : <Missing />}</Item>
      </dl>
      <div className="border-t border-border px-5 py-5">
        <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold"><Sparkles className="size-4 text-brand-500" />About me</h3>
        {e.bio ? <p className="text-sm leading-relaxed whitespace-pre-line">{e.bio}</p> : <p className="text-sm text-muted">Tell your colleagues a little about yourself.</p>}
        <div className="mt-4 flex flex-wrap gap-1.5">
          {skills.length ? skills.map((s) => <span key={s} className="rounded-full bg-brand-50 px-2.5 py-1 text-xs font-medium text-brand-700 dark:bg-brand-500/10 dark:text-brand-300">{s}</span>)
            : <span className="text-sm text-muted">No skills listed yet.</span>}
        </div>
      </div>
    </Card>
  )
}

function EditSelf({ e, onDone }: { e: EmployeeDetail; onDone: () => void }) {
  const [form, setForm] = useState<SelfForm>({
    phone: e.phone ?? '', address: e.address ?? '', bloodGroup: e.bloodGroup ?? '', emergencyContactName: e.emergencyContactName ?? '',
    emergencyContactPhone: e.emergencyContactPhone ?? '', skills: e.skills ?? '', bio: e.bio ?? '',
  })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const set = (k: keyof SelfForm, v: string) => {
    setForm((f) => ({ ...f, [k]: v }))
    if (errors[k]) setErrors(({ [k]: _omit, ...rest }) => rest)
  }

  const save = useAction((body: SelfForm) => api.put('/api/employees/me', body), {
    success: 'Profile updated',
    invalidate: [['employee', e.id], ['employees']],
    onSuccess: onDone,
    silentError: true,
  })

  const submit = (ev: FormEvent) => {
    ev.preventDefault()
    const errs: Record<string, string> = {}
    if (form.phone && !/^[+\d][\d\s()-]{5,19}$/.test(form.phone.trim())) errs.phone = 'Enter a valid phone number.'
    if (form.emergencyContactPhone && !/^[+\d][\d\s()-]{5,19}$/.test(form.emergencyContactPhone.trim())) errs.emergencyContactPhone = 'Enter a valid phone number.'
    setErrors(errs)
    if (Object.keys(errs).length) return
    save.mutate(form, {
      onError: (err) => {
        const fe: Record<string, string> = {}
        for (const k of Object.keys(err.fieldErrors)) { const m = err.field(k); if (m) fe[k.charAt(0).toLowerCase() + k.slice(1)] = m }
        setErrors(fe)
        toast.error(Object.keys(fe).length ? 'Please fix the highlighted fields.' : err.message)
      },
    })
  }

  const skills = splitSkills(form.skills)
  return (
    <Card>
      <CardHeader icon={<Pencil className="size-4" />} title="Edit personal details" subtitle="Changes are visible to your managers and HR" />
      <form onSubmit={submit} noValidate className="space-y-5 px-5 pb-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Phone" error={errors.phone}>
            <Input type="tel" value={form.phone} onChange={(ev) => set('phone', ev.target.value)} maxLength={20} aria-invalid={!!errors.phone} autoComplete="tel" autoFocus />
          </Field>
          <Field label="Blood group" error={errors.bloodGroup}>
            <Select value={form.bloodGroup} onChange={(ev) => set('bloodGroup', ev.target.value)}>
              <option value="">Not specified</option>
              {BLOOD_GROUPS.map((b) => <option key={b} value={b}>{b}</option>)}
            </Select>
          </Field>
          <Field label="Address" error={errors.address} className="sm:col-span-2">
            <Textarea value={form.address} onChange={(ev) => set('address', ev.target.value)} maxLength={400} rows={2} autoComplete="street-address" />
          </Field>
          <Field label="Emergency contact name" error={errors.emergencyContactName}>
            <Input value={form.emergencyContactName} onChange={(ev) => set('emergencyContactName', ev.target.value)} maxLength={100} />
          </Field>
          <Field label="Emergency contact phone" error={errors.emergencyContactPhone}>
            <Input type="tel" value={form.emergencyContactPhone} onChange={(ev) => set('emergencyContactPhone', ev.target.value)} maxLength={20} aria-invalid={!!errors.emergencyContactPhone} />
          </Field>
          <Field label="Skills" error={errors.skills} hint="Comma separated — e.g. React, Public speaking, SQL" className="sm:col-span-2">
            <Input value={form.skills} onChange={(ev) => set('skills', ev.target.value)} maxLength={400} />
          </Field>
          {skills.length > 0 && (
            <div className="-mt-2 flex flex-wrap gap-1.5 sm:col-span-2">
              {skills.map((s) => <span key={s} className="rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-medium text-brand-700 dark:bg-brand-500/10 dark:text-brand-300">{s}</span>)}
            </div>
          )}
          <Field label="Bio" error={errors.bio} className="sm:col-span-2" hint={<span className="tabular">{form.bio.length}/2000</span>}>
            <Textarea value={form.bio} onChange={(ev) => set('bio', ev.target.value)} maxLength={2000} rows={5} placeholder="What do you work on? What do you enjoy outside work?" />
          </Field>
        </div>
        <div className="flex justify-end gap-2 border-t border-border pt-4">
          <Button variant="secondary" onClick={onDone} disabled={save.isPending} icon={<X className="size-4" />}>Cancel</Button>
          <Button type="submit" loading={save.isPending} icon={<Check className="size-4" />}>Save changes</Button>
        </div>
      </form>
    </Card>
  )
}

// ---------------- Security tab ----------------
const RULES: { label: string; test: (p: string) => boolean }[] = [
  { label: 'At least 8 characters', test: (p) => p.length >= 8 },
  { label: 'An uppercase letter', test: (p) => /\p{Lu}/u.test(p) },
  { label: 'A lowercase letter', test: (p) => /\p{Ll}/u.test(p) },
  { label: 'A number', test: (p) => /\p{Nd}/u.test(p) },
]

function strength(p: string) {
  if (!p) return { score: 0, label: '', color: '' }
  let score = RULES.filter((r) => r.test(p)).length
  if (p.length >= 12) score++
  if (/[^\p{L}\p{N}]/u.test(p)) score++
  if (score <= 2) return { score, label: 'Weak', color: 'bg-rose-500' }
  if (score <= 4) return { score, label: 'Fair', color: 'bg-amber-500' }
  if (score === 5) return { score, label: 'Good', color: 'bg-emerald-500' }
  return { score, label: 'Strong', color: 'bg-emerald-600' }
}

function SecurityTab({ forced }: { forced: boolean }) {
  const { refreshMe, user } = useAuth()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const ids = useId()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [show, setShow] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [touchedConfirm, setTouchedConfirm] = useState(false)

  const allRules = RULES.every((r) => r.test(next))
  const matches = next.length > 0 && next === confirm
  const sameAsOld = next.length > 0 && next === current
  const st = strength(next)

  const change = useAction((body: { currentPassword: string; newPassword: string }) => api.post('/api/auth/change-password', body), {
    silentError: true,
    onSuccess: async () => {
      toast.success('Password changed', { description: forced ? 'Welcome aboard! Taking you to your dashboard.' : 'Use your new password next time you sign in.' })
      setCurrent(''); setNext(''); setConfirm(''); setTouchedConfirm(false); setErrors({})
      try { await refreshMe() } catch { /* session refresh is best-effort; the password itself is already changed */ }
      qc.invalidateQueries({ queryKey: ['employee'] })
      if (forced) navigate('/', { replace: true })
    },
  })

  const submit = (ev: FormEvent) => {
    ev.preventDefault()
    const errs: Record<string, string> = {}
    if (!current) errs.currentPassword = 'Enter your current password.'
    if (!allRules) errs.newPassword = 'Your new password doesn’t meet all the requirements yet.'
    else if (sameAsOld) errs.newPassword = 'Choose a password different from your current one.'
    if (!matches) errs.confirmPassword = 'Passwords don’t match.'
    setErrors(errs)
    setTouchedConfirm(true)
    if (Object.keys(errs).length) {
      document.getElementById(`${ids}-${Object.keys(errs)[0]}`)?.focus()
      return
    }
    change.mutate({ currentPassword: current, newPassword: next }, {
      onError: (err: ApiError) => {
        const fe: Record<string, string> = {}
        const cp = err.field('currentPassword'); if (cp) fe.currentPassword = cp
        const np = err.field('newPassword'); if (np) fe.newPassword = np
        setErrors(fe)
        if (fe.currentPassword) document.getElementById(`${ids}-currentPassword`)?.focus()
        if (!Object.keys(fe).length) toast.error(err.message)
      },
    })
  }

  const toggle = (
    <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide passwords' : 'Show passwords'} aria-pressed={show}
      className="absolute top-1/2 right-2 grid size-7 -translate-y-1/2 cursor-pointer place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-fg">
      {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
    </button>
  )
  const type = show ? 'text' : 'password'
  const confirmError = errors.confirmPassword ?? (touchedConfirm && confirm && !matches ? 'Passwords don’t match.' : undefined)

  return (
    <div className="grid gap-6 lg:grid-cols-5">
      <Card className="lg:col-span-3">
        <CardHeader icon={<KeyRound className="size-4" />} title="Change password" subtitle={forced ? 'Enter the temporary password you were given, then choose a new one.' : 'Choose a strong password you don’t use anywhere else.'} />
        <form onSubmit={submit} noValidate className="space-y-4 px-5 pb-5">
          <input type="text" name="username" autoComplete="username" value={user?.email ?? ""} className="hidden" readOnly aria-hidden tabIndex={-1} />
          <Field label={forced ? 'Temporary password' : 'Current password'} required error={errors.currentPassword}>
            <div className="relative">
              <Input id={`${ids}-currentPassword`} type={type} value={current} autoComplete="current-password" autoFocus className="pr-10"
                aria-invalid={!!errors.currentPassword} onChange={(ev) => { setCurrent(ev.target.value); if (errors.currentPassword) setErrors(({ currentPassword: _o, ...r }) => r) }} />
              {toggle}
            </div>
          </Field>
          <Field label="New password" required error={errors.newPassword}>
            <div className="relative">
              <Input id={`${ids}-newPassword`} type={type} value={next} autoComplete="new-password" className="pr-10" aria-describedby={`${ids}-rules`}
                aria-invalid={!!errors.newPassword} onChange={(ev) => { setNext(ev.target.value); if (errors.newPassword) setErrors(({ newPassword: _o, ...r }) => r) }} />
              {toggle}
            </div>
          </Field>
          {next && (
            <div className="flex items-center gap-3" aria-live="polite">
              <div className="flex flex-1 gap-1">
                {Array.from({ length: 6 }, (_, i) => (
                  <span key={i} className={cn('h-1.5 flex-1 rounded-full transition-colors duration-300', i < st.score ? st.color : 'bg-slate-200 dark:bg-slate-700')} />
                ))}
              </div>
              <span className="w-12 text-right text-xs font-medium text-muted">{st.label}</span>
            </div>
          )}
          <Field label="Confirm new password" required error={confirmError}>
            <Input id={`${ids}-confirmPassword`} type={type} value={confirm} autoComplete="new-password" onBlur={() => setTouchedConfirm(true)}
              aria-invalid={!!confirmError} onChange={(ev) => { setConfirm(ev.target.value); if (errors.confirmPassword) setErrors(({ confirmPassword: _o, ...r }) => r) }} />
          </Field>
          <div className="flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
            {matches && allRules && !sameAsOld ? <span className="flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400"><Check className="size-3.5" />Looks good</span> : <span />}
            <Button type="submit" loading={change.isPending} disabled={!current || !allRules || !matches} icon={<ShieldCheck className="size-4" />}>
              {forced ? 'Set password & continue' : 'Update password'}
            </Button>
          </div>
        </form>
      </Card>

      <Card className="h-fit lg:col-span-2">
        <CardHeader icon={<ShieldCheck className="size-4" />} title="Password requirements" />
        <ul id={`${ids}-rules`} className="space-y-2.5 px-5 pb-5">
          {RULES.map((r) => {
            const ok = r.test(next)
            return (
              <li key={r.label} className={cn('flex items-center gap-2.5 text-sm transition-colors', ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-muted')}>
                <span className={cn('grid size-5 place-items-center rounded-full transition-all', ok ? 'bg-emerald-100 dark:bg-emerald-500/15' : 'bg-slate-100 dark:bg-slate-800')}>
                  {ok ? <Check className="size-3" strokeWidth={3} /> : <Circle className="size-2" />}
                </span>
                {r.label}
                <span className="sr-only">{ok ? '(met)' : '(not met)'}</span>
              </li>
            )
          })}
          <li className={cn('flex items-center gap-2.5 text-sm transition-colors', matches ? 'text-emerald-700 dark:text-emerald-400' : 'text-muted')}>
            <span className={cn('grid size-5 place-items-center rounded-full transition-all', matches ? 'bg-emerald-100 dark:bg-emerald-500/15' : 'bg-slate-100 dark:bg-slate-800')}>
              {matches ? <Check className="size-3" strokeWidth={3} /> : <Circle className="size-2" />}
            </span>
            Both passwords match
          </li>
        </ul>
        <div className="mx-5 mb-5 rounded-xl bg-surface-2 p-3 text-xs text-muted">
          <Badge tone="brand" className="mb-1.5">Tip</Badge>
          <p>A short phrase of unrelated words with a number (e.g. “Maple7Orbit Tango”) is easier to remember and harder to guess than a single complex word.</p>
        </div>
      </Card>
    </div>
  )
}

// ---------------- Bits ----------------
function tenure(from: string) {
  const start = toDate(from)
  const end = new Date()
  if (!start || start > end) return 'Joining soon'
  const months = differenceInCalendarMonths(end, start) - (end.getDate() < start.getDate() ? 1 : 0)
  const y = Math.floor(months / 12)
  const m = months % 12
  if (y === 0 && m === 0) return 'Less than a month'
  return [y && `${y} ${y === 1 ? 'year' : 'years'}`, m && `${m} ${m === 1 ? 'month' : 'months'}`].filter(Boolean).join(' ')
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <dt className="shrink-0 text-muted">{label}</dt>
      <dd className="min-w-0 truncate text-right font-medium">{children}</dd>
    </div>
  )
}

function Item({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn('min-w-0', className)}>
      <dt className="text-xs font-medium text-muted">{label}</dt>
      <dd className="mt-0.5 text-sm">{children}</dd>
    </div>
  )
}

function Missing() {
  return <span className="text-muted italic">Not added</span>
}

function ProfileSkeleton() {
  return (
    <div className="grid gap-6 lg:grid-cols-3" aria-busy="true" aria-label="Loading profile">
      <div className="space-y-6">
        <Card className="overflow-hidden">
          <Skeleton className="h-20 rounded-none" />
          <div className="-mt-10 flex flex-col items-center gap-2 px-5 pb-5">
            <Skeleton className="size-20 rounded-full ring-4 ring-surface" />
            <Skeleton className="mt-2 h-5 w-36" /><Skeleton className="h-4 w-24" />
          </div>
        </Card>
        <Skeleton className="h-64 rounded-2xl" />
      </div>
      <Skeleton className="h-96 rounded-2xl lg:col-span-2" />
    </div>
  )
}
