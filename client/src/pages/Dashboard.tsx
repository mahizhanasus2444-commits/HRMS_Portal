import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { differenceInCalendarDays } from 'date-fns'
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'
import {
  ArrowRight, Briefcase, Cake, CalendarCheck, CalendarDays, CheckCircle2, ClipboardCheck, Clock, Coffee,
  Hourglass, LogIn, LogOut, Megaphone, Palmtree, PartyPopper, Pin, Plane, Sparkles, Timer, UserCheck, UserPlus, Users, Wifi,
} from 'lucide-react'
import {
  Avatar, Badge, Button, Card, CardHeader, EmptyState, ErrorState, Progress, Ring, Skeleton, Stat, StatusBadge,
} from '../components/ui'
import { api } from '../lib/api'
import { useAction } from '../lib/queries'
import { useAuth } from '../lib/auth'
import type { AttendanceToday, Dashboard as DashboardData } from '../lib/types'
import { ago, cn, fmtClock, fmtDate, fmtTime, greeting, minutesToHm, plural, toDate } from '../lib/utils'

const BRAND = 'var(--color-brand-500)'
const WEEK_TARGET = 40

// ---------------------------------------------------------------- helpers
function useNow(active: boolean, ms = 1000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    const tick = () => setNow(Date.now())
    const first = setTimeout(tick, 0)
    const t = setInterval(tick, ms)
    return () => { clearTimeout(first); clearInterval(t) }
  }, [active, ms])
  return now
}

function hms(totalSeconds: number) {
  const s = Math.max(0, Math.floor(totalSeconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  return [h, m, s % 60].map((n) => String(n).padStart(2, '0')).join(':')
}

/** "HH:mm" → minutes since midnight */
function clockMinutes(t: string) {
  const [h, m] = t.split(':').map(Number)
  return (h || 0) * 60 + (m || 0)
}

function daysUntil(date: string, today: string) {
  const d = toDate(date)
  const t = toDate(today)
  return d && t ? differenceInCalendarDays(d, t) : 0
}

function relDay(n: number) {
  if (n <= 0) return 'Today'
  if (n === 1) return 'Tomorrow'
  return `in ${n} days`
}

interface TipRow { name: ReactNode; value: ReactNode; color?: string }
function ChartTip({ title, rows }: { title?: ReactNode; rows: TipRow[] }) {
  if (!rows.length) return null
  return (
    <div className="card min-w-36 px-3 py-2 text-xs shadow-lg">
      {title && <div className="mb-1 font-semibold text-fg">{title}</div>}
      {rows.map((r, i) => (
        <div key={i} className="flex items-center justify-between gap-4 py-0.5">
          <span className="flex items-center gap-1.5 text-muted">
            {r.color && <span className="size-2 rounded-full" style={{ background: r.color }} />}
            {r.name}
          </span>
          <span className="font-medium text-fg tabular">{r.value}</span>
        </div>
      ))}
    </div>
  )
}

const axisTick = { fill: 'var(--color-muted)', fontSize: 11 }

// ---------------------------------------------------------------- page
export default function Dashboard() {
  const { user, isTeamLead: isManager } = useAuth()
  const dash = useQuery({ queryKey: ['dashboard'], queryFn: () => api.get<DashboardData>('/api/dashboard'), refetchInterval: 5 * 60_000 })
  // Team insights load in parallel (separate request) so personal widgets never wait for company-wide aggregates.
  const team = useQuery({ queryKey: ['dashboard', 'team'], queryFn: () => api.get<Team>('/api/dashboard/team'), enabled: isManager, refetchInterval: 5 * 60_000 })
  const firstName = user?.name.split(' ')[0] ?? ''

  if (dash.isError) {
    return (
      <Card><ErrorState error={dash.error} onRetry={() => dash.refetch()} /></Card>
    )
  }
  const d = dash.data

  return (
    <div className="space-y-6">
      <Hero dash={d} firstName={firstName} />

      {!d ? <DashboardSkeleton /> : (
        <div className="grid gap-6 xl:grid-cols-3">
          <div className="min-w-0 space-y-6 xl:col-span-2">
            <div className="grid gap-6 lg:grid-cols-5">
              <TodayWidget dash={d} className="lg:col-span-3" />
              <MySnapshot dash={d} className="lg:col-span-2" />
            </div>
            <LeaveBalances dash={d} />
            {isManager && (team.data ? <TeamInsights team={team.data} /> : team.isError ? <Card><ErrorState error={team.error} onRetry={() => team.refetch()} /></Card> : <Skeleton className="h-96 w-full rounded-2xl" />)}
          </div>
          <aside className="min-w-0 space-y-6">
            <OnLeaveToday dash={d} />
            <UpcomingHolidays dash={d} />
            <Celebrations dash={d} />
            <NewJoiners dash={d} />
            <Announcements dash={d} />
          </aside>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- hero banner
function Hero({ dash, firstName }: { dash?: DashboardData; firstName: string }) {
  const now = useNow(true, 1000)
  const me = dash?.me
  const status = me?.clockOut ? 'Day complete' : me?.clockIn ? 'Clocked in' : 'Not clocked in yet'
  const statusDot = me?.clockOut ? 'bg-sky-400' : me?.clockIn ? 'bg-emerald-400 animate-pulse-ring' : 'bg-amber-400'
  const kpis = me ? [
    { label: 'This week', value: `${Math.round(me.weekHours * 10) / 10}h`, sub: `of ${WEEK_TARGET}h target` },
    { label: 'Attendance', value: `${Math.round(me.attendanceRate)}%`, sub: 'this month' },
    { label: 'Open requests', value: String(me.pendingRequests), sub: 'awaiting approval' },
  ] : []
  return (
    <section className="relative overflow-hidden rounded-3xl bg-aurora p-6 text-white shadow-[0_30px_70px_-30px_rgb(60_30_160/0.7)] sm:p-8">
      <div className="pointer-events-none absolute inset-0 bg-grid opacity-50 [mask-image:radial-gradient(ellipse_at_70%_0%,black,transparent_70%)]" />
      <div className="pointer-events-none absolute -top-20 right-10 size-72 animate-float rounded-full bg-fuchsia-500/25 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-24 left-1/3 size-72 animate-float rounded-full bg-cyan-400/20 blur-3xl [animation-delay:-4s]" />

      <div className="relative flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-medium backdrop-blur">
            <span className={cn('size-2 rounded-full', statusDot)} />{status}
          </div>
          <h1 className="mt-4 text-3xl leading-tight font-extrabold tracking-tight sm:text-4xl">
            {greeting()}{firstName && ','} <span className="bg-gradient-to-r from-cyan-200 via-white to-fuchsia-200 bg-clip-text text-transparent">{firstName}</span> <span className="inline-block origin-[70%_70%] animate-[wave_2.2s_ease-in-out_1]">👋</span>
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-white/70">
            <span className="font-display text-base font-semibold text-white tabular">{new Date(now).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
            <span className="size-1 rounded-full bg-white/40" />
            {dash ? fmtDate(dash.today, 'EEEE, d MMMM yyyy') : <Skeleton className="inline-block h-3.5 w-40 align-middle opacity-40" />}
            {dash?.company && <><span className="size-1 rounded-full bg-white/40" /><span>{dash.company}</span></>}
          </div>

          {kpis.length > 0 && (
            <div className="mt-6 grid max-w-xl grid-cols-3 gap-2.5">
              {kpis.map((k) => (
                <div key={k.label} className="rounded-2xl border border-white/10 bg-white/[0.07] px-4 py-3 backdrop-blur-md">
                  <div className="text-[11px] font-medium tracking-wide text-white/60 uppercase">{k.label}</div>
                  <div className="font-display mt-1 text-2xl font-extrabold tracking-tight tabular">{k.value}</div>
                  <div className="text-[11px] text-white/50">{k.sub}</div>
                </div>
              ))}
            </div>
          )}
        </div>
        <QuickActions />
      </div>
    </section>
  )
}

// ---------------------------------------------------------------- quick actions
function QuickActions() {
  const actions = [
    { to: '/leave?apply=1', label: 'Apply leave', icon: <Plane className="size-4" />, tint: 'from-sky-400 to-blue-600' },
    { to: '/permissions?apply=1', label: 'Request permission', icon: <Hourglass className="size-4" />, tint: 'from-amber-400 to-orange-500' },
    { to: '/timesheet', label: 'Fill timesheet', icon: <ClipboardCheck className="size-4" />, tint: 'from-emerald-400 to-teal-600' },
  ]
  return (
    <div className="grid shrink-0 gap-2 sm:grid-cols-3 lg:grid-cols-1 lg:w-60">
      {actions.map((a) => (
        <Link key={a.to} to={a.to}
          className="group flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.08] p-2.5 pr-3 text-sm font-semibold text-white backdrop-blur-md transition-all hover:-translate-y-0.5 hover:border-white/25 hover:bg-white/[0.14] active:scale-[0.98]">
          <span className={cn('grid size-8 place-items-center rounded-xl bg-gradient-to-br shadow-lg ring-1 ring-white/25 ring-inset', a.tint)}>{a.icon}</span>
          <span className="flex-1">{a.label}</span>
          <ArrowRight className="size-4 text-white/50 transition-transform group-hover:translate-x-0.5 group-hover:text-white" />
        </Link>
      ))}
    </div>
  )
}
// ---------------------------------------------------------------- today / clock widget
function TodayWidget({ dash, className }: { dash: DashboardData; className?: string }) {
  const today = useQuery({ queryKey: ['attendance', 'today'], queryFn: () => api.get<AttendanceToday>('/api/attendance/today') })
  const t = today.data
  const clockIn = t?.clockIn ?? dash.me.clockIn
  const clockOut = t?.clockOut ?? dash.me.clockOut
  const status = t?.status ?? dash.me.status
  const running = !!clockIn && !clockOut
  const now = useNow(running)

  const inAt = toDate(clockIn)?.getTime() ?? 0
  const outAt = toDate(clockOut)?.getTime() ?? 0
  const seconds = clockIn ? ((clockOut ? outAt : now) - inAt) / 1000 : 0

  const shiftMinutes = t ? Math.max(60, clockMinutes(t.shiftEnd) - clockMinutes(t.shiftStart)) : 9 * 60
  const pct = Math.min(100, (seconds / 60 / shiftMinutes) * 100)

  const invalidate = [['dashboard'], ['attendance']]
  const clockInM = useAction(() => api.post('/api/attendance/clock-in', {}), { success: 'Clocked in — have a great day!', invalidate })
  const clockOutM = useAction(() => api.post('/api/attendance/clock-out', {}), { success: 'Clocked out — see you tomorrow!', invalidate })

  let notice: ReactNode = null
  if (t && !clockIn) {
    if (t.onLeave) notice = <><Palmtree className="size-4" /> You're on {t.onLeave} today — enjoy your time off.</>
    else if (t.holidayName) notice = <><PartyPopper className="size-4" /> Today is a holiday: {t.holidayName}.</>
    else if (!t.isWorkingDay) notice = <><Coffee className="size-4" /> It's a weekend — no shift scheduled.</>
  }

  return (
    <Card className={cn('relative overflow-hidden', className)}>
      <div aria-hidden className="pointer-events-none absolute -top-24 -right-20 size-64 rounded-full bg-brand-500/10 blur-3xl" />
      <div className="relative flex h-full flex-col p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="grid size-9 place-items-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300"><Clock className="size-4.5" /></div>
            <div>
              <h2 className="text-[15px] font-semibold">Today</h2>
              <div className="text-xs text-muted">
                {t ? <>Shift {fmtClock(t.shiftStart)} – {fmtClock(t.shiftEnd)}</> : <Skeleton className="mt-1 h-3 w-28" />}
              </div>
            </div>
          </div>
          {status ? <StatusBadge status={status} /> : t && t.isWorkingDay && !t.onLeave ? <StatusBadge status="NotIn" /> : null}
        </div>

        <div className="mt-5 flex flex-1 flex-col items-start gap-5 sm:flex-row sm:items-center">
          <Ring value={pct} size={128} stroke={10} color={clockOut ? '#10b981' : BRAND}>
            <div>
              <div className={cn('text-xl font-semibold tracking-tight tabular', running && 'text-brand-700 dark:text-brand-300')} aria-live="off">{hms(seconds)}</div>
              <div className="text-[11px] text-muted">{clockOut ? 'worked' : running ? 'working' : 'not started'}</div>
            </div>
          </Ring>

          <div className="w-full min-w-0 flex-1 space-y-3">
            <dl className="grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-border bg-surface-2 px-3 py-2">
                <dt className="flex items-center gap-1.5 text-[11px] font-medium text-muted"><LogIn className="size-3.5" /> Clock in</dt>
                <dd className="mt-0.5 text-sm font-semibold tabular">{clockIn ? fmtTime(clockIn) : '—'}</dd>
              </div>
              <div className="rounded-xl border border-border bg-surface-2 px-3 py-2">
                <dt className="flex items-center gap-1.5 text-[11px] font-medium text-muted"><LogOut className="size-3.5" /> Clock out</dt>
                <dd className="mt-0.5 text-sm font-semibold tabular">{clockOut ? fmtTime(clockOut) : '—'}</dd>
              </div>
            </dl>

            {notice && <p className="flex items-center gap-2 rounded-xl bg-brand-50 px-3 py-2 text-xs text-brand-800 dark:bg-brand-500/10 dark:text-brand-200">{notice}</p>}

            {clockOut ? (
              <p className="flex items-center gap-2 text-sm text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="size-4" /> Day complete · <span className="tabular">{minutesToHm(seconds / 60)}</span> logged
              </p>
            ) : running ? (
              <Button variant="danger" size="lg" className="w-full" icon={<LogOut className="size-4" />} loading={clockOutM.isPending} onClick={() => clockOutM.mutate()}>
                Clock out
              </Button>
            ) : (
              <Button size="lg" className="w-full" icon={<LogIn className="size-4" />} loading={clockInM.isPending} disabled={!t && today.isLoading} onClick={() => clockInM.mutate()}>
                Clock in
              </Button>
            )}
          </div>
        </div>
      </div>
    </Card>
  )
}

// ---------------------------------------------------------------- personal snapshot
function MySnapshot({ dash, className }: { dash: DashboardData; className?: string }) {
  const me = dash.me
  const permPct = me.permissionLimitMinutes > 0 ? me.permissionUsedMinutes / me.permissionLimitMinutes : 0
  const rateColor = me.attendanceRate >= 90 ? '#10b981' : me.attendanceRate >= 75 ? '#f59e0b' : '#f43f5e'
  return (
    <Card className={cn('flex flex-col', className)}>
      <CardHeader title="My snapshot" subtitle="This week & month" icon={<Sparkles className="size-4" />} />
      <div className="flex flex-1 flex-col gap-4 px-5 pb-5">
        <Link to="/timesheet" className="group rounded-xl border border-border p-3 transition-colors hover:border-brand-300">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-medium text-muted"><Briefcase className="size-3.5" /> Timesheet this week</span>
            <StatusBadge status={me.timesheetStatus} />
          </div>
          <div className="mt-1.5 flex items-baseline gap-1">
            <span className="text-xl font-semibold tabular">{Number(me.weekHours).toFixed(1).replace(/\.0$/, '')}</span>
            <span className="text-xs text-muted tabular">/ {WEEK_TARGET} h</span>
          </div>
          <Progress className="mt-2" value={me.weekHours} max={WEEK_TARGET} color={me.weekHours >= WEEK_TARGET ? '#10b981' : undefined} />
        </Link>

        <div className="grid grid-cols-2 gap-3">
          <Link to="/permissions" className="flex flex-col items-center gap-2 rounded-xl border border-border p-3 text-center transition-colors hover:border-brand-300">
            <Ring value={me.permissionUsedMinutes} max={me.permissionLimitMinutes || 1} size={68} stroke={7} color={permPct >= 1 ? '#f43f5e' : permPct >= 0.75 ? '#f59e0b' : BRAND}>
              <span className="text-xs font-semibold tabular">{Math.round(permPct * 100)}%</span>
            </Ring>
            <div>
              <div className="text-xs font-medium">Permission</div>
              <div className="text-[11px] text-muted tabular">{minutesToHm(me.permissionUsedMinutes)} of {minutesToHm(me.permissionLimitMinutes)}</div>
            </div>
          </Link>
          <Link to="/attendance" className="flex flex-col items-center gap-2 rounded-xl border border-border p-3 text-center transition-colors hover:border-brand-300">
            <Ring value={me.attendanceRate} size={68} stroke={7} color={rateColor}>
              <span className="text-xs font-semibold tabular">{Math.round(me.attendanceRate)}%</span>
            </Ring>
            <div>
              <div className="text-xs font-medium">Attendance</div>
              <div className="text-[11px] text-muted">this month</div>
            </div>
          </Link>
        </div>

        {me.pendingRequests > 0 && (
          <Link to="/leave" className="flex items-center justify-between rounded-xl bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800 transition-colors hover:bg-amber-100 dark:bg-amber-500/10 dark:text-amber-200 dark:hover:bg-amber-500/15">
            <span className="flex items-center gap-1.5"><Hourglass className="size-3.5" /> {plural(me.pendingRequests, 'request')} awaiting approval</span>
            <ArrowRight className="size-3.5" />
          </Link>
        )}
      </div>
    </Card>
  )
}

// ---------------------------------------------------------------- leave balances
function LeaveBalances({ dash }: { dash: DashboardData }) {
  const balances = dash.me.balances
  return (
    <Card>
      <CardHeader title="My leave balance" subtitle={`${dash.today.slice(0, 4)} allocation`} icon={<Palmtree className="size-4" />}
        action={<Link to="/leave" className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:underline dark:text-brand-300">View all <ArrowRight className="size-3" /></Link>} />
      {balances.length === 0 ? (
        <EmptyState icon={<Palmtree />} title="No leave balances yet" description="Your leave allocation will appear here once HR sets it up." className="py-8" />
      ) : (
        <div className="grid gap-3 px-5 pb-5 sm:grid-cols-2 lg:grid-cols-3">
          {balances.map((b) => (
            <div key={b.code} className="rounded-xl border border-border p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-2 text-sm font-medium">
                  <span className="size-2.5 shrink-0 rounded-full" style={{ background: b.color }} />
                  <span className="truncate">{b.name}</span>
                </span>
                <span className="text-[11px] font-medium text-muted">{b.code}</span>
              </div>
              <div className="mt-2 flex items-baseline gap-1">
                <span className="text-2xl font-semibold tracking-tight tabular">{b.available}</span>
                <span className="text-xs text-muted tabular">/ {b.total} days left</span>
              </div>
              <Progress className="mt-2" value={b.available} max={b.total} color={b.color} />
              <div className="mt-2 flex gap-3 text-[11px] text-muted tabular">
                <span>Used {b.used}</span>
                {b.pending > 0 && <span className="text-amber-600 dark:text-amber-300">Pending {b.pending}</span>}
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}

// ---------------------------------------------------------------- team / company insights
type Team = NonNullable<DashboardData['team']>

function TeamInsights({ team }: { team: Team }) {
  const navigate = useNavigate()
  const trend = useMemo(() => team.attendanceTrend.map((t) => ({ ...t, label: fmtDate(t.date, 'dd MMM') })), [team.attendanceTrend])
  const deptHeight = Math.max(160, team.headcountByDepartment.length * 34 + 24)
  const leaveTotal = team.leaveByType.reduce((s, l) => s + l.days, 0)

  return (
    <section aria-labelledby="team-insights" className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 id="team-insights" className="text-base font-semibold">{team.scope} at a glance</h2>
        <Link to="/attendance/team" className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:underline dark:text-brand-300">Live board <ArrowRight className="size-3" /></Link>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Stat label="Headcount" value={team.headcount} icon={<Users />} tone="brand" />
        <Stat label="Present today" value={team.presentToday} icon={<UserCheck />} tone="green"
          hint={team.headcount ? `${Math.round((team.presentToday / team.headcount) * 100)}% · ${team.notInYet} not in yet` : undefined} />
        <Stat label="On leave" value={team.onLeaveToday} icon={<Palmtree />} tone="blue" />
        <Stat label="Late" value={team.lateToday} icon={<Timer />} tone="amber" />
        <Stat label="Remote" value={team.remoteToday} icon={<Wifi />} tone="violet" />
        <Stat label="Pending approvals" value={team.pending.total} icon={<ClipboardCheck />} tone={team.pending.total ? 'red' : 'green'}
          hint={`${team.pending.leave} leave · ${team.pending.permissions} perm · ${team.pending.timesheets} ts`} onClick={() => navigate('/approvals')} />
      </div>

      <Card>
        <CardHeader title="Attendance trend" subtitle="Daily attendance rate · last 14 working days" icon={<CalendarCheck className="size-4" />} />
        <div className="h-64 px-2 pb-4">
          {trend.length === 0 ? (
            <EmptyState icon={<CalendarCheck />} title="No attendance data yet" description="The trend appears once people start clocking in." className="py-8" />
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={trend} margin={{ top: 8, right: 16, left: -8, bottom: 0 }}>
                <defs>
                  <linearGradient id="dash-rate" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={BRAND} stopOpacity={0.28} />
                    <stop offset="100%" stopColor={BRAND} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 3" />
                <XAxis dataKey="label" tick={axisTick} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={16} />
                <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tick={axisTick} tickLine={false} axisLine={false} tickFormatter={(v: number) => `${v}%`} width={44} />
                <Tooltip cursor={{ stroke: 'var(--color-muted)', strokeDasharray: '3 3' }}
                  content={(p) => {
                    const row = p.active ? (p.payload?.[0]?.payload as (typeof trend)[number] | undefined) : undefined
                    return row ? (
                      <ChartTip title={fmtDate(row.date, 'EEE, dd MMM')} rows={[
                        { name: 'Attendance', value: `${row.rate}%`, color: BRAND },
                        { name: 'Present', value: row.present },
                        { name: 'Late', value: row.late },
                        { name: 'Remote', value: row.remote },
                      ]} />
                    ) : null
                  }} />
                <Area type="monotone" dataKey="rate" stroke={BRAND} strokeWidth={2} fill="url(#dash-rate)"
                  dot={false} activeDot={{ r: 5, strokeWidth: 2, stroke: 'var(--color-surface)' }} />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Headcount by department" subtitle={plural(team.headcount, 'person', 'people')} icon={<Users className="size-4" />} />
          <div className="px-2 pb-4" style={{ height: team.headcountByDepartment.length ? deptHeight : undefined }}>
            {team.headcountByDepartment.length === 0 ? (
              <EmptyState title="No departments" className="py-8" />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={team.headcountByDepartment} layout="vertical" margin={{ top: 0, right: 28, left: 0, bottom: 0 }} barCategoryGap={8}>
                  <CartesianGrid horizontal={false} stroke="var(--color-border)" strokeDasharray="3 3" />
                  <XAxis type="number" allowDecimals={false} tick={axisTick} tickLine={false} axisLine={false} />
                  <YAxis type="category" dataKey="department" width={110} tick={axisTick} tickLine={false} axisLine={false} />
                  <Tooltip cursor={{ fill: 'var(--color-surface-2)' }}
                    content={(p) => {
                      const row = p.active ? (p.payload?.[0]?.payload as Team['headcountByDepartment'][number] | undefined) : undefined
                      return row ? <ChartTip title={row.department} rows={[{ name: 'Headcount', value: row.count, color: BRAND }]} /> : null
                    }} />
                  <Bar dataKey="count" fill={BRAND} radius={[0, 4, 4, 0]} maxBarSize={20}
                    label={{ position: 'right', fill: 'var(--color-muted)', fontSize: 11 }} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>

        <Card>
          <CardHeader title="Leave by type" subtitle={`Approved days this year · ${leaveTotal}`} icon={<CalendarDays className="size-4" />} />
          {team.leaveByType.length === 0 || leaveTotal === 0 ? (
            <EmptyState icon={<Palmtree />} title="No leave taken yet" description="Approved leave this year shows up here." className="py-8" />
          ) : (
            <div className="flex flex-col items-center gap-4 px-5 pb-5 sm:flex-row">
              <div className="relative size-44 shrink-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Tooltip content={(p) => {
                      const row = p.active ? (p.payload?.[0]?.payload as Team['leaveByType'][number] | undefined) : undefined
                      return row ? <ChartTip rows={[{ name: row.name, value: `${row.days} d · ${Math.round((row.days / leaveTotal) * 100)}%`, color: row.color }]} /> : null
                    }} />
                    <Pie data={team.leaveByType} dataKey="days" nameKey="name" innerRadius="64%" outerRadius="100%" paddingAngle={2}
                      stroke="var(--color-surface)" strokeWidth={2} isAnimationActive>
                      {team.leaveByType.map((l) => <Cell key={l.name} fill={l.color} />)}
                    </Pie>
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
                  <div><div className="text-xl font-semibold tabular">{leaveTotal}</div><div className="text-[11px] text-muted">days</div></div>
                </div>
              </div>
              <ul className="w-full min-w-0 space-y-2">
                {[...team.leaveByType].sort((a, b) => b.days - a.days).map((l) => (
                  <li key={l.name} className="flex items-center justify-between gap-2 text-sm">
                    <span className="flex min-w-0 items-center gap-2"><span className="size-2.5 shrink-0 rounded-full" style={{ background: l.color }} /><span className="truncate">{l.name}</span></span>
                    <span className="text-muted tabular">{l.days} d</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
      </div>
    </section>
  )
}

// ---------------------------------------------------------------- side widgets
function SideCard({ title, icon, count, children, action }: { title: string; icon: ReactNode; count?: number; children: ReactNode; action?: ReactNode }) {
  return (
    <Card>
      <CardHeader title={<span className="flex items-center gap-2">{title}{count !== undefined && count > 0 && <Badge tone="brand" className="tabular">{count}</Badge>}</span>} icon={icon} action={action} />
      <div className="px-5 pb-5">{children}</div>
    </Card>
  )
}

function OnLeaveToday({ dash }: { dash: DashboardData }) {
  const list = dash.onLeaveToday
  return (
    <SideCard title="Who's on leave today" icon={<Palmtree className="size-4" />} count={list.length}>
      {list.length === 0 ? (
        <p className="flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2.5 text-sm text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200">
          <UserCheck className="size-4" /> Everyone's in today.
        </p>
      ) : (
        <ul className="-mx-2 max-h-72 space-y-0.5 overflow-y-auto">
          {list.map((l) => (
            <li key={`${l.employeeId}-${l.leaveType}`}>
              <Link to={`/people/${l.employeeId}`} className="flex items-center gap-3 rounded-xl px-2 py-1.5 transition-colors hover:bg-surface-2">
                <Avatar id={l.employeeId} name={l.name} size="sm" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{l.name}</div>
                  <div className="truncate text-xs text-muted">
                    {l.leaveType}{l.halfDay !== 'None' ? ` · ${l.halfDay === 'FirstHalf' ? 'First half' : 'Second half'}` : ''}
                  </div>
                </div>
                <span className="shrink-0 text-[11px] text-muted">{l.toDate === dash.today ? 'Back tomorrow' : `Till ${fmtDate(l.toDate, 'dd MMM')}`}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </SideCard>
  )
}

function UpcomingHolidays({ dash }: { dash: DashboardData }) {
  return (
    <SideCard title="Upcoming holidays" icon={<PartyPopper className="size-4" />}>
      {dash.holidays.length === 0 ? (
        <p className="text-sm text-muted">No upcoming holidays on the calendar.</p>
      ) : (
        <ul className="space-y-2.5">
          {dash.holidays.map((h) => {
            const n = daysUntil(h.date, dash.today)
            return (
              <li key={h.id} className="flex items-center gap-3">
                <div className="grid w-11 shrink-0 overflow-hidden rounded-xl border border-border text-center">
                  <span className="bg-brand-600 py-0.5 text-[10px] font-semibold text-white uppercase">{fmtDate(h.date, 'MMM')}</span>
                  <span className="py-0.5 text-base font-semibold tabular">{fmtDate(h.date, 'd')}</span>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{h.name}</div>
                  <div className="text-xs text-muted">{fmtDate(h.date, 'EEEE')} · {relDay(n)}</div>
                </div>
                {h.isOptional && <Badge tone="gray">Optional</Badge>}
              </li>
            )
          })}
        </ul>
      )}
    </SideCard>
  )
}

function Celebrations({ dash }: { dash: DashboardData }) {
  const items = useMemo(() => [
    ...dash.birthdays.map((b) => ({ key: `b-${b.id}`, id: b.id, name: b.name, date: b.date, kind: 'birthday' as const, label: 'Birthday', years: 0 })),
    ...dash.anniversaries.map((a) => ({ key: `a-${a.id}`, id: a.id, name: a.name, date: a.date, kind: 'anniversary' as const, label: `${plural(a.years, 'year')} at work`, years: a.years })),
  ].sort((x, y) => x.date.localeCompare(y.date) || x.name.localeCompare(y.name)), [dash.birthdays, dash.anniversaries])

  return (
    <SideCard title="Celebrations" icon={<Cake className="size-4" />} count={items.length}>
      {items.length === 0 ? (
        <p className="text-sm text-muted">No birthdays or work anniversaries in the next 30 days.</p>
      ) : (
        <ul className="-mx-2 max-h-80 space-y-0.5 overflow-y-auto">
          {items.map((c) => {
            const isToday = c.date === dash.today
            return (
              <li key={c.key}>
                <Link to={`/people/${c.id}`}
                  className={cn('flex items-center gap-3 rounded-xl px-2 py-1.5 transition-colors hover:bg-surface-2',
                    isToday && 'bg-linear-to-r from-amber-50 to-pink-50 ring-1 ring-amber-200 hover:from-amber-100 dark:from-amber-500/10 dark:to-pink-500/10 dark:ring-amber-500/20')}>
                  <div className="relative">
                    <Avatar id={c.id} name={c.name} size="sm" />
                    <span className={cn('absolute -right-1 -bottom-1 grid size-4 place-items-center rounded-full ring-2 ring-surface',
                      c.kind === 'birthday' ? 'bg-pink-500 text-white' : 'bg-amber-500 text-white')}>
                      {c.kind === 'birthday' ? <Cake className="size-2.5" /> : <Sparkles className="size-2.5" />}
                    </span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{c.name}</div>
                    <div className="truncate text-xs text-muted">{c.label}</div>
                  </div>
                  {isToday
                    ? <Badge tone="amber" className="font-semibold">Today!</Badge>
                    : <span className="shrink-0 text-[11px] text-muted">{fmtDate(c.date, 'dd MMM')}</span>}
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </SideCard>
  )
}

function NewJoiners({ dash }: { dash: DashboardData }) {
  if (dash.newJoiners.length === 0) return null
  return (
    <SideCard title="New joiners" icon={<UserPlus className="size-4" />} count={dash.newJoiners.length}>
      <ul className="-mx-2 space-y-0.5">
        {dash.newJoiners.map((j) => (
          <li key={j.id}>
            <Link to={`/people/${j.id}`} className="flex items-center gap-3 rounded-xl px-2 py-1.5 transition-colors hover:bg-surface-2">
              <Avatar id={j.id} name={j.name} size="sm" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{j.name}</div>
                <div className="truncate text-xs text-muted">{j.designation} · {j.department}</div>
              </div>
              <span className="shrink-0 text-[11px] text-muted">{j.dateOfJoining === dash.today ? 'Today' : fmtDate(j.dateOfJoining, 'dd MMM')}</span>
            </Link>
          </li>
        ))}
      </ul>
    </SideCard>
  )
}

function Announcements({ dash }: { dash: DashboardData }) {
  const [open, setOpen] = useState<number | null>(null)
  const list = useMemo(() => [...dash.announcements].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.createdAt.localeCompare(a.createdAt)), [dash.announcements])
  return (
    <SideCard title="Announcements" icon={<Megaphone className="size-4" />}>
      {list.length === 0 ? (
        <p className="text-sm text-muted">No announcements right now.</p>
      ) : (
        <ul className="space-y-3">
          {list.map((a) => {
            const expanded = open === a.id
            const long = a.body.length > 140
            return (
              <li key={a.id} className={cn('rounded-xl border p-3', a.pinned ? 'border-brand-200 bg-brand-50/50 dark:border-brand-500/20 dark:bg-brand-500/5' : 'border-border')}>
                <div className="flex items-start justify-between gap-2">
                  <h4 className="text-sm leading-snug font-semibold">{a.title}</h4>
                  {a.pinned && <Pin className="mt-0.5 size-3.5 shrink-0 rotate-45 text-brand-600 dark:text-brand-300" aria-label="Pinned" />}
                </div>
                <p className={cn('mt-1 text-xs leading-relaxed whitespace-pre-line text-muted', !expanded && 'line-clamp-3')}>{a.body}</p>
                {long && (
                  <button type="button" onClick={() => setOpen(expanded ? null : a.id)} aria-expanded={expanded}
                    className="mt-1 cursor-pointer text-xs font-medium text-brand-600 hover:underline dark:text-brand-300">
                    {expanded ? 'Show less' : 'Read more'}
                  </button>
                )}
                <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted">
                  <Badge tone="gray">{a.category}</Badge>
                  <span>{a.author}</span>·<span>{ago(a.createdAt)}</span>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </SideCard>
  )
}

// ---------------------------------------------------------------- skeleton
function DashboardSkeleton() {
  return (
    <div className="grid gap-6 xl:grid-cols-3" aria-busy="true" aria-label="Loading dashboard">
      <div className="space-y-6 xl:col-span-2">
        <div className="grid gap-6 lg:grid-cols-5">
          <Card className="p-5 lg:col-span-3">
            <Skeleton className="h-5 w-32" />
            <div className="mt-6 flex items-center gap-5">
              <Skeleton className="size-32 rounded-full" />
              <div className="flex-1 space-y-3"><Skeleton className="h-14 w-full" /><Skeleton className="h-11 w-full" /></div>
            </div>
          </Card>
          <Card className="space-y-4 p-5 lg:col-span-2">
            <Skeleton className="h-5 w-28" /><Skeleton className="h-20 w-full" />
            <div className="grid grid-cols-2 gap-3"><Skeleton className="h-28" /><Skeleton className="h-28" /></div>
          </Card>
        </div>
        <Card className="p-5">
          <Skeleton className="h-5 w-40" />
          <div className="mt-4 grid gap-3 sm:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-28" />)}</div>
        </Card>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-20 rounded-2xl" />)}</div>
        <Skeleton className="h-72 rounded-2xl" />
      </div>
      <div className="space-y-6">
        {[0, 1, 2].map((i) => (
          <Card key={i} className="space-y-3 p-5">
            <Skeleton className="h-5 w-36" />
            {[0, 1, 2].map((j) => <div key={j} className="flex items-center gap-3"><Skeleton className="size-8 rounded-full" /><div className="flex-1 space-y-1.5"><Skeleton className="h-3 w-3/4" /><Skeleton className="h-3 w-1/2" /></div></div>)}
          </Card>
        ))}
      </div>
    </div>
  )
}

