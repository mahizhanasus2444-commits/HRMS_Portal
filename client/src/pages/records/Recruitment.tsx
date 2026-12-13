import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import { differenceInCalendarDays, endOfWeek, isSameDay } from 'date-fns'
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import {
  BriefcaseBusiness, CalendarCheck, CalendarClock, CalendarPlus, Columns3, FileText, Filter, Handshake, LayoutDashboard, List, MapPin, MoreHorizontal,
  Pencil, Plus, Search, Sparkles, Timer, TrendingUp, UserCheck, UserPlus, Users,
} from 'lucide-react'
import { api } from '../../lib/api'
import { cn, fmtDate, plural, toDate } from '../../lib/utils'
import {
  Avatar, Badge, Button, Card, CardHeader, EmptyState, ErrorState, Input, Menu, MenuItem, PageHeader, Select, Skeleton, Stat, Table, Tabs, Td, Th,
} from '../../components/ui'
import type { CandidateDetail, CandidateListItem, CandidateStage, Interview, JobOpening, RecruitmentDashboard } from '../../lib/types/records'
import { SOURCES, STAGES } from '../../lib/types/records'
import { ChartTip, StageBadge, Stars } from './components'
import { chartTick, money, sourceLabel, stageColor, useCandidates, useOpenings } from './lib'
import {
  CandidateDrawer, CandidateFormModal, EmptyInterviews, InterviewCard, MoveStageModal, OpeningFormModal, ScheduleInterviewModal, StageMenuItems,
} from './recruitmentParts'

type Tab = 'pipeline' | 'candidates' | 'openings' | 'overview'
const TABS: Tab[] = ['pipeline', 'candidates', 'openings', 'overview']
const SOURCE_COLORS = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ec4899']

/** /recruitment — openings, candidate pipeline (kanban with drag & drop), interviews and hiring analytics. */
export default function Recruitment() {
  const [params, setParams] = useSearchParams()
  const t = params.get('tab') as Tab | null
  const tab: Tab = t && TABS.includes(t) ? t : 'pipeline'
  const setTab = (v: Tab) => setParams((p) => { const n = new URLSearchParams(p); n.set('tab', v); return n }, { replace: true })

  const dash = useQuery({ queryKey: ['records', 'recruitment', 'dashboard'], queryFn: () => api.get<RecruitmentDashboard>('/api/recruitment/dashboard') })
  const cands = useCandidates()
  const openings = useOpenings()

  const [search, setSearch] = useState('')
  const [openingId, setOpeningId] = useState('')
  const [source, setSource] = useState('')
  const [open, setOpen] = useState<number | null>(null)
  const [editCand, setEditCand] = useState<{ c?: CandidateDetail } | null>(null)
  const [editOpening, setEditOpening] = useState<{ o?: JobOpening } | null>(null)
  const [schedule, setSchedule] = useState<{ candidateId?: number } | null>(null)
  const [move, setMove] = useState<{ c: CandidateListItem; stage: CandidateStage } | null>(null)

  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase()
    return (cands.data ?? []).filter((c) =>
      (!openingId || c.openingId === Number(openingId)) && (!source || c.source === source)
      && (!s || `${c.name} ${c.email} ${c.skills ?? ''} ${c.currentCompany ?? ''} ${c.location ?? ''}`.toLowerCase().includes(s)))
  }, [cands.data, search, openingId, source])

  const k = dash.data?.kpis
  return (
    <div className="space-y-6">
      <PageHeader icon={<BriefcaseBusiness />} title="Recruitment" subtitle="Openings, candidate pipeline, interviews and hiring insights."
        actions={<>
          <Link to="/recruitment/interviews"><Button variant="secondary" icon={<CalendarCheck className="size-4" />}>My interviews</Button></Link>
          <Button variant="secondary" icon={<CalendarPlus className="size-4" />} onClick={() => setSchedule({})}>Schedule</Button>
          <Menu trigger={(p) => <Button {...p} icon={<Plus className="size-4" />}>New</Button>}>
            {(close) => <>
              <MenuItem icon={<UserPlus />} onClick={() => { close(); setEditCand({}) }}>Candidate</MenuItem>
              <MenuItem icon={<BriefcaseBusiness />} onClick={() => { close(); setEditOpening({}) }}>Job opening</MenuItem>
            </>}
          </Menu>
        </>} />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {!k ? [0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-[86px]" />) : <>
          <Stat label="Open positions" value={k.openPositions} icon={<BriefcaseBusiness />} tone="brand" hint={`${plural(k.openOpenings, 'opening')} live`} onClick={() => setTab('openings')} />
          <Stat label="Active candidates" value={k.activeCandidates} icon={<Users />} tone="blue" hint="in the pipeline" onClick={() => setTab('pipeline')} />
          <Stat label="Interviews this week" value={k.interviewsThisWeek} icon={<CalendarClock />} tone="violet" onClick={() => setTab('overview')} />
          <Stat label="Offers out" value={k.offered} icon={<Handshake />} tone="amber" />
          <Stat label="Hired (90 days)" value={k.hiredLast90} icon={<UserCheck />} tone="green" hint={k.avgDaysToHire ? `~${k.avgDaysToHire} days to hire` : undefined} />
        </>}
      </div>

      <Card>
        <div className="px-2 sm:px-3">
          <Tabs value={tab} onChange={setTab} tabs={[
            { value: 'pipeline', label: <span className="inline-flex items-center gap-1.5"><Columns3 className="size-4" />Pipeline</span> },
            { value: 'candidates', label: <span className="inline-flex items-center gap-1.5"><List className="size-4" />Candidates</span>, count: cands.data?.length },
            { value: 'openings', label: <span className="inline-flex items-center gap-1.5"><BriefcaseBusiness className="size-4" />Openings</span>, count: openings.data?.filter((o) => o.status === 'Open').length },
            { value: 'overview', label: <span className="inline-flex items-center gap-1.5"><LayoutDashboard className="size-4" />Insights</span> },
          ]} />
        </div>

        {(tab === 'pipeline' || tab === 'candidates') && (
          <div className="flex flex-wrap items-center gap-2 border-b border-border p-4">
            <div className="min-w-56 flex-1"><Input icon={<Search />} placeholder="Search name, email, skills, company" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
            <Select className="w-56" value={openingId} onChange={(e) => setOpeningId(e.target.value)} aria-label="Opening">
              <option value="">All openings</option>
              {openings.data?.map((o) => <option key={o.id} value={o.id}>{o.title}</option>)}
            </Select>
            <Select className="w-40" value={source} onChange={(e) => setSource(e.target.value)} aria-label="Source">
              <option value="">All sources</option>
              {SOURCES.map((s) => <option key={s} value={s}>{sourceLabel[s]}</option>)}
            </Select>
          </div>
        )}

        <div className="p-4 sm:p-5">
          {tab === 'pipeline' && (cands.isError ? <ErrorState error={cands.error} onRetry={() => cands.refetch()} />
            : <Pipeline loading={cands.isLoading} items={filtered} onOpen={setOpen} onMove={(c, stage) => setMove({ c, stage })} onSchedule={(id) => setSchedule({ candidateId: id })} />)}
          {tab === 'candidates' && (cands.isError ? <ErrorState error={cands.error} onRetry={() => cands.refetch()} />
            : <CandidateList loading={cands.isLoading} items={filtered} onOpen={setOpen} onAdd={() => setEditCand({})} />)}
          {tab === 'openings' && <Openings q={openings} onEdit={(o) => setEditOpening({ o })} onAdd={() => setEditOpening({})} onFilter={(id) => { setOpeningId(String(id)); setTab('pipeline') }} />}
          {tab === 'overview' && <Overview q={dash} onOpen={setOpen} />}
        </div>
      </Card>

      {open && <CandidateDrawer id={open} onClose={() => setOpen(null)} onEdit={(c) => setEditCand({ c })} />}
      {editCand && <CandidateFormModal candidate={editCand.c} defaultOpeningId={openingId ? Number(openingId) : undefined} onClose={() => setEditCand(null)} onCreated={setOpen} />}
      {editOpening && <OpeningFormModal opening={editOpening.o} onClose={() => setEditOpening(null)} />}
      {schedule && <ScheduleInterviewModal candidateId={schedule.candidateId} onClose={() => setSchedule(null)} />}
      {move && <MoveStageModal candidate={move.c} stage={move.stage} onClose={() => setMove(null)} />}
    </div>
  )
}

// ---------------------------------------------------------------- pipeline (kanban)
function daysIn(c: CandidateListItem) { return Math.max(0, differenceInCalendarDays(new Date(), toDate(c.stageChangedAt)!)) }

function Pipeline({ items, loading, onOpen, onMove, onSchedule }: {
  items: CandidateListItem[]; loading: boolean; onOpen: (id: number) => void; onMove: (c: CandidateListItem, s: CandidateStage) => void; onSchedule: (id: number) => void }) {
  const [dragId, setDragId] = useState<number | null>(null)
  const [over, setOver] = useState<CandidateStage | null>(null)
  if (loading) return <div className="flex gap-3 overflow-hidden">{STAGES.slice(0, 5).map((s) => <Skeleton key={s} className="h-96 w-72 shrink-0" />)}</div>
  const drop = (stage: CandidateStage) => {
    const c = items.find((x) => x.id === dragId)
    setDragId(null); setOver(null)
    if (c && c.stage !== stage) onMove(c, stage)
  }
  return (
    <div className="-mx-1 flex snap-x gap-3 overflow-x-auto px-1 pb-2">
      {STAGES.map((stage) => {
        const list = items.filter((c) => c.stage === stage)
        return (
          <div key={stage} onDragOver={(e) => { if (dragId) { e.preventDefault(); setOver(stage) } }} onDragLeave={() => setOver((o) => (o === stage ? null : o))} onDrop={(e) => { e.preventDefault(); drop(stage) }}
            className={cn('flex w-72 shrink-0 snap-start flex-col rounded-2xl border bg-surface-2/60 transition-colors',
              over === stage ? 'border-brand-400 bg-brand-50/60 ring-4 ring-brand-500/10 dark:bg-brand-500/10' : 'border-border')}>
            <div className="flex items-center gap-2 px-3 pt-3 pb-2">
              <span className="size-2.5 rounded-full" style={{ background: stageColor[stage] }} />
              <span className="text-sm font-bold">{stage}</span>
              <span className="ml-auto rounded-full bg-surface px-2 py-0.5 text-xs font-semibold tabular ring-1 ring-border">{list.length}</span>
            </div>
            <div className="h-1 mx-3 rounded-full" style={{ background: `linear-gradient(90deg, ${stageColor[stage]}, transparent)` }} />
            <div className="flex max-h-[62vh] min-h-40 flex-col gap-2 overflow-y-auto p-2.5">
              {list.length === 0 && <div className="grid flex-1 place-items-center rounded-xl border border-dashed border-border py-8 text-xs text-muted">Drop candidates here</div>}
              {list.map((c) => {
                const d = daysIn(c)
                return (
                  <div key={c.id} draggable onDragStart={(e) => { setDragId(c.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(c.id)) }} onDragEnd={() => { setDragId(null); setOver(null) }}
                    onClick={() => onOpen(c.id)}
                    className={cn('group cursor-grab rounded-xl border border-border bg-surface p-3 shadow-[0_1px_2px_rgb(14_16_36/0.05)] transition-all hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-md active:cursor-grabbing',
                      dragId === c.id && 'opacity-40')}>
                    <div className="flex items-start gap-2.5">
                      <Avatar name={c.name} id={`c${c.id}`} size="sm" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold">{c.name}</div>
                        <div className="truncate text-xs text-muted">{c.opening ?? 'No opening'}</div>
                      </div>
                      <div onClick={(e) => e.stopPropagation()}>
                        <Menu trigger={(p) => <Button {...p} variant="ghost" size="icon" className="size-7 opacity-60 group-hover:opacity-100" aria-label="Actions"><MoreHorizontal className="size-4" /></Button>}>
                          {(close) => <>
                            <MenuItem icon={<CalendarPlus />} onClick={() => { close(); onSchedule(c.id) }}>Schedule interview</MenuItem>
                            <div className="my-1 border-t border-border" />
                            <div className="px-2.5 pt-1 pb-0.5 text-[10px] font-semibold tracking-wide text-muted uppercase">Move to</div>
                            <StageMenuItems current={c.stage} onPick={(s) => { close(); onMove(c, s) }} />
                          </>}
                        </Menu>
                      </div>
                    </div>
                    <div className="mt-2.5 flex items-center justify-between gap-2">
                      <Stars value={c.rating} />
                      <span className={cn('inline-flex items-center gap-1 text-[11px]', d > 14 && !['Hired', 'Rejected', 'Withdrawn'].includes(c.stage) ? 'font-semibold text-amber-600' : 'text-muted')}>
                        <Timer className="size-3" />{d}d in stage
                      </span>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <Badge>{sourceLabel[c.source]}</Badge>
                      {c.experienceYears != null && <Badge tone="blue">{c.experienceYears}y exp</Badge>}
                      {c.hasResume && <Badge tone="violet"><FileText className="size-3" />CV</Badge>}
                    </div>
                    {c.nextInterviewAt && (
                      <div className="mt-2 flex items-center gap-1.5 rounded-lg bg-brand-50 px-2 py-1 text-[11px] font-medium text-brand-700 dark:bg-brand-500/10 dark:text-brand-200">
                        <CalendarClock className="size-3" />{fmtDate(c.nextInterviewAt, 'EEE dd MMM, h:mm a')}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        )
      })}
    </div>
  )
}

// ---------------------------------------------------------------- list
function CandidateList({ items, loading, onOpen, onAdd }: { items: CandidateListItem[]; loading: boolean; onOpen: (id: number) => void; onAdd: () => void }) {
  const [stage, setStage] = useState<CandidateStage | ''>('')
  const rows = stage ? items.filter((c) => c.stage === stage) : items
  if (loading) return <div className="space-y-2">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-12" />)}</div>
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <Filter className="size-4 text-muted" />
        {(['', ...STAGES] as (CandidateStage | '')[]).map((s) => (
          <button key={s || 'all'} type="button" onClick={() => setStage(s)}
            className={cn('cursor-pointer rounded-full px-3 py-1 text-xs font-medium ring-1 transition-colors', stage === s ? 'bg-brand-600 text-white ring-brand-600' : 'ring-border hover:ring-brand-300')}>
            {s || 'All'} <span className="tabular opacity-70">{s ? items.filter((c) => c.stage === s).length : items.length}</span>
          </button>
        ))}
      </div>
      {rows.length === 0 ? (
        <EmptyState icon={<Users />} title="No candidates found" description="Adjust the filters or add a new candidate." action={<Button size="sm" icon={<UserPlus className="size-4" />} onClick={onAdd}>Add candidate</Button>} />
      ) : (
        <Table className="-mx-4 sm:-mx-5">
          <thead><tr><Th>Candidate</Th><Th>Opening</Th><Th>Stage</Th><Th>Rating</Th><Th>Experience</Th><Th>Expected</Th><Th>Notice</Th><Th>Source</Th><Th>Applied</Th></tr></thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id} className="cursor-pointer hover:bg-brand-50/40 dark:hover:bg-white/[0.02]" onClick={() => onOpen(c.id)}>
                <Td>
                  <div className="flex items-center gap-3">
                    <Avatar name={c.name} id={`c${c.id}`} size="sm" />
                    <div className="min-w-0"><div className="truncate font-semibold">{c.name}</div><div className="truncate text-xs text-muted">{c.email}</div></div>
                  </div>
                </Td>
                <Td className="max-w-48 truncate">{c.opening ?? '—'}</Td>
                <Td><StageBadge stage={c.stage} /></Td>
                <Td><Stars value={c.rating} /></Td>
                <Td className="whitespace-nowrap">{c.experienceYears != null ? `${c.experienceYears} yrs` : '—'}{c.currentCompany && <div className="text-xs text-muted">{c.currentCompany}</div>}</Td>
                <Td className="tabular">{money(c.expectedSalary)}</Td>
                <Td className="tabular">{c.noticePeriodDays != null ? `${c.noticePeriodDays}d` : '—'}</Td>
                <Td>{sourceLabel[c.source]}</Td>
                <Td className="whitespace-nowrap text-muted">{fmtDate(c.createdAt, 'dd MMM yy')}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- openings
function Openings({ q, onEdit, onAdd, onFilter }: { q: UseQueryResult<JobOpening[]>; onEdit: (o: JobOpening) => void; onAdd: () => void; onFilter: (id: number) => void }) {
  if (q.isLoading) return <div className="grid gap-4 md:grid-cols-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-44" />)}</div>
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  if (!q.data?.length) return <EmptyState icon={<BriefcaseBusiness />} title="No openings yet" action={<Button size="sm" icon={<Plus className="size-4" />} onClick={onAdd}>New opening</Button>} />
  const tone = { Open: 'green', OnHold: 'amber', Closed: 'gray' } as const
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {q.data.map((o) => {
        const filled = Math.min(o.hired, o.positions)
        return (
          <div key={o.id} className="card card-hover relative overflow-hidden p-5">
            <span className="pointer-events-none absolute -top-12 -right-12 size-32 rounded-full bg-brand-400/15 blur-2xl" />
            <div className="relative flex items-start gap-3">
              <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-brand-gradient text-white shadow-md ring-1 ring-white/25 ring-inset"><BriefcaseBusiness className="size-5" /></span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2"><h3 className="truncate font-bold">{o.title}</h3><Badge tone={tone[o.status]} dot>{o.status === 'OnHold' ? 'On hold' : o.status}</Badge></div>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                  <span>{o.department}</span>{o.location && <span className="inline-flex items-center gap-1"><MapPin className="size-3" />{o.location}</span>}
                  <span>{o.employmentType === 'FullTime' ? 'Full-time' : o.employmentType === 'PartTime' ? 'Part-time' : o.employmentType}</span>
                </div>
              </div>
              <Button variant="ghost" size="icon" aria-label="Edit opening" onClick={() => onEdit(o)}><Pencil className="size-4" /></Button>
            </div>
            {o.description && <p className="relative mt-3 line-clamp-2 text-sm text-muted">{o.description}</p>}
            <div className="relative mt-4 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-surface-2/80 py-2"><div className="font-display text-lg font-extrabold tabular">{o.candidates}</div><div className="text-[11px] text-muted">applicants</div></div>
              <div className="rounded-xl bg-surface-2/80 py-2"><div className="font-display text-lg font-extrabold tabular">{o.active}</div><div className="text-[11px] text-muted">in process</div></div>
              <div className="rounded-xl bg-surface-2/80 py-2"><div className="font-display text-lg font-extrabold tabular">{filled}/{o.positions}</div><div className="text-[11px] text-muted">filled</div></div>
            </div>
            <div className="relative mt-4 flex items-center justify-between gap-2 text-xs text-muted">
              <span className="truncate">Hiring manager: <span className="font-medium text-fg">{o.hiringManager ?? '—'}</span> · posted {fmtDate(o.createdAt, 'dd MMM')}</span>
              <Button size="sm" variant="secondary" onClick={() => onFilter(o.id)}>View pipeline</Button>
            </div>
          </div>
        )
      })}
    </div>
  )
}

// ---------------------------------------------------------------- overview (charts + upcoming)
function Overview({ q, onOpen }: { q: UseQueryResult<RecruitmentDashboard>; onOpen: (id: number) => void }) {
  const [range, setRange] = useState<'today' | 'week'>('week')
  const [now] = useState(() => new Date())
  if (q.isLoading) return <div className="grid gap-4 lg:grid-cols-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-72" />)}</div>
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  const d = q.data!
  const weekEnd = endOfWeek(now, { weekStartsOn: 1 })
  const upcoming: Interview[] = d.upcoming.filter((i) => { const t = toDate(i.scheduledAt)!; return range === 'today' ? isSameDay(t, now) : t <= weekEnd })
  const funnelMax = Math.max(1, ...d.funnel.map((f) => f.count))
  const totalSource = d.bySource.reduce((a, b) => a + b.count, 0)

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <CardHeader icon={<TrendingUp className="size-4" />} title="Applications per month" subtitle="Last 6 months · hires overlaid" />
        <div className="h-64 px-2 pb-4">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={d.perMonth} margin={{ top: 8, right: 16, left: -16, bottom: 0 }}>
              <defs>
                <linearGradient id="rec-apps" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#8b5cf6" /><stop offset="100%" stopColor="#6366f1" stopOpacity={0.6} /></linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 3" />
              <XAxis dataKey="label" tick={chartTick} tickLine={false} axisLine={false} />
              <YAxis allowDecimals={false} tick={chartTick} tickLine={false} axisLine={false} />
              <Tooltip cursor={{ fill: 'var(--color-surface-2)' }} content={(p) => {
                const r = p.active ? (p.payload?.[0]?.payload as RecruitmentDashboard['perMonth'][number] | undefined) : undefined
                return r ? <ChartTip title={r.label} rows={[{ name: 'Applications', value: r.applications, color: '#6366f1' }, { name: 'Hired', value: r.hired, color: '#10b981' }]} /> : null
              }} />
              <Bar dataKey="applications" fill="url(#rec-apps)" radius={[8, 8, 0, 0]} maxBarSize={36} />
              <Bar dataKey="hired" fill="#10b981" radius={[8, 8, 0, 0]} maxBarSize={36} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <Card>
        <CardHeader icon={<Sparkles className="size-4" />} title="By source" subtitle={plural(totalSource, 'candidate')} />
        {totalSource === 0 ? <EmptyState title="No candidates yet" className="py-8" /> : (
          <div className="px-4 pb-4">
            <div className="h-44">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={d.bySource.filter((s) => s.count > 0)} dataKey="count" nameKey="source" innerRadius={48} outerRadius={72} paddingAngle={3} stroke="none">
                    {d.bySource.filter((s) => s.count > 0).map((s) => <Cell key={s.source} fill={SOURCE_COLORS[SOURCES.indexOf(s.source)]} />)}
                  </Pie>
                  <Tooltip content={(p) => { const r = p.active ? (p.payload?.[0]?.payload as { source: keyof typeof sourceLabel; count: number } | undefined) : undefined
                    return r ? <ChartTip rows={[{ name: sourceLabel[r.source], value: r.count, color: SOURCE_COLORS[SOURCES.indexOf(r.source)] }]} /> : null }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <ul className="mt-2 space-y-1.5">
              {d.bySource.map((s) => (
                <li key={s.source} className="flex items-center gap-2 text-sm">
                  <span className="size-2.5 rounded-full" style={{ background: SOURCE_COLORS[SOURCES.indexOf(s.source)] }} />
                  <span className="flex-1">{sourceLabel[s.source]}</span>
                  <span className="font-semibold tabular">{s.count}</span>
                  <span className="w-10 text-right text-xs text-muted tabular">{Math.round((s.count / totalSource) * 100)}%</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>

      <Card className="lg:col-span-2">
        <CardHeader icon={<Filter className="size-4" />} title="Hiring funnel" subtitle="Candidates who reached each stage" />
        <div className="space-y-3 px-5 pb-5">
          {d.funnel.map((f, i) => {
            const prev = i > 0 ? d.funnel[i - 1].count : null
            return (
              <div key={f.stage} className="flex items-center gap-3">
                <span className="w-20 text-sm font-medium">{f.stage}</span>
                <div className="relative h-8 flex-1 overflow-hidden rounded-xl bg-surface-2">
                  <div className="flex h-full items-center rounded-xl px-3 text-xs font-bold text-white transition-[width] duration-700"
                    style={{ width: `${Math.max(6, (f.count / funnelMax) * 100)}%`, background: `linear-gradient(90deg, ${stageColor[f.stage]}, ${stageColor[f.stage]}cc)` }}>{f.count}</div>
                </div>
                <span className="w-14 text-right text-xs text-muted tabular">{prev ? `${Math.round((f.count / prev) * 100)}%` : ''}</span>
              </div>
            )
          })}
          <div className="flex flex-wrap gap-2 pt-1 text-xs">
            {d.byStage.filter((s) => s.stage === 'Rejected' || s.stage === 'Withdrawn').map((s) => <Badge key={s.stage} tone={s.stage === 'Rejected' ? 'red' : 'gray'}>{s.count} {s.stage.toLowerCase()}</Badge>)}
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader icon={<CalendarClock className="size-4" />} title="Upcoming interviews"
          action={<div className="flex rounded-lg border border-border p-0.5 text-xs">
            {(['today', 'week'] as const).map((r) => <button key={r} type="button" onClick={() => setRange(r)} className={cn('cursor-pointer rounded-md px-2 py-0.5 font-medium', range === r ? 'bg-brand-600 text-white' : 'text-muted')}>{r === 'today' ? 'Today' : 'This week'}</button>)}
          </div>} />
        <div className="max-h-96 space-y-2 overflow-y-auto px-4 pb-4">
          {upcoming.length === 0 ? <EmptyInterviews text={range === 'today' ? 'No interviews today' : 'No interviews this week'} />
            : upcoming.map((i) => <InterviewCard key={i.id} i={i} onOpen={() => onOpen(i.candidateId)} />)}
        </div>
      </Card>
    </div>
  )
}
