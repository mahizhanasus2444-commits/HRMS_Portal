import { useEffect, useMemo, useState, type DragEvent } from 'react'
import { Link, useSearchParams } from 'react-router'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlarmClock, CalendarClock, CheckSquare, Columns3, Gauge, KanbanSquare, List, MessageSquare, NotebookPen, Plus, Search, Sun, Timer, X,
} from 'lucide-react'
import { api, qs } from '../../lib/api'
import { useAction, useProjects } from '../../lib/queries'
import { useAuth } from '../../lib/auth'
import type { MyDay, WorkTaskDetail, WorkTaskRow, WorkTaskStatus } from '../../lib/types/work'
import { cn, fmtDate, humanize, toDate } from '../../lib/utils'
import {
  Avatar, Badge, Button, Card, EmptyState, ErrorState, Input, PageHeader, Segmented, Select, Skeleton, Table, Td, Th, useDebounced,
} from '../../components/ui'
import { EmployeePicker, ProjectTag, TaskPriorityBadge, TaskStatusBadge } from './components'
import { TASK_CATEGORIES, TASK_PRIORITIES, TASK_STATUSES, hrs, taskStatusColor, taskStatusLabel, useNow } from './shared'
import { TaskDrawer, TaskModal } from './TaskDrawer'

type View = 'board' | 'list'
type Scope = '' | 'mine' | 'team'

/** Target-date label relative to `today` (yyyy-MM-dd). */
const dueLabel = (t: WorkTaskRow, today: string) => {
  const d = toDate(t.targetDate), now = toDate(today)
  if (!d || !now) return null
  const diff = Math.round((d.getTime() - now.getTime()) / 86_400_000)
  if (t.status === 'Completed' || t.status === 'Closed') return { text: fmtDate(t.targetDate, 'dd MMM'), tone: 'text-muted' }
  if (diff < 0) return { text: `${-diff}d overdue`, tone: 'text-rose-600 dark:text-rose-400 font-semibold' }
  if (diff === 0) return { text: 'Due today', tone: 'text-amber-600 dark:text-amber-300 font-semibold' }
  if (diff === 1) return { text: 'Due tomorrow', tone: 'text-amber-600 dark:text-amber-300' }
  return { text: fmtDate(t.targetDate, 'dd MMM'), tone: 'text-muted' }
}

export default function Tasks() {
  const { isManager, isHr } = useAuth()
  const qc = useQueryClient()
  const [params, setParams] = useSearchParams()
  const taskId = params.get('task') ? Number(params.get('task')) : null
  const setParam = (k: string, v: string | null) => setParams((p) => { const n = new URLSearchParams(p); if (v === null) n.delete(k); else n.set(k, v); return n }, { replace: true })

  const [view, setView] = useState<View>(() => (localStorage.getItem('work.tasks.view') as View) || 'board')
  useEffect(() => localStorage.setItem('work.tasks.view', view), [view])
  const [scope, setScope] = useState<Scope>('')
  const [projectId, setProjectId] = useState('')
  const [assigneeId, setAssigneeId] = useState<number | null>(null)
  const [category, setCategory] = useState('')
  const [priority, setPriority] = useState('')
  const [delayed, setDelayed] = useState(false)
  const [search, setSearch] = useState('')
  const q = useDebounced(search)
  const [modal, setModal] = useState<{ open: boolean; edit: WorkTaskDetail | null }>({ open: false, edit: null })

  // ?new=1 (from quick-create) opens the form once, then the param is cleared.
  const wantsNew = params.get('new') === '1'
  if (wantsNew && !modal.open) setModal({ open: true, edit: null })
  useEffect(() => {
    if (wantsNew) setParams((p) => { const n = new URLSearchParams(p); n.delete('new'); return n }, { replace: true })
  }, [wantsNew, setParams])

  const { data: projects = [] } = useProjects(true)
  const filters = { scope, projectId, assigneeId, category, priority, delayed: delayed || undefined, q, hideClosed: true }
  const listKey = ['work', 'tasks', 'list', filters]
  const list = useQuery({ queryKey: listKey, queryFn: () => api.get<WorkTaskRow[]>(`/api/tasks${qs(filters)}`), placeholderData: keepPreviousData })
  const myDay = useQuery({ queryKey: ['work', 'tasks', 'my-day'], queryFn: () => api.get<MyDay>('/api/tasks/my-day') })

  const move = useAction((v: { id: number; status: WorkTaskStatus }) => api.post(`/api/tasks/${v.id}/status`, { status: v.status, note: null }), {
    success: (_, v) => `Moved to ${taskStatusLabel(v.status)}`, invalidate: [['work', 'tasks']],
  })
  const moveTask = (id: number, status: WorkTaskStatus) => {
    const prev = qc.getQueryData<WorkTaskRow[]>(listKey)
    const row = prev?.find((t) => t.id === id)
    if (!row || row.status === status) return
    qc.setQueryData<WorkTaskRow[]>(listKey, prev!.map((t) => (t.id === id ? { ...t, status } : t)))
    move.mutate({ id, status }, { onError: () => qc.setQueryData(listKey, prev) })
  }

  const items = useMemo(() => list.data ?? [], [list.data])
  const anyFilter = projectId || assigneeId || category || priority || delayed || search
  const resetFilters = () => { setProjectId(''); setAssigneeId(null); setCategory(''); setPriority(''); setDelayed(false); setSearch('') }
  const counts = useMemo(() => ({
    open: items.filter((t) => t.status !== 'Completed' && t.status !== 'Closed').length,
    delayed: items.filter((t) => t.delayed).length,
  }), [items])

  return (
    <div className="space-y-6">
      <PageHeader icon={<KanbanSquare />} title="Tasks" subtitle="Plan, track and log work across projects."
        actions={<>
          <Link to="/tasks/notes"><Button variant="secondary" icon={<NotebookPen className="size-4" />}>Meeting notes</Button></Link>
          {isManager && <Link to="/tasks/dashboard"><Button variant="secondary" icon={<Gauge className="size-4" />}>Dashboard</Button></Link>}
          <Button icon={<Plus className="size-4" />} onClick={() => setModal({ open: true, edit: null })}>New task</Button>
        </>} />

      <MyDayStrip data={myDay.data} loading={myDay.isLoading} onOpen={(id) => setParam('task', String(id))} />

      <Card>
        <div className="flex flex-col gap-3 border-b border-border p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Segmented size="sm" value={view} onChange={setView} options={[
                { value: 'board', label: <span className="flex items-center gap-1.5"><Columns3 className="size-3.5" />Board</span> },
                { value: 'list', label: <span className="flex items-center gap-1.5"><List className="size-3.5" />List</span> },
              ]} />
              {isManager && (
                <Segmented size="sm" value={scope} onChange={setScope} options={[
                  { value: '', label: isHr ? 'All tasks' : 'Mine + team' }, { value: 'mine', label: 'Mine' }, ...(!isHr ? [{ value: 'team' as Scope, label: 'Team only' }] : []),
                ]} />
              )}
            </div>
            <div className="flex items-center gap-3 text-xs text-muted">
              <span><b className="text-fg tabular">{counts.open}</b> open</span>
              {counts.delayed > 0 && <button type="button" onClick={() => setDelayed(true)} className="cursor-pointer"><b className="text-rose-600 tabular">{counts.delayed}</b> delayed</button>}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-full sm:w-60"><Input icon={<Search />} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search title or ref…" /></div>
            <Select className="w-auto" value={projectId} onChange={(e) => setProjectId(e.target.value)} aria-label="Project">
              <option value="">All projects</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
            {isManager && <div className="w-52"><EmployeePicker value={assigneeId} onChange={setAssigneeId} placeholder="Any assignee" /></div>}
            <Select className="w-auto" value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category">
              <option value="">All categories</option>{TASK_CATEGORIES.map((c) => <option key={c} value={c}>{humanize(c)}</option>)}
            </Select>
            <Select className="w-auto" value={priority} onChange={(e) => setPriority(e.target.value)} aria-label="Priority">
              <option value="">Any priority</option>{TASK_PRIORITIES.map((p) => <option key={p}>{p}</option>)}
            </Select>
            <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-border px-3 py-2 text-sm select-none">
              <input type="checkbox" className="accent-rose-500" checked={delayed} onChange={(e) => setDelayed(e.target.checked)} />Delayed only
            </label>
            {anyFilter && <Button variant="ghost" size="sm" icon={<X className="size-3.5" />} onClick={resetFilters}>Reset</Button>}
          </div>
        </div>

        {list.isLoading ? (
          <div className="grid gap-3 p-4 md:grid-cols-3 xl:grid-cols-6">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-64" />)}</div>
        ) : list.error ? <ErrorState error={list.error} onRetry={list.refetch} />
          : items.length === 0 ? (
            <EmptyState icon={<CheckSquare />} title={anyFilter ? 'No tasks match' : 'No tasks yet'}
              description={anyFilter ? 'Try clearing a filter.' : 'Create a task to start tracking work, or convert an action point from meeting notes.'}
              action={anyFilter ? <Button size="sm" variant="secondary" onClick={resetFilters}>Clear filters</Button>
                : <Button size="sm" icon={<Plus className="size-4" />} onClick={() => setModal({ open: true, edit: null })}>New task</Button>} />
          ) : view === 'board'
            ? <Board items={items} onOpen={(id) => setParam('task', String(id))} onMove={moveTask} dim={list.isPlaceholderData} />
            : <TaskTable items={items} onOpen={(id) => setParam('task', String(id))} dim={list.isPlaceholderData} />}
      </Card>

      <TaskDrawer id={taskId} onClose={() => setParam('task', null)} onEdit={(d) => setModal({ open: true, edit: d })} />
      <TaskModal open={modal.open} edit={modal.edit} onClose={() => setModal({ open: false, edit: null })} onSaved={(id) => setParam('task', String(id))} />
    </div>
  )
}

// ---------------- My day ----------------
function MyDayStrip({ data, loading, onOpen }: { data?: MyDay; loading: boolean; onOpen: (id: number) => void }) {
  const { today } = useNow()
  if (loading) return <Skeleton className="h-28 rounded-3xl" />
  if (!data) return null
  const overdue = data.items.filter((t) => t.delayed)
  const dueSoon = data.items.filter((t) => !t.delayed)
  return (
    <div className="card relative overflow-hidden p-4 sm:p-5">
      <div className="pointer-events-none absolute -top-16 -right-10 size-48 rounded-full bg-amber-300/20 blur-3xl" />
      <div className="relative flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="grid size-10 place-items-center rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 text-white shadow-lg ring-1 ring-white/25 ring-inset"><Sun className="size-5" /></div>
          <div>
            <h3 className="font-bold">My day</h3>
            <p className="text-xs text-muted">
              {data.items.length === 0 ? 'Nothing overdue or due today — nice.' : <>{overdue.length > 0 && <span className="font-medium text-rose-600 dark:text-rose-400">{overdue.length} overdue</span>}{overdue.length > 0 && dueSoon.length > 0 && ' · '}{dueSoon.length > 0 && `${dueSoon.length} due today/tomorrow`}</>}
            </p>
          </div>
        </div>
        <Badge tone={data.loggedToday > 0 ? 'green' : 'gray'}><Timer className="size-3" />{hrs(data.loggedToday)} logged today</Badge>
      </div>
      {data.items.length > 0 && (
        <div className="relative mt-4 flex gap-3 overflow-x-auto pb-1">
          {[...overdue, ...dueSoon].map((t) => {
            const due = dueLabel(t, today)
            return (
              <button key={t.id} type="button" onClick={() => onOpen(t.id)}
                className={cn('w-64 shrink-0 cursor-pointer rounded-2xl border bg-surface/80 p-3 text-left transition-all hover:-translate-y-0.5 hover:shadow-md',
                  t.delayed ? 'border-rose-200 dark:border-rose-500/30' : 'border-amber-200 dark:border-amber-500/30')}>
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-mono text-muted">{t.refNo}</span>
                  {due && <span className={cn('flex items-center gap-1', due.tone)}>{t.delayed ? <AlarmClock className="size-3" /> : <CalendarClock className="size-3" />}{due.text}</span>}
                </div>
                <div className="mt-1 line-clamp-2 text-sm font-semibold">{t.title}</div>
                <ProjectTag name={t.project} color={t.projectColor} className="mt-1.5" />
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

// ---------------- Board ----------------
function Board({ items, onOpen, onMove, dim }: { items: WorkTaskRow[]; onOpen: (id: number) => void; onMove: (id: number, s: WorkTaskStatus) => void; dim?: boolean }) {
  const [over, setOver] = useState<WorkTaskStatus | null>(null)
  const [dragging, setDragging] = useState<number | null>(null)
  const columns = useMemo(() => TASK_STATUSES.map((s) => ({ status: s, items: items.filter((t) => t.status === s) })), [items])
  const onDrop = (e: DragEvent, s: WorkTaskStatus) => {
    e.preventDefault()
    const id = Number(e.dataTransfer.getData('text/plain'))
    setOver(null); setDragging(null)
    if (id) onMove(id, s)
  }
  return (
    <div className={cn('flex gap-3 overflow-x-auto p-4', dim && 'opacity-60')}>
      {columns.map((c) => (
        <section key={c.status} aria-label={taskStatusLabel(c.status)}
          onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (over !== c.status) setOver(c.status) }}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null) }}
          onDrop={(e) => onDrop(e, c.status)}
          className={cn('flex w-72 shrink-0 flex-col rounded-2xl border bg-surface-2/50 transition-colors xl:w-auto xl:min-w-0 xl:flex-1',
            over === c.status ? 'border-brand-400 bg-brand-50/60 ring-4 ring-brand-500/10 dark:bg-brand-500/10' : 'border-border')}>
          <header className="flex items-center justify-between gap-2 px-3 pt-3 pb-2">
            <span className="flex items-center gap-2 text-sm font-semibold"><span className="size-2.5 rounded-full" style={{ background: taskStatusColor[c.status] }} />{taskStatusLabel(c.status)}</span>
            <span className="rounded-full bg-surface px-2 py-0.5 text-xs font-semibold text-muted tabular ring-1 ring-border">{c.items.length}</span>
          </header>
          <div className="flex max-h-[68vh] min-h-32 flex-col gap-2 overflow-y-auto px-2 pb-2">
            {c.items.length === 0 && <div className="grid flex-1 place-items-center rounded-xl border border-dashed border-border py-6 text-xs text-muted">Drop here</div>}
            {c.items.map((t) => (
              <TaskCard key={t.id} t={t} onOpen={() => onOpen(t.id)} dragging={dragging === t.id}
                onDragStart={(e) => { e.dataTransfer.setData('text/plain', String(t.id)); e.dataTransfer.effectAllowed = 'move'; setDragging(t.id) }}
                onDragEnd={() => { setDragging(null); setOver(null) }} />
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}

function TaskCard({ t, onOpen, onDragStart, onDragEnd, dragging }: { t: WorkTaskRow; onOpen: () => void; onDragStart: (e: DragEvent) => void; onDragEnd: () => void; dragging: boolean }) {
  const { today } = useNow()
  const due = dueLabel(t, today)
  return (
    <article draggable onDragStart={onDragStart} onDragEnd={onDragEnd} onClick={onOpen} tabIndex={0}
      onKeyDown={(e) => { if (e.key === 'Enter') onOpen() }}
      className={cn('group cursor-grab rounded-xl border border-border bg-surface p-3 shadow-[0_1px_2px_rgb(14_16_36/0.05)] transition-all hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-md active:cursor-grabbing dark:hover:border-brand-500/30',
        dragging && 'rotate-1 opacity-50', t.delayed && 'border-l-4 border-l-rose-500')}>
      <div className="flex items-center justify-between gap-2">
        <ProjectTag name={t.projectCode} color={t.projectColor} />
        {t.priority !== 'General' && <TaskPriorityBadge p={t.priority} />}
      </div>
      <h4 className="mt-1.5 line-clamp-3 text-sm leading-snug font-semibold group-hover:text-brand-700 dark:group-hover:text-brand-300">{t.title}</h4>
      <div className="mt-1 text-[11px] text-muted"><span className="font-mono">{t.refNo}</span> · {humanize(t.category)}</div>
      {t.checklistTotal > 0 && (
        <div className="mt-2 flex items-center gap-2">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-white/5"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${(t.checklistDone / t.checklistTotal) * 100}%` }} /></div>
          <span className="text-[10px] text-muted tabular">{t.checklistDone}/{t.checklistTotal}</span>
        </div>
      )}
      <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-2 text-muted">
          {due && <span className={cn('flex items-center gap-1', due.tone)}><CalendarClock className="size-3" />{due.text}</span>}
          {t.comments > 0 && <span className="flex items-center gap-0.5"><MessageSquare className="size-3" />{t.comments}</span>}
          {t.actualHours > 0 && <span className="flex items-center gap-0.5"><Timer className="size-3" />{hrs(t.actualHours)}</span>}
        </div>
        {t.assignee ? <Avatar name={t.assignee} id={t.assigneeId ?? 0} size="xs" /> : <span className="text-amber-600">Unassigned</span>}
      </div>
    </article>
  )
}

// ---------------- List ----------------
function TaskTable({ items, onOpen, dim }: { items: WorkTaskRow[]; onOpen: (id: number) => void; dim?: boolean }) {
  const { today } = useNow()
  return (
    <Table className={cn(dim && 'opacity-60')}>
      <thead><tr><Th>Task</Th><Th>Project</Th><Th>Assignee</Th><Th>Priority</Th><Th>Status</Th><Th>Target</Th><Th className="text-right">Hours</Th></tr></thead>
      <tbody>
        {items.map((t) => {
          const due = dueLabel(t, today)
          return (
            <tr key={t.id} onClick={() => onOpen(t.id)} className="cursor-pointer transition-colors hover:bg-brand-50/40 dark:hover:bg-white/[0.03]">
              <Td className="max-w-96">
                <div className="truncate font-medium">{t.title}</div>
                <div className="text-xs text-muted"><span className="font-mono">{t.refNo}</span> · {humanize(t.category)}{t.checklistTotal > 0 && ` · ☑ ${t.checklistDone}/${t.checklistTotal}`}</div>
              </Td>
              <Td><ProjectTag name={t.project} color={t.projectColor} /></Td>
              <Td>{t.assignee ? <span className="flex items-center gap-2"><Avatar name={t.assignee} id={t.assigneeId ?? 0} size="xs" /><span className="truncate">{t.assignee}</span></span> : <span className="text-xs text-amber-600">Unassigned</span>}</Td>
              <Td><TaskPriorityBadge p={t.priority} /></Td>
              <Td><TaskStatusBadge s={t.status} /></Td>
              <Td>{due ? <span className={cn('text-xs', due.tone)}>{due.text}</span> : <span className="text-xs text-muted">—</span>}</Td>
              <Td className="text-right text-xs tabular">{hrs(t.actualHours)} <span className="text-muted">/ {hrs(t.estimatedHours)}</span></Td>
            </tr>
          )
        })}
      </tbody>
    </Table>
  )
}
