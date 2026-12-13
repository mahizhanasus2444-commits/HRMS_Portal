import { useEffect, useState, type ReactNode } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { addMinutes, addMonths, format, getDay } from 'date-fns'
import {
  CalendarDays, CalendarOff, CheckCircle2, ChevronLeft, ChevronRight, Clock, Coffee, Building2, Home, List, LogIn, LogOut,
  Palmtree, PartyPopper, Sun, Timer, TrendingUp, UserX, AlarmClock, Hourglass,
} from 'lucide-react'
import {
  Badge, Button, Card, EmptyState, ErrorState, Input, Modal, PageHeader, Progress, Segmented, Skeleton, Stat,
  StatusBadge, Table, Td, Th,
} from '../components/ui'
import { api, qs } from '../lib/api'
import { useAction } from '../lib/queries'
import type { AttendanceDay, AttendanceMonth, AttendanceToday, DayStatus } from '../lib/types'
import { cn, fmtDate, fmtTime, isoDate, minutesToHm, toDate } from '../lib/utils'

// ---------------------------------------------------------------- helpers

const HALF_DAY_MINUTES = 240

/** Status → calendar colors (cell background, accent dot, text). */
const STATUS_STYLE: Record<DayStatus, { cell: string; dot: string; label: string }> = {
  Present: { cell: 'bg-emerald-50/70 dark:bg-emerald-500/[0.07]', dot: 'bg-emerald-500', label: 'Present' },
  Late: { cell: 'bg-amber-50/70 dark:bg-amber-500/[0.07]', dot: 'bg-amber-500', label: 'Late' },
  HalfDay: { cell: 'bg-violet-50/70 dark:bg-violet-500/[0.08]', dot: 'bg-violet-500', label: 'Half day' },
  Absent: { cell: 'bg-rose-50/70 dark:bg-rose-500/[0.07]', dot: 'bg-rose-500', label: 'Absent' },
  OnLeave: { cell: 'bg-sky-50/70 dark:bg-sky-500/[0.07]', dot: 'bg-sky-500', label: 'On leave' },
  Holiday: { cell: 'bg-brand-50/70 dark:bg-brand-500/[0.08]', dot: 'bg-brand-500', label: 'Holiday' },
  Weekend: { cell: 'bg-slate-50 dark:bg-slate-800/30', dot: 'bg-slate-300 dark:bg-slate-600', label: 'Weekend' },
  Upcoming: { cell: '', dot: 'bg-transparent', label: 'Upcoming' },
  NotIn: { cell: '', dot: 'bg-slate-300', label: 'Not in' },
}
const LEGEND: DayStatus[] = ['Present', 'Late', 'HalfDay', 'Absent', 'OnLeave', 'Holiday', 'Weekend']
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), intervalMs)
    return () => clearInterval(t)
  }, [intervalMs])
  return now
}

const hmToMinutes = (t: string) => {
  const [h, m] = t.split(':').map(Number)
  return (h || 0) * 60 + (m || 0)
}
const fmtHm = (t: string) => {
  const [h, m] = t.split(':').map(Number)
  return format(new Date(2000, 0, 1, h || 0, m || 0), 'h:mm a')
}
const pad = (n: number) => String(n).padStart(2, '0')
const fmtElapsed = (secs: number) => {
  const s = Math.max(0, Math.floor(secs))
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`
}
const hoursLabel = (mins: number) => (mins > 0 ? minutesToHm(mins) : '—')

// ---------------------------------------------------------------- clock-in card

function ClockCard() {
  const now = useNow(1000)
  const { data: t, isPending, error, refetch } = useQuery({
    queryKey: ['attendance', 'today'],
    queryFn: () => api.get<AttendanceToday>('/api/attendance/today'),
    refetchInterval: 5 * 60_000,
  })
  const [mode, setMode] = useState<'Office' | 'Remote'>('Office')
  const [notes, setNotes] = useState('')
  const [override, setOverride] = useState(false)
  const [confirmOut, setConfirmOut] = useState(false)

  const invalidate = [['attendance'], ['dashboard']]
  const clockIn = useAction(
    () => api.post<{ clockIn: string; status: string }>('/api/attendance/clock-in', { workMode: mode, notes: notes.trim() || null }),
    {
      invalidate,
      success: (r) => (r.status === 'Late' ? `Clocked in at ${fmtTime(r.clockIn)} — marked late today` : `Clocked in at ${fmtTime(r.clockIn)}. Have a great day!`),
      onSuccess: () => setNotes(''),
    },
  )
  const clockOut = useAction(
    () => api.post<{ clockOut: string; workedMinutes: number; status: string }>('/api/attendance/clock-out', { notes: notes.trim() || null }),
    {
      invalidate,
      success: (r) => `Clocked out at ${fmtTime(r.clockOut)} · ${minutesToHm(r.workedMinutes)} worked`,
      onSuccess: () => { setNotes(''); setConfirmOut(false) },
    },
  )

  if (isPending) {
    return (
      <Card className="p-6">
        <div className="grid gap-6 md:grid-cols-[1fr_auto]">
          <div className="space-y-3"><Skeleton className="h-4 w-40" /><Skeleton className="h-12 w-64" /><Skeleton className="h-4 w-52" /><Skeleton className="mt-6 h-2 w-full" /></div>
          <div className="space-y-3"><Skeleton className="h-9 w-48" /><Skeleton className="h-11 w-48" /></div>
        </div>
      </Card>
    )
  }
  if (error || !t) return <Card><ErrorState error={error} onRetry={() => refetch()} /></Card>

  const shiftMinutes = Math.max(60, hmToMinutes(t.shiftEnd) - hmToMinutes(t.shiftStart))
  const inAt = toDate(t.clockIn)
  const outAt = toDate(t.clockOut)
  const running = !!inAt && !outAt
  const workedSecs = running && inAt ? (now.getTime() - inAt.getTime()) / 1000 : t.workedMinutes * 60
  const workedMins = workedSecs / 60
  const pct = Math.min(100, Math.round((workedMins / shiftMinutes) * 100))
  const expectedOut = inAt ? addMinutes(inAt, shiftMinutes) : null
  const remaining = Math.max(0, shiftMinutes - workedMins)

  const offDay = !t.isWorkingDay || !!t.onLeave
  const blockedByOffDay = offDay && !inAt && !override

  let banner: ReactNode = null
  if (t.onLeave) banner = <OffDayNote icon={<Palmtree />} tone="sky" title={`You're on ${t.onLeave} today`} text="Enjoy your time off — no need to clock in." />
  else if (t.holidayName) banner = <OffDayNote icon={<PartyPopper />} tone="brand" title={`Happy ${t.holidayName}!`} text="It's a company holiday. Relax and recharge." />
  else if (!t.isWorkingDay) banner = <OffDayNote icon={<Coffee />} tone="slate" title="It's the weekend" text="No clock-in needed today. See you on Monday!" />

  const statusLabel = outAt ? 'Done for the day' : inAt ? 'Clocked in' : offDay ? 'Day off' : 'Not clocked in yet'

  return (
    <Card className="relative overflow-hidden">
      <div aria-hidden className="pointer-events-none absolute -top-24 -right-24 size-72 rounded-full bg-brand-500/10 blur-3xl" />
      <div className="relative grid gap-6 p-5 sm:p-6 lg:grid-cols-[1fr_minmax(260px,320px)]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
            <CalendarDays className="size-4" />
            <span>{format(now, 'EEEE, d MMMM yyyy')}</span>
            <span aria-hidden>·</span>
            <span>Shift {fmtHm(t.shiftStart)} – {fmtHm(t.shiftEnd)}</span>
          </div>
          <div className="mt-2 flex items-baseline gap-2" aria-live="off">
            <time className="text-4xl font-semibold tracking-tight tabular sm:text-5xl" dateTime={now.toISOString()}>{format(now, 'hh:mm')}</time>
            <span className="text-xl font-medium text-muted tabular">{format(now, 'ss')}</span>
            <span className="text-lg font-medium text-muted">{format(now, 'a')}</span>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Badge tone={outAt ? 'gray' : inAt ? 'green' : offDay ? 'brand' : 'amber'} dot>
              {running && <span className="sr-only">Live: </span>}{statusLabel}
            </Badge>
            {t.status && <StatusBadge status={t.status} />}
            {t.workMode && <StatusBadge status={t.workMode} />}
          </div>

          {banner && <div className="mt-4">{banner}</div>}

          {inAt && (
            <div className="mt-5">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <MiniFact icon={<LogIn />} label="Clocked in" value={fmtTime(inAt)} />
                <MiniFact icon={<LogOut />} label={outAt ? 'Clocked out' : 'Expected out'} value={fmtTime(outAt ?? expectedOut)} />
                <MiniFact icon={<Timer />} label="Worked" value={
                  <span className={cn(running && 'text-emerald-600 dark:text-emerald-400')}>{fmtElapsed(workedSecs)}</span>} />
                <MiniFact icon={<Hourglass />} label={remaining > 0 ? 'Remaining' : 'Overtime'} value={
                  remaining > 0 ? minutesToHm(remaining) : minutesToHm(workedMins - shiftMinutes)} />
              </div>
              <div className="mt-4">
                <div className="mb-1.5 flex items-center justify-between text-xs text-muted">
                  <span>Progress toward {minutesToHm(shiftMinutes)} shift</span>
                  <span className="font-medium text-fg tabular">{pct}%</span>
                </div>
                <Progress value={workedMins} max={shiftMinutes}
                  color={pct >= 100 ? 'var(--color-emerald-500)' : workedMins < HALF_DAY_MINUTES ? 'var(--color-amber-500)' : undefined} />
              </div>
            </div>
          )}
        </div>

        {/* Action panel */}
        <div className="flex flex-col justify-center gap-3 rounded-2xl border border-border bg-surface-2/60 p-4">
          {!inAt && blockedByOffDay && (
            <div className="space-y-3 text-center">
              <div className="mx-auto grid size-12 place-items-center rounded-2xl bg-surface text-muted shadow-sm"><CalendarOff className="size-5" /></div>
              <p className="text-sm text-muted">Working today anyway?</p>
              <Button variant="secondary" className="w-full" onClick={() => setOverride(true)}>Clock in anyway</Button>
            </div>
          )}
          {!inAt && !blockedByOffDay && (
            <>
              <div>
                <div className="mb-1.5 text-xs font-medium text-muted" id="work-mode-label">Where are you working today?</div>
                <div role="group" aria-labelledby="work-mode-label">
                  <Segmented value={mode} onChange={setMode} options={[
                    { value: 'Office', label: <span className="inline-flex items-center gap-1.5"><Building2 className="size-3.5" />Office</span> },
                    { value: 'Remote', label: <span className="inline-flex items-center gap-1.5"><Home className="size-3.5" />Remote</span> },
                  ]} />
                </div>
              </div>
              <Input aria-label="Note (optional)" placeholder="Add a note (optional)" value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} />
              <Button size="lg" className="w-full" icon={<LogIn className="size-4" />} loading={clockIn.isPending} onClick={() => clockIn.mutate()}>
                Clock in
              </Button>
              {hmToMinutes(format(now, 'HH:mm')) > hmToMinutes(t.shiftStart) + 15 && t.isWorkingDay && (
                <p className="text-center text-xs text-amber-600 dark:text-amber-400">Past the grace period — this will be marked late.</p>
              )}
            </>
          )}
          {running && (
            <>
              <div className="flex items-center gap-3">
                <span className="relative flex size-3">
                  <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-60" />
                  <span className="relative inline-flex size-3 rounded-full bg-emerald-500" />
                </span>
                <div className="min-w-0">
                  <div className="text-xs text-muted">You're on the clock</div>
                  <div className="text-2xl font-semibold tabular">{fmtElapsed(workedSecs)}</div>
                </div>
              </div>
              <Input aria-label="Clock-out note (optional)" placeholder="What did you wrap up? (optional)" value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} />
              <Button size="lg" variant="danger" className="w-full" icon={<LogOut className="size-4" />} loading={clockOut.isPending}
                onClick={() => (workedMins < HALF_DAY_MINUTES ? setConfirmOut(true) : clockOut.mutate())}>
                Clock out
              </Button>
            </>
          )}
          {outAt && (
            <div className="space-y-2 text-center">
              <div className="mx-auto grid size-12 place-items-center rounded-2xl bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-300">
                <CheckCircle2 className="size-6" />
              </div>
              <div className="text-sm font-semibold">All done for today</div>
              <p className="text-sm text-muted"><span className="font-medium text-fg tabular">{minutesToHm(t.workedMinutes)}</span> worked · {fmtTime(inAt)} – {fmtTime(outAt)}</p>
            </div>
          )}
        </div>
      </div>

      <Modal open={confirmOut} onClose={() => setConfirmOut(false)} size="sm" title="Clock out early?"
        description={`You've worked ${minutesToHm(workedMins)} so far.`}
        footer={<>
          <Button variant="secondary" onClick={() => setConfirmOut(false)}>Keep working</Button>
          <Button variant="danger" loading={clockOut.isPending} onClick={() => clockOut.mutate()}>Clock out</Button>
        </>}>
        <p className="text-sm text-muted">Clocking out before {minutesToHm(HALF_DAY_MINUTES)} marks today as a <span className="font-medium text-fg">half day</span>. You can't clock in again today.</p>
      </Modal>
    </Card>
  )
}

function OffDayNote({ icon, title, text, tone }: { icon: ReactNode; title: string; text: string; tone: 'sky' | 'brand' | 'slate' }) {
  const cls = {
    sky: 'bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-300',
    brand: 'bg-brand-50 text-brand-700 dark:bg-brand-500/10 dark:text-brand-300',
    slate: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  }[tone]
  return (
    <div className={cn('flex items-start gap-3 rounded-xl px-4 py-3', cls)}>
      <span className="mt-0.5 [&>svg]:size-5">{icon}</span>
      <div>
        <div className="text-sm font-semibold">{title}</div>
        <div className="text-sm opacity-80">{text}</div>
      </div>
    </div>
  )
}

function MiniFact({ icon, label, value }: { icon: ReactNode; label: string; value: ReactNode }) {
  return (
    <div className="rounded-xl border border-border bg-surface px-3 py-2.5">
      <div className="flex items-center gap-1.5 text-xs text-muted [&>svg]:size-3.5">{icon}{label}</div>
      <div className="mt-0.5 text-sm font-semibold tabular">{value}</div>
    </div>
  )
}

// ---------------------------------------------------------------- month view

function MonthSection() {
  const [today] = useState(() => new Date())
  const [cursor, setCursor] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1))
  const [view, setView] = useState<'calendar' | 'list'>('calendar')
  const [selected, setSelected] = useState<AttendanceDay | null>(null)
  const year = cursor.getFullYear()
  const month = cursor.getMonth() + 1
  const isCurrentMonth = year === today.getFullYear() && month === today.getMonth() + 1
  const todayIso = isoDate(today)

  const { data, isPending, isFetching, error, refetch } = useQuery({
    queryKey: ['attendance', 'month', year, month],
    queryFn: () => api.get<AttendanceMonth>(`/api/attendance/month${qs({ year, month })}`),
    placeholderData: keepPreviousData,
  })

  const shift = (n: number) => setCursor((c) => addMonths(c, n))
  const s = data?.summary
  const counted = s ? s.present + s.late + s.halfDay : 0
  const rate = s && s.workingDays > 0 ? Math.round((counted / s.workingDays) * 100) : null

  return (
    <section className="space-y-4" aria-labelledby="month-heading">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="icon" aria-label="Previous month" onClick={() => shift(-1)}><ChevronLeft className="size-4" /></Button>
          <h2 id="month-heading" className="min-w-40 text-center text-lg font-semibold tabular" aria-live="polite">{format(cursor, 'MMMM yyyy')}</h2>
          <Button variant="secondary" size="icon" aria-label="Next month" onClick={() => shift(1)}><ChevronRight className="size-4" /></Button>
          <Button variant="ghost" size="sm" disabled={isCurrentMonth} onClick={() => setCursor(new Date(today.getFullYear(), today.getMonth(), 1))}>Today</Button>
          {isFetching && !isPending && <span className="size-1.5 animate-pulse rounded-full bg-brand-500" aria-label="Refreshing" />}
        </div>
        <Segmented size="sm" value={view} onChange={setView} options={[
          { value: 'calendar', label: <span className="inline-flex items-center gap-1.5"><CalendarDays className="size-3.5" />Calendar</span> },
          { value: 'list', label: <span className="inline-flex items-center gap-1.5"><List className="size-3.5" />List</span> },
        ]} />
      </div>

      {/* Summary */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-7">
        {isPending || !s ? Array.from({ length: 7 }, (_, i) => <Skeleton key={i} className="h-[76px] rounded-2xl" />) : (
          <>
            <Stat label="Present" value={s.present} tone="green" icon={<CheckCircle2 />} hint={rate !== null ? `${rate}% attendance` : undefined} />
            <Stat label="Late" value={s.late} tone="amber" icon={<AlarmClock />} />
            <Stat label="Half day" value={s.halfDay} tone="violet" icon={<Sun />} />
            <Stat label="Absent" value={s.absent} tone="red" icon={<UserX />} />
            <Stat label="Leave" value={s.leave} tone="blue" icon={<Palmtree />} hint={s.holidays ? `+ ${s.holidays} holiday${s.holidays > 1 ? 's' : ''}` : undefined} />
            <Stat label="Avg / day" value={hoursLabel(s.avgWorkedMinutes)} tone="brand" icon={<TrendingUp />} />
            <Stat label="Total hours" value={hoursLabel(s.totalWorkedMinutes)} tone="brand" icon={<Clock />} hint={`${s.workingDays} working days`} />
          </>
        )}
      </div>

      <Card className={cn('overflow-hidden transition-opacity', isFetching && !isPending && 'opacity-80')}>
        {error && !data ? <ErrorState error={error} onRetry={() => refetch()} />
          : isPending || !data ? <CalendarSkeleton />
          : view === 'calendar' ? <CalendarGrid days={data.days} todayIso={todayIso} onSelect={setSelected} />
          : <DayList days={data.days} todayIso={todayIso} onSelect={setSelected} />}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border px-4 py-3 text-xs text-muted" aria-label="Legend">
          {LEGEND.map((st) => (
            <span key={st} className="inline-flex items-center gap-1.5"><span className={cn('size-2.5 rounded-full', STATUS_STYLE[st].dot)} />{STATUS_STYLE[st].label}</span>
          ))}
          <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full ring-2 ring-brand-500" />Today</span>
        </div>
      </Card>

      <DayDetail day={selected} onClose={() => setSelected(null)} />
    </section>
  )
}

function CalendarSkeleton() {
  return (
    <div className="grid grid-cols-7 gap-px bg-border p-px">
      {Array.from({ length: 35 }, (_, i) => <div key={i} className="h-16 bg-surface p-2 sm:h-24"><Skeleton className="h-3 w-5" /></div>)}
    </div>
  )
}

function CalendarGrid({ days, todayIso, onSelect }: { days: AttendanceDay[]; todayIso: string; onSelect: (d: AttendanceDay) => void }) {
  const lead = days.length ? (getDay(toDate(days[0].date)!) + 6) % 7 : 0
  const trail = (7 - ((lead + days.length) % 7)) % 7
  return (
    <div>
      <div className="grid grid-cols-7 border-b border-border bg-surface-2 text-center text-[11px] font-medium tracking-wide text-muted uppercase">
        {WEEKDAYS.map((d, i) => <div key={d} className={cn('py-2', i >= 5 && 'opacity-70')}>{d}</div>)}
      </div>
      <div className="grid grid-cols-7 gap-px bg-border">
        {Array.from({ length: lead }, (_, i) => <div key={`l${i}`} className="bg-surface-2/50" />)}
        {days.map((d) => {
          const st = STATUS_STYLE[d.status] ?? STATUS_STYLE.Upcoming
          const date = toDate(d.date)!
          const isToday = d.date === todayIso
          const sub = d.holidayName ?? d.leaveType ?? (d.status === 'Absent' ? 'Absent' : null)
          return (
            <button key={d.date} type="button" onClick={() => onSelect(d)}
              aria-label={`${format(date, 'EEEE d MMMM')}: ${st.label}${d.workedMinutes ? `, ${minutesToHm(d.workedMinutes)} worked` : ''}`}
              className={cn('group relative flex min-h-16 flex-col items-stretch gap-0.5 bg-surface p-1.5 text-left transition-colors hover:bg-surface-2 focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-brand-500 sm:min-h-24 sm:p-2 cursor-pointer',
                st.cell)}>
              <div className="flex items-center justify-between gap-1">
                <span className={cn('grid size-6 place-items-center rounded-full text-xs font-medium tabular',
                  isToday ? 'bg-brand-600 text-white' : d.status === 'Weekend' || d.status === 'Upcoming' ? 'text-muted' : 'text-fg')}>
                  {date.getDate()}
                </span>
                {d.status !== 'Upcoming' && d.status !== 'Weekend' && <span className={cn('size-2 rounded-full', st.dot)} aria-hidden />}
              </div>
              {d.clockIn && (
                <div className="hidden text-[11px] leading-tight text-muted tabular sm:block">
                  {fmtTime(d.clockIn)}<span aria-hidden> → </span>{d.clockOut ? fmtTime(d.clockOut) : <span className="text-emerald-600 dark:text-emerald-400">now</span>}
                </div>
              )}
              {d.workedMinutes > 0 && <div className="text-[11px] font-semibold tabular sm:text-xs">{minutesToHm(d.workedMinutes)}</div>}
              {sub && <div className="hidden truncate text-[11px] text-muted sm:block" title={sub}>{sub}</div>}
              {d.status === 'HalfDay' && !sub && <div className="hidden text-[11px] text-violet-600 sm:block dark:text-violet-400">Half day</div>}
              {isToday && <span className="pointer-events-none absolute inset-0 ring-2 ring-brand-500 ring-inset" aria-hidden />}
            </button>
          )
        })}
        {Array.from({ length: trail }, (_, i) => <div key={`t${i}`} className="bg-surface-2/50" />)}
      </div>
    </div>
  )
}

function DayList({ days, todayIso, onSelect }: { days: AttendanceDay[]; todayIso: string; onSelect: (d: AttendanceDay) => void }) {
  const visible = days.filter((d) => d.status !== 'Upcoming' || d.date === todayIso)
  if (!visible.length) return <EmptyState icon={<CalendarDays />} title="Nothing to show yet" description="Days will appear here as the month goes on." />
  return (
    <Table>
      <thead>
        <tr><Th>Date</Th><Th>Status</Th><Th>In</Th><Th>Out</Th><Th className="text-right">Hours</Th><Th className="hidden md:table-cell">Mode</Th><Th className="hidden lg:table-cell">Notes</Th></tr>
      </thead>
      <tbody>
        {visible.map((d) => {
          const muted = d.status === 'Weekend'
          return (
            <tr key={d.date} onClick={() => onSelect(d)} className={cn('cursor-pointer transition-colors hover:bg-surface-2', muted && 'text-muted', d.date === todayIso && 'bg-brand-50/50 dark:bg-brand-500/5')}>
              <Td className="whitespace-nowrap">
                <button type="button" className="font-medium hover:underline cursor-pointer" onClick={(e) => { e.stopPropagation(); onSelect(d) }}>
                  {fmtDate(d.date, 'EEE, dd MMM')}
                </button>
              </Td>
              <Td>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={d.status} />
                  {(d.holidayName || d.leaveType) && <span className="text-xs text-muted">{d.holidayName ?? d.leaveType}</span>}
                </div>
              </Td>
              <Td className="tabular whitespace-nowrap">{d.clockIn ? fmtTime(d.clockIn) : '—'}</Td>
              <Td className="tabular whitespace-nowrap">{d.clockOut ? fmtTime(d.clockOut) : d.clockIn ? <span className="text-emerald-600 dark:text-emerald-400">Working</span> : '—'}</Td>
              <Td className="text-right font-medium tabular">{hoursLabel(d.workedMinutes)}</Td>
              <Td className="hidden md:table-cell">{d.workMode ? <StatusBadge status={d.workMode} /> : <span className="text-muted">—</span>}</Td>
              <Td className="hidden max-w-64 truncate text-muted lg:table-cell">{d.notes ?? ''}</Td>
            </tr>
          )
        })}
      </tbody>
    </Table>
  )
}

function DayDetail({ day, onClose }: { day: AttendanceDay | null; onClose: () => void }) {
  const st = day ? STATUS_STYLE[day.status] ?? STATUS_STYLE.Upcoming : null
  return (
    <Modal open={!!day} onClose={onClose} size="sm" title={day ? fmtDate(day.date, 'EEEE, d MMMM yyyy') : ''}
      description={day && st ? (day.status === 'Upcoming' ? 'No attendance recorded yet.' : st.label) : undefined}
      footer={<Button variant="secondary" onClick={onClose}>Close</Button>}>
      {day && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={day.status} />
            {day.workMode && <StatusBadge status={day.workMode} />}
          </div>
          {day.holidayName && <OffDayNote icon={<PartyPopper />} tone="brand" title={day.holidayName} text="Company holiday" />}
          {day.leaveType && <OffDayNote icon={<Palmtree />} tone="sky" title={day.leaveType} text="Approved leave" />}
          <dl className="grid grid-cols-3 gap-3">
            <DetailItem label="Clock in" value={day.clockIn ? fmtTime(day.clockIn) : '—'} />
            <DetailItem label="Clock out" value={day.clockOut ? fmtTime(day.clockOut) : day.clockIn ? 'Working' : '—'} />
            <DetailItem label="Worked" value={hoursLabel(day.workedMinutes)} />
          </dl>
          {day.notes && (
            <div>
              <div className="mb-1 text-xs font-medium text-muted">Notes</div>
              <p className="rounded-xl bg-surface-2 px-3 py-2 text-sm whitespace-pre-wrap">{day.notes}</p>
            </div>
          )}
          {day.status === 'Absent' && (
            <p className="text-xs text-muted">Missed a clock-in? Apply for leave or ask HR to correct your attendance.</p>
          )}
        </div>
      )}
    </Modal>
  )
}

function DetailItem({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded-xl border border-border px-3 py-2">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-0.5 text-sm font-semibold tabular">{value}</dd>
    </div>
  )
}

// ---------------------------------------------------------------- page

export default function Attendance() {
  const [greetingLine] = useState(() => {
    const h = new Date().getHours()
    return h < 12 ? 'Start your day by clocking in.' : h < 17 ? 'Keep track of your working hours.' : 'Wrapping up? Don\'t forget to clock out.'
  })
  return (
    <div className="space-y-8">
      <PageHeader title="My attendance" subtitle={greetingLine} />
      <ClockCard />
      <MonthSection />
    </div>
  )
}
