import { useMemo, useState, type ReactNode } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { ROLE_LABEL } from '../lib/rbac'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { differenceInCalendarMonths, format } from 'date-fns'
import {
  ArrowLeft, Briefcase, CalendarDays, CalendarX2, ChevronLeft, ChevronRight, Clock, Copy, Droplet, KeyRound, Lock, LogOut, Mail, MapPin,
  MoreHorizontal, Pencil, Phone, ShieldAlert, Sparkles, UserRound, UserX, Users,
} from 'lucide-react'
import { api, ApiError, qs } from '../lib/api'
import { useAuth } from '../lib/auth'
import { useAction } from '../lib/queries'
import type { AttendanceDay, AttendanceMonth, DayStatus, EmployeeDetail, LeaveBalance, LeaveRequest, UpsertEmployee } from '../lib/types'
import { cn, fmtDate, fmtTime, humanize, isoDate, minutesToHm, toDate } from '../lib/utils'
import {
  Avatar, Badge, Button, Card, CardHeader, ConfirmDialog, EmptyState, ErrorState, Menu, MenuItem, Progress, Skeleton, Stat, StatusBadge, Table, Tabs, Td, Th,
} from '../components/ui'
import EmployeeForm, { TemporaryPasswordModal } from '../components/EmployeeForm'

type Tab = 'overview' | 'attendance' | 'leave'
interface TeamMember { id: number; name: string; designation: string; email: string }

const today = () => new Date()
const fetchEmployee = (id: number) => api.get<EmployeeDetail>(`/api/employees/${id}`)
const noRetryOn4xx = (count: number, err: unknown) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2

export default function EmployeeProfile() {
  const { id: idParam } = useParams()
  const id = Number(idParam)
  const valid = Number.isInteger(id) && id > 0
  const { user, isHr } = useAuth()
  const [params, setParams] = useSearchParams()
  const [editOpen, setEditOpen] = useState(false)
  const [confirmExit, setConfirmExit] = useState(false)
  const [tempPassword, setTempPassword] = useState<string | null>(null)

  const q = useQuery({ queryKey: ['employee', id], queryFn: () => fetchEmployee(id), enabled: valid, retry: noRetryOn4xx })
  const e = q.data

  const resetPassword = useAction(() => api.post<{ temporaryPassword: string }>(`/api/employees/${id}/reset-password`), {
    onSuccess: (r) => setTempPassword(r.temporaryPassword),
  })
  const markExited = useAction((emp: EmployeeDetail) => api.put(`/api/employees/${emp.id}`, toUpsert(emp, { status: 'Exited', dateOfExit: isoDate(new Date()) })), {
    success: (_, emp) => `${emp.name} was marked as exited`,
    invalidate: [['employees'], ['employee', id], ['departments']],
    onSuccess: () => setConfirmExit(false),
  })

  if (!valid || (q.isError && q.error instanceof ApiError && q.error.status === 404)) {
    return <Problem icon={<UserX />} title="Employee not found" description="This profile doesn't exist or may have been removed." />
  }
  if (q.isError && q.error instanceof ApiError && q.error.status === 403) {
    return <Problem icon={<ShieldAlert />} title="You don't have access" description="You don't have permission to view this profile." />
  }
  if (q.isError) return <div><BackLink /><Card><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card></div>
  if (!e) return <ProfileSkeleton />

  const isSelf = user?.employeeId === e.id
  const tabs: { value: Tab; label: string }[] = [{ value: 'overview', label: 'Overview' }]
  if (e.canViewPrivate) tabs.push({ value: 'attendance', label: 'Attendance' }, { value: 'leave', label: 'Leave' })
  const requested = params.get('tab') as Tab | null
  const tab: Tab = tabs.some((t) => t.value === requested) ? requested! : 'overview'
  const setTab = (t: Tab) => setParams(t === 'overview' ? {} : { tab: t }, { replace: true })

  const copyEmail = async () => {
    try { await navigator.clipboard.writeText(e.email); toast.success('Email copied') } catch { toast.error('Could not copy email') }
  }

  return (
    <div className="space-y-6">
      <BackLink />

      {/* Header */}
      <Card className="overflow-hidden">
        <div className="relative h-28 bg-linear-to-r from-brand-600 via-violet-600 to-fuchsia-500 sm:h-36">
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_20%_120%,rgba(255,255,255,0.25),transparent_50%)]" />
        </div>
        <div className="px-5 pb-5 sm:px-6">
          <div className="-mt-12 flex flex-col gap-4 sm:-mt-14 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:gap-5">
              <Avatar name={e.name} id={e.id} size="xl" className="size-24 text-3xl ring-4 sm:size-28" />
              <div className="min-w-0 pb-1">
                <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold tracking-tight">
                  {e.name}
                  {isSelf && <Badge tone="brand">You</Badge>}
                </h1>
                <p className="text-sm text-muted">{e.designation} · {e.department}</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <StatusBadge status={e.status} />
                  <StatusBadge status={e.workMode} />
                  <Badge>{humanize(e.employmentType)}</Badge>
                  {isHr && e.role && e.role !== 'Employee' && <Badge tone="violet">{ROLE_LABEL[e.role]}</Badge>}
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <a href={`mailto:${e.email}`} className={linkBtn}><Mail className="size-4" />Email</a>
              {e.phone && <a href={`tel:${e.phone.replace(/\s+/g, '')}`} className={linkBtn}><Phone className="size-4" />Call</a>}
              {e.canEdit && <Button size="sm" icon={<Pencil className="size-4" />} onClick={() => setEditOpen(true)}>Edit</Button>}
              <Menu trigger={({ onClick, open }) => (
                <Button variant="secondary" size="icon" className="size-8" onClick={onClick} aria-label="More actions" aria-expanded={open} aria-haspopup="menu">
                  <MoreHorizontal className="size-4" />
                </Button>
              )}>
                {(close) => <>
                  <MenuItem icon={<Copy />} onClick={() => { close(); copyEmail() }}>Copy email</MenuItem>
                  {e.managerId && <Link to={`/people/${e.managerId}`} onClick={close} className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm hover:bg-slate-100 dark:hover:bg-slate-800"><UserRound className="size-4" />View manager</Link>}
                  {isHr && e.canEdit && <>
                    <div className="my-1 border-t border-border" />
                    <MenuItem icon={<KeyRound />} onClick={() => { close(); resetPassword.mutate() }}>Reset password</MenuItem>
                    {e.status !== 'Exited' && !isSelf && <MenuItem danger icon={<LogOut />} onClick={() => { close(); setConfirmExit(true) }}>Mark as exited</MenuItem>}
                  </>}
                </>}
              </Menu>
            </div>
          </div>

          <div className="mt-5 grid gap-3 border-t border-border pt-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <QuickInfo icon={<Mail />} label="Email"><a href={`mailto:${e.email}`} className="truncate hover:text-brand-600 hover:underline">{e.email}</a></QuickInfo>
            <QuickInfo icon={<Phone />} label="Phone">{e.phone ? <a href={`tel:${e.phone.replace(/\s+/g, '')}`} className="hover:text-brand-600 hover:underline tabular">{e.phone}</a> : <span className="text-muted">Not added</span>}</QuickInfo>
            <QuickInfo icon={<UserRound />} label="Reports to">{e.managerId ? <Link to={`/people/${e.managerId}`} className="truncate font-medium hover:text-brand-600 hover:underline">{e.managerName}</Link> : <span className="text-muted">No manager</span>}</QuickInfo>
            <QuickInfo icon={<MapPin />} label="Location">{e.workLocation ?? <span className="text-muted">Not set</span>}</QuickInfo>
          </div>
        </div>
      </Card>

      {resetPassword.isPending && <span className="sr-only" aria-live="polite">Resetting password…</span>}

      <Tabs<Tab> value={tab} onChange={setTab} tabs={tabs} />

      <div key={tab} className="animate-fade-in">
        {tab === 'overview' && <Overview e={e} />}
        {tab === 'attendance' && <AttendanceTab e={e} />}
        {tab === 'leave' && <LeaveTab e={e} />}
      </div>

      {e.canEdit && <EmployeeForm open={editOpen} onClose={() => setEditOpen(false)} employee={e} />}
      <ConfirmDialog open={confirmExit} onClose={() => setConfirmExit(false)} tone="danger" confirmLabel="Mark as exited" loading={markExited.isPending}
        title={`Mark ${e.name} as exited?`}
        description={`Their exit date will be set to today (${fmtDate(today())}) and their sign-in access will be disabled.`}
        onConfirm={() => markExited.mutate(e)} />
      <TemporaryPasswordModal open={!!tempPassword} onClose={() => setTempPassword(null)} password={tempPassword ?? ''}
        title="Password reset" description={`All of ${e.name}'s sessions were signed out. Share this temporary password with them.`} />
    </div>
  )
}

function toUpsert(e: EmployeeDetail, patch: Partial<UpsertEmployee>): UpsertEmployee {
  return {
    firstName: e.firstName, lastName: e.lastName, email: e.email, phone: e.phone, gender: e.gender, dateOfBirth: e.dateOfBirth,
    dateOfJoining: e.dateOfJoining, dateOfExit: e.dateOfExit, departmentId: e.departmentId, designationId: e.designationId, managerId: e.managerId,
    employmentType: e.employmentType, status: e.status, workMode: e.workMode, workLocation: e.workLocation, address: e.address, bloodGroup: e.bloodGroup,
    emergencyContactName: e.emergencyContactName, emergencyContactPhone: e.emergencyContactPhone, skills: e.skills, bio: e.bio, role: e.role,
    employeeCode: e.employeeCode, ...patch,
  }
}

function tenure(from: string, to?: string | null) {
  const start = toDate(from)
  const end = toDate(to) ?? new Date()
  if (!start || start > end) return 'Joining soon'
  const months = differenceInCalendarMonths(end, start) - (end.getDate() < start.getDate() ? 1 : 0)
  const y = Math.floor(months / 12)
  const m = months % 12
  if (y === 0 && m === 0) return 'Less than a month'
  return [y && `${y} ${y === 1 ? 'year' : 'years'}`, m && `${m} ${m === 1 ? 'month' : 'months'}`].filter(Boolean).join(' ')
}

const splitSkills = (s: string | null) => [...new Set((s ?? '').split(',').map((x) => x.trim()).filter(Boolean))]

// ---------------- Overview ----------------
function Overview({ e }: { e: EmployeeDetail }) {
  const team = useQuery({
    queryKey: ['employee', e.id, 'team'],
    queryFn: () => api.get<TeamMember[]>(`/api/employees/${e.id}/team`),
    enabled: e.directReports > 0,
  })
  const skills = splitSkills(e.skills)

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-6 lg:col-span-2">
        <Card>
          <CardHeader icon={<Briefcase className="size-4" />} title="Job details" subtitle={`Tenure: ${tenure(e.dateOfJoining, e.dateOfExit)}`} />
          <dl className="grid gap-x-6 gap-y-4 px-5 pb-5 sm:grid-cols-2 xl:grid-cols-3">
            <Detail label="Employee code"><span className="tabular">{e.employeeCode}</span></Detail>
            <Detail label="Department">{e.department}</Detail>
            <Detail label="Designation">{e.designation}</Detail>
            <Detail label="Reporting manager">{e.managerId ? <Link to={`/people/${e.managerId}`} className="text-brand-600 hover:underline dark:text-brand-300">{e.managerName}</Link> : '—'}</Detail>
            <Detail label="Employment type">{humanize(e.employmentType)}</Detail>
            <Detail label="Status"><StatusBadge status={e.status} /></Detail>
            <Detail label="Work mode">{e.workMode}</Detail>
            <Detail label="Work location">{e.workLocation ?? '—'}</Detail>
            <Detail label="Date of joining"><span className="tabular">{fmtDate(e.dateOfJoining)}</span></Detail>
            <Detail label="Tenure">{tenure(e.dateOfJoining, e.dateOfExit)}</Detail>
            {e.dateOfExit && <Detail label="Exit date"><span className="tabular">{fmtDate(e.dateOfExit)}</span></Detail>}
            <Detail label="Direct reports"><span className="tabular">{e.directReports}</span></Detail>
          </dl>
        </Card>

        <Card>
          <CardHeader icon={<Lock className="size-4" />} title="Personal details" subtitle={e.canViewPrivate ? 'Visible to the employee, their managers and HR' : undefined} />
          {e.canViewPrivate ? (
            <dl className="grid gap-x-6 gap-y-4 px-5 pb-5 sm:grid-cols-2 xl:grid-cols-3">
              <Detail label="Gender">{e.gender}</Detail>
              <Detail label="Date of birth"><span className="tabular">{fmtDate(e.dateOfBirth)}</span></Detail>
              <Detail label="Blood group">{e.bloodGroup ? <span className="inline-flex items-center gap-1"><Droplet className="size-3.5 text-rose-500" />{e.bloodGroup}</span> : '—'}</Detail>
              <Detail label="Address" className="sm:col-span-2 xl:col-span-3"><span className="whitespace-pre-line">{e.address ?? '—'}</span></Detail>
              <Detail label="Emergency contact">{e.emergencyContactName ?? '—'}</Detail>
              <Detail label="Emergency phone">{e.emergencyContactPhone ? <a href={`tel:${e.emergencyContactPhone.replace(/\s+/g, '')}`} className="tabular hover:underline">{e.emergencyContactPhone}</a> : '—'}</Detail>
            </dl>
          ) : (
            <div className="mx-5 mb-5 flex items-center gap-3 rounded-xl border border-dashed border-border bg-surface-2 p-4 text-sm text-muted">
              <Lock className="size-4 shrink-0" />
              Personal details are private. Only {e.name.split(' ')[0]}, their managers and HR can see them.
            </div>
          )}
        </Card>
      </div>

      <div className="space-y-6">
        <Card>
          <CardHeader icon={<Sparkles className="size-4" />} title="About" />
          <div className="space-y-4 px-5 pb-5">
            {e.bio ? <p className="text-sm leading-relaxed whitespace-pre-line">{e.bio}</p> : <p className="text-sm text-muted">No bio added yet.</p>}
            <div>
              <div className="mb-2 text-xs font-medium text-muted">Skills</div>
              {skills.length ? (
                <div className="flex flex-wrap gap-1.5">
                  {skills.map((s) => <span key={s} className="rounded-full bg-brand-50 px-2.5 py-1 text-xs font-medium text-brand-700 dark:bg-brand-500/10 dark:text-brand-300">{s}</span>)}
                </div>
              ) : <p className="text-sm text-muted">No skills listed.</p>}
            </div>
          </div>
        </Card>

        <Card>
          <CardHeader icon={<Users className="size-4" />} title="Direct reports" subtitle={e.directReports ? `${e.directReports} ${e.directReports === 1 ? 'person' : 'people'}` : undefined} />
          {e.directReports === 0 ? (
            <p className="px-5 pb-5 text-sm text-muted">No one reports to {e.name.split(' ')[0]}.</p>
          ) : team.isLoading ? (
            <div className="space-y-3 px-5 pb-5">{Array.from({ length: Math.min(e.directReports, 4) }, (_, i) => <div key={i} className="flex items-center gap-3"><Skeleton className="size-8 rounded-full" /><div className="flex-1 space-y-1.5"><Skeleton className="h-3.5 w-32" /><Skeleton className="h-3 w-24" /></div></div>)}</div>
          ) : team.isError ? (
            <ErrorState error={team.error} onRetry={() => team.refetch()} />
          ) : (
            <ul className="max-h-96 overflow-y-auto px-2 pb-3">
              {team.data?.map((m) => (
                <li key={m.id}>
                  <Link to={`/people/${m.id}`} className="flex items-center gap-3 rounded-xl px-3 py-2 transition-colors hover:bg-surface-2">
                    <Avatar name={m.name} id={m.id} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{m.name}</span>
                      <span className="block truncate text-xs text-muted">{m.designation}</span>
                    </span>
                    <ChevronRight className="size-4 text-muted" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  )
}

// ---------------- Attendance ----------------
const DAY_STYLE: Record<DayStatus, string> = {
  Present: 'bg-emerald-500 text-white',
  Late: 'bg-amber-400 text-amber-950',
  HalfDay: 'bg-violet-400 text-white',
  Absent: 'bg-rose-500 text-white',
  OnLeave: 'bg-sky-400 text-white',
  Holiday: 'bg-brand-400 text-white',
  Weekend: 'bg-slate-100 text-slate-400 dark:bg-slate-800/70 dark:text-slate-500',
  NotIn: 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300',
  Upcoming: 'border border-dashed border-border text-muted',
}
const LEGEND: DayStatus[] = ['Present', 'Late', 'HalfDay', 'Absent', 'OnLeave', 'Holiday', 'Weekend']
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

function AttendanceTab({ e }: { e: EmployeeDetail }) {
  const [now] = useState(today)
  const [cursor, setCursor] = useState({ year: now.getFullYear(), month: now.getMonth() + 1 })
  const joined = toDate(e.dateOfJoining) ?? now
  const atMax = cursor.year === now.getFullYear() && cursor.month === now.getMonth() + 1
  const atMin = cursor.year < joined.getFullYear() || (cursor.year === joined.getFullYear() && cursor.month <= joined.getMonth() + 1)
  const shift = (delta: number) => setCursor((c) => {
    const d = new Date(c.year, c.month - 1 + delta, 1)
    return { year: d.getFullYear(), month: d.getMonth() + 1 }
  })

  const q = useQuery({
    queryKey: ['attendance', 'month', e.id, cursor.year, cursor.month],
    queryFn: () => api.get<AttendanceMonth>(`/api/attendance/month${qs({ year: cursor.year, month: cursor.month, employeeId: e.id })}`),
    placeholderData: keepPreviousData,
  })
  const s = q.data?.summary
  const label = format(new Date(cursor.year, cursor.month - 1, 1), 'MMMM yyyy')
  const lead = (new Date(cursor.year, cursor.month - 1, 1).getDay() + 6) % 7
  const attended = s ? s.present + s.late + s.halfDay : 0
  const rate = s ? Math.round((attended / Math.max(1, attended + s.absent)) * 100) : 0

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold">Attendance</h2>
        <div className="flex items-center gap-1 rounded-xl border border-border bg-surface p-0.5">
          <Button variant="ghost" size="icon" className="size-8" onClick={() => shift(-1)} disabled={atMin} aria-label="Previous month"><ChevronLeft className="size-4" /></Button>
          <span className="min-w-32 text-center text-sm font-medium tabular" aria-live="polite">{label}</span>
          <Button variant="ghost" size="icon" className="size-8" onClick={() => shift(1)} disabled={atMax} aria-label="Next month"><ChevronRight className="size-4" /></Button>
        </div>
      </div>

      {q.isError && !q.data ? <Card><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card> : (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {s ? <>
              <Stat label="Days present" value={attended} hint={`${s.late} late · ${s.halfDay} half day`} tone="green" icon={<CalendarDays />} />
              <Stat label="Absent" value={s.absent} hint={`${rate}% attendance`} tone="red" icon={<CalendarX2 />} />
              <Stat label="On leave" value={s.leave} hint={`${s.holidays} ${s.holidays === 1 ? 'holiday' : 'holidays'}`} tone="blue" icon={<Briefcase />} />
              <Stat label="Avg. hours / day" value={minutesToHm(s.avgWorkedMinutes)} hint={`${minutesToHm(s.totalWorkedMinutes)} total`} tone="violet" icon={<Clock />} />
            </> : Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-21 rounded-2xl" />)}
          </div>

          <Card className={cn('p-5 transition-opacity', q.isPlaceholderData && 'opacity-60')}>
            <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2">
              {LEGEND.map((st) => (
                <span key={st} className="flex items-center gap-1.5 text-xs text-muted">
                  <span className={cn('size-3 rounded', DAY_STYLE[st])} />{humanize(st)}
                </span>
              ))}
            </div>
            <div className="mx-auto max-w-xl">
              <div className="mb-1.5 grid grid-cols-7 gap-1.5 text-center text-[11px] font-medium text-muted">
                {WEEKDAYS.map((d) => <div key={d}>{d}</div>)}
              </div>
              <div className="grid grid-cols-7 gap-1.5">
                {Array.from({ length: lead }, (_, i) => <div key={`pad-${i}`} />)}
                {q.data ? q.data.days.map((d) => <DayCell key={d.date} d={d} />)
                  : Array.from({ length: 30 }, (_, i) => <Skeleton key={i} className="aspect-square rounded-lg" />)}
              </div>
            </div>
          </Card>
        </>
      )}
    </div>
  )
}

function DayCell({ d }: { d: AttendanceDay }) {
  const date = toDate(d.date)!
  const isToday = isoDate(today()) === d.date
  const lines = [
    format(date, 'EEE, dd MMM'),
    d.status === 'NotIn' ? 'Not clocked in' : humanize(d.status),
    d.holidayName,
    d.leaveType && `Leave: ${d.leaveType}`,
    d.clockIn && `In ${fmtTime(d.clockIn)}${d.clockOut ? ` · Out ${fmtTime(d.clockOut)}` : ''}`,
    d.workedMinutes > 0 && `Worked ${minutesToHm(d.workedMinutes)}`,
    d.workMode && d.workedMinutes > 0 && d.workMode,
  ].filter(Boolean) as string[]
  return (
    <div tabIndex={0} aria-label={lines.join(', ')}
      className={cn('group relative grid aspect-square place-items-center rounded-lg text-xs font-medium tabular outline-offset-2 transition-transform hover:z-10 hover:scale-110 focus-visible:z-10 focus-visible:scale-110',
        DAY_STYLE[d.status], isToday && 'ring-2 ring-brand-600 ring-offset-2 ring-offset-surface')}>
      {date.getDate()}
      <div role="tooltip" className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-2 hidden w-max max-w-48 -translate-x-1/2 rounded-lg bg-slate-900 px-2.5 py-1.5 text-left text-[11px] leading-snug font-normal text-white shadow-lg group-hover:block group-focus-visible:block dark:bg-slate-700">
        <div className="font-semibold">{lines[0]}</div>
        {lines.slice(1).map((l) => <div key={l}>{l}</div>)}
      </div>
    </div>
  )
}

// ---------------- Leave ----------------
function LeaveTab({ e }: { e: EmployeeDetail }) {
  const balances = useQuery({
    queryKey: ['leave', 'balances', e.id],
    queryFn: () => api.get<LeaveBalance[]>(`/api/leave/balances${qs({ employeeId: e.id })}`),
  })
  const requests = useQuery({
    queryKey: ['leave', 'requests', e.id],
    queryFn: () => api.get<LeaveRequest[]>(`/api/leave/requests${qs({ employeeId: e.id })}`),
  })
  const takenDays = useMemo(() => (requests.data ?? []).filter((r) => r.status === 'Approved').reduce((sum, r) => sum + r.days, 0), [requests.data])

  return (
    <div className="space-y-6">
      <section>
        <h2 className="mb-3 text-base font-semibold">Balances <span className="text-sm font-normal text-muted">· {today().getFullYear()}</span></h2>
        {balances.isError ? <Card><ErrorState error={balances.error} onRetry={() => balances.refetch()} /></Card>
          : balances.isLoading ? <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-32 rounded-2xl" />)}</div>
          : !balances.data?.length ? <Card><EmptyState icon={<CalendarDays />} title="No leave balances" description="No leave types are allocated for this year." /></Card>
          : (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {balances.data.map((b) => {
                const total = b.allocated + b.carriedForward
                return (
                  <Card key={b.leaveTypeId} className="p-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="size-2.5 shrink-0 rounded-full" style={{ background: b.color }} />
                        <span className="truncate text-sm font-medium">{b.name}</span>
                      </div>
                      <Badge tone={b.isPaid ? 'green' : 'gray'}>{b.isPaid ? 'Paid' : 'Unpaid'}</Badge>
                    </div>
                    <div className="mt-3 flex items-baseline gap-1">
                      <span className="text-2xl font-semibold tracking-tight tabular">{b.unlimited ? '∞' : b.available}</span>
                      {!b.unlimited && <span className="text-sm text-muted tabular">/ {total} days left</span>}
                    </div>
                    {!b.unlimited && <Progress className="mt-3" value={b.used + b.pending} max={total} color={b.color} />}
                    <div className="mt-2 flex justify-between text-xs text-muted tabular">
                      <span>{b.used} used</span>
                      {b.pending > 0 && <span className="text-amber-600 dark:text-amber-400">{b.pending} pending</span>}
                      {b.carriedForward > 0 && <span>+{b.carriedForward} carried</span>}
                    </div>
                  </Card>
                )
              })}
            </div>
          )}
      </section>

      <Card className="overflow-hidden">
        <CardHeader icon={<CalendarDays className="size-4" />} title="Leave history" subtitle={requests.data ? `${requests.data.length} requests this year · ${takenDays} days approved` : undefined} />
        {requests.isError ? <ErrorState error={requests.error} onRetry={() => requests.refetch()} />
          : requests.isLoading ? <div className="space-y-2 p-5">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-10" />)}</div>
          : !requests.data?.length ? <EmptyState icon={<CalendarDays />} title="No leave taken this year" description={`${e.name.split(' ')[0]} hasn't requested any leave yet.`} />
          : (
            <Table>
              <thead>
                <tr><Th>Type</Th><Th>Dates</Th><Th className="text-right">Days</Th><Th>Status</Th><Th className="hidden md:table-cell">Reason</Th><Th className="hidden lg:table-cell">Approver</Th></tr>
              </thead>
              <tbody>
                {requests.data.map((r) => (
                  <tr key={r.id} className="hover:bg-surface-2">
                    <Td>
                      <span className="inline-flex items-center gap-2 whitespace-nowrap">
                        <span className="size-2 rounded-full" style={{ background: r.color }} />{r.leaveType}
                      </span>
                    </Td>
                    <Td className="whitespace-nowrap tabular">
                      {r.fromDate === r.toDate ? fmtDate(r.fromDate) : `${fmtDate(r.fromDate, 'dd MMM')} – ${fmtDate(r.toDate)}`}
                      {r.halfDay !== 'None' && <span className="ml-1.5 text-xs text-muted">({humanize(r.halfDay)})</span>}
                    </Td>
                    <Td className="text-right tabular">{r.days}</Td>
                    <Td><StatusBadge status={r.status} /></Td>
                    <Td className="hidden max-w-64 md:table-cell"><span className="line-clamp-1 text-muted" title={r.reason}>{r.reason}</span></Td>
                    <Td className="hidden whitespace-nowrap text-muted lg:table-cell">
                      {r.approver ?? '—'}
                      {r.approverComment && <div className="max-w-48 truncate text-xs" title={r.approverComment}>“{r.approverComment}”</div>}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
      </Card>
    </div>
  )
}

// ---------------- Bits ----------------
const linkBtn = 'inline-flex h-8 items-center gap-1.5 rounded-xl border border-border bg-surface-2 px-3 text-xs font-medium text-fg transition-colors hover:bg-slate-100 dark:hover:bg-slate-800'
function Detail({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn('min-w-0', className)}>
      <dt className="text-xs font-medium text-muted">{label}</dt>
      <dd className="mt-0.5 truncate text-sm">{children}</dd>
    </div>
  )
}

function QuickInfo({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-surface-2 text-muted [&>svg]:size-4">{icon}</span>
      <div className="min-w-0">
        <div className="text-xs text-muted">{label}</div>
        <div className="flex min-w-0 truncate">{children}</div>
      </div>
    </div>
  )
}

function BackLink() {
  return (
    <Link to="/people" className="inline-flex items-center gap-1.5 text-sm text-muted transition-colors hover:text-fg">
      <ArrowLeft className="size-4" />People
    </Link>
  )
}

function Problem({ icon, title, description }: { icon: ReactNode; title: string; description: string }) {
  return (
    <div className="space-y-6">
      <BackLink />
      <Card>
        <EmptyState icon={icon} title={title} description={description}
          action={<Link to="/people" className={linkBtn}><Users className="size-4" />Back to directory</Link>} />
      </Card>
    </div>
  )
}

function ProfileSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading profile">
      <Skeleton className="h-5 w-20" />
      <Card className="overflow-hidden">
        <Skeleton className="h-28 rounded-none sm:h-36" />
        <div className="px-6 pb-6">
          <div className="-mt-12 flex items-end gap-5">
            <Skeleton className="size-24 rounded-full ring-4 ring-surface sm:size-28" />
            <div className="flex-1 space-y-2 pb-2"><Skeleton className="h-6 w-56" /><Skeleton className="h-4 w-40" /><Skeleton className="h-5 w-32 rounded-full" /></div>
          </div>
          <div className="mt-5 grid gap-3 border-t border-border pt-4 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 4 }, (_, i) => <div key={i} className="flex items-center gap-3"><Skeleton className="size-9 rounded-xl" /><div className="flex-1 space-y-1.5"><Skeleton className="h-3 w-12" /><Skeleton className="h-3.5 w-32" /></div></div>)}
          </div>
        </div>
      </Card>
      <Skeleton className="h-10 w-72" />
      <div className="grid gap-6 lg:grid-cols-3">
        <Skeleton className="h-72 rounded-2xl lg:col-span-2" />
        <Skeleton className="h-72 rounded-2xl" />
      </div>
    </div>
  )
}
