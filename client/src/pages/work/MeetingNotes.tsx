import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import {
  ArrowUpRight, CalendarDays, CheckCircle2, Circle, ListPlus, NotebookPen, Pencil, Plus, Search, SquareArrowOutUpRight, Trash2, Users, Wand2, X,
} from 'lucide-react'
import { api, qs, type ApiError } from '../../lib/api'
import { useAction, useProjects } from '../../lib/queries'
import { useAuth } from '../../lib/auth'
import type { MeetingDetail, MeetingPoint, MeetingRow, UpsertMeeting, WorkTaskCategory, WorkTaskPriority } from '../../lib/types/work'
import { cn, fmtDate, humanize } from '../../lib/utils'
import {
  Avatar, AvatarStack, Badge, Button, Card, ConfirmDialog, EmptyState, ErrorState, Field, Input, Modal, PageHeader, Segmented, Select, Skeleton, Textarea, useDebounced,
} from '../../components/ui'
import { EmployeePicker, PeopleMultiPicker, ProjectTag, SectionTitle, TaskStatusBadge } from './components'
import { TASK_CATEGORIES, TASK_PRIORITIES, useNow } from './shared'

type Filter = 'all' | 'open' | 'mine'

export default function MeetingNotes() {
  const [params, setParams] = useSearchParams()
  const selectedId = params.get('id') ? Number(params.get('id')) : null
  const select = (id: number | null) => setParams((p) => { const n = new URLSearchParams(p); if (id === null) n.delete('id'); else n.set('id', String(id)); return n }, { replace: true })
  const [filter, setFilter] = useState<Filter>('all')
  const [projectId, setProjectId] = useState('')
  const [search, setSearch] = useState('')
  const q = useDebounced(search)
  const [editor, setEditor] = useState<{ open: boolean; note: MeetingDetail['note'] | null }>({ open: false, note: null })
  const { data: projects = [] } = useProjects(true)

  // ?new=1 (from quick-create) opens the editor once, then the param is cleared.
  const wantsNew = params.get('new') === '1'
  if (wantsNew && !editor.open) setEditor({ open: true, note: null })
  useEffect(() => {
    if (wantsNew) setParams((p) => { const n = new URLSearchParams(p); n.delete('new'); return n }, { replace: true })
  }, [wantsNew, setParams])

  const list = useQuery({
    queryKey: ['work', 'meetings', 'list', filter, projectId, q],
    queryFn: () => api.get<MeetingRow[]>(`/api/meetings${qs({ filter: filter === 'all' ? '' : filter, projectId, q })}`),
  })
  const items = useMemo(() => list.data ?? [], [list.data])
  const activeId = selectedId ?? items[0]?.id ?? null

  return (
    <div className="space-y-6">
      <PageHeader icon={<NotebookPen />} title="Meeting notes" subtitle="Capture decisions and action points — and turn them into tracked tasks."
        actions={<Button icon={<Plus className="size-4" />} onClick={() => setEditor({ open: true, note: null })}>New meeting notes</Button>} />

      <div className="grid gap-6 lg:grid-cols-[minmax(300px,380px)_1fr]">
        <Card className="flex flex-col overflow-hidden lg:max-h-[calc(100vh-220px)]">
          <div className="space-y-2 border-b border-border p-3">
            <Input icon={<Search />} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search meetings or points…" />
            <div className="flex flex-wrap items-center gap-2">
              <Segmented size="sm" value={filter} onChange={setFilter} options={[{ value: 'all', label: 'All' }, { value: 'open', label: 'Open items' }, { value: 'mine', label: 'My actions' }]} />
              <Select className="h-8 flex-1 text-xs" value={projectId} onChange={(e) => setProjectId(e.target.value)} aria-label="Project">
                <option value="">All projects</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select>
            </div>
          </div>
          <div className="flex-1 overflow-y-auto">
            {list.isLoading ? <div className="space-y-2 p-3">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-20" />)}</div>
              : list.error ? <ErrorState error={list.error} onRetry={list.refetch} />
              : items.length === 0 ? <EmptyState icon={<NotebookPen />} title="No meeting notes" description={filter === 'mine' ? 'You have no open action points.' : 'Record your next meeting to keep action items from slipping.'} />
              : (
                <ul className="divide-y divide-border">
                  {items.map((m) => (
                    <li key={m.id}>
                      <button type="button" onClick={() => select(m.id)}
                        className={cn('block w-full cursor-pointer px-4 py-3 text-left transition-colors', activeId === m.id ? 'bg-brand-50/70 dark:bg-brand-500/10' : 'hover:bg-surface-2/60')}>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="truncate font-semibold">{m.title}</div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted">
                              <span className="flex items-center gap-1"><CalendarDays className="size-3" />{fmtDate(m.date, 'EEE, dd MMM')}</span>
                              {m.project && <ProjectTag name={m.project} color={m.projectColor} />}
                            </div>
                          </div>
                          {m.myOpenPoints > 0 && <Badge tone="amber">{m.myOpenPoints} for you</Badge>}
                        </div>
                        <div className="mt-2 flex items-center justify-between">
                          <AvatarStack people={m.attendees} max={4} />
                          <span className="text-xs text-muted tabular">{m.points - m.openPoints}/{m.points} done{m.linkedTasks > 0 && ` · ${m.linkedTasks} tasks`}</span>
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
          </div>
        </Card>

        {activeId ? <MeetingView id={activeId} onEdit={(n) => setEditor({ open: true, note: n })} onDeleted={() => select(null)} />
          : !list.isLoading && <Card><EmptyState icon={<NotebookPen />} title="Select a meeting" description="Pick a meeting on the left to see its discussion points." /></Card>}
      </div>

      <MeetingEditor open={editor.open} note={editor.note} onClose={() => setEditor({ open: false, note: null })} onSaved={(id) => select(id)} />
    </div>
  )
}

function MeetingView({ id, onEdit, onDeleted }: { id: number; onEdit: (n: MeetingDetail['note']) => void; onDeleted: () => void }) {
  const { user } = useAuth()
  const { today } = useNow()
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['work', 'meetings', 'detail', id], queryFn: () => api.get<MeetingDetail>(`/api/meetings/${id}`) })
  const [convert, setConvert] = useState<MeetingPoint | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const toggle = useAction((p: MeetingPoint) => api.post(`/api/meetings/points/${p.id}/status`, { status: p.status === 'Open' ? 'Done' : 'Open' }), { invalidate: [['work', 'meetings']] })
  const del = useAction(() => api.del(`/api/meetings/${id}`), { success: 'Meeting notes deleted', invalidate: [['work', 'meetings']], onSuccess: onDeleted })

  if (isLoading) return <Card className="space-y-3 p-6"><Skeleton className="h-8 w-2/3" /><Skeleton className="h-20" /><Skeleton className="h-48" /></Card>
  if (error || !data) return <Card><ErrorState error={error} onRetry={refetch} /></Card>
  const n = data.note
  const done = n.points.filter((p) => p.status === 'Done').length

  return (
    <Card className="overflow-hidden">
      <div className="border-b border-border bg-gradient-to-br from-brand-50/70 via-transparent to-fuchsia-50/50 p-5 sm:p-6 dark:from-brand-500/[0.07] dark:to-fuchsia-500/[0.04]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
              <span className="flex items-center gap-1"><CalendarDays className="size-3.5" />{fmtDate(n.date, 'EEEE, dd MMM yyyy')}</span>
              {n.project && <ProjectTag name={n.project} color={n.projectColor} />}
            </div>
            <h2 className="font-display mt-1 text-xl font-extrabold tracking-tight">{n.title}</h2>
            <p className="mt-0.5 text-xs text-muted">Notes by {n.createdBy}</p>
          </div>
          {data.can.edit && (
            <div className="flex gap-1.5">
              <Button size="sm" variant="secondary" icon={<Pencil className="size-3.5" />} onClick={() => onEdit(n)}>Edit</Button>
              <Button size="icon" variant="ghost" aria-label="Delete" onClick={() => setConfirmDelete(true)}><Trash2 className="size-4 text-rose-500" /></Button>
            </div>
          )}
        </div>
        {n.summary && <p className="mt-3 text-sm leading-relaxed whitespace-pre-wrap">{n.summary}</p>}
        <div className="mt-4">
          <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.1em] text-muted uppercase"><Users className="size-3.5" />Attendees ({n.attendees.length})</div>
          <div className="flex flex-wrap gap-1.5">
            {n.attendees.map((a) => (
              <span key={a.id} className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface/80 py-0.5 pr-2.5 pl-0.5 text-xs" title={a.designation}>
                <Avatar name={a.name} id={a.id} size="xs" />{a.name}
              </span>
            ))}
          </div>
        </div>
      </div>

      <div className="p-5 sm:p-6">
        <SectionTitle action={<span className="text-xs text-muted tabular">{done}/{n.points.length} done</span>}>Discussion points</SectionTitle>
        {n.points.length === 0 ? <p className="text-sm text-muted">No points recorded.</p> : (
          <ol className="space-y-2">
            {n.points.map((p, i) => {
              const canToggle = data.can.edit || p.responsibleId === user?.employeeId
              const overdue = p.status === 'Open' && p.targetDate && p.targetDate < today
              return (
                <li key={p.id} className={cn('flex gap-3 rounded-2xl border border-border p-3 transition-colors', p.status === 'Done' && 'bg-surface-2/50')}>
                  <button type="button" disabled={!canToggle || toggle.isPending} onClick={() => toggle.mutate(p)} aria-label={p.status === 'Done' ? 'Reopen point' : 'Mark done'}
                    className="mt-0.5 cursor-pointer text-muted hover:text-emerald-600 disabled:cursor-default">
                    {p.status === 'Done' ? <CheckCircle2 className="size-5 text-emerald-500" /> : <Circle className="size-5" />}
                  </button>
                  <div className="min-w-0 flex-1">
                    <p className={cn('text-sm', p.status === 'Done' && 'text-muted line-through')}><span className="mr-1.5 font-mono text-xs text-muted">{i + 1}.</span>{p.point}</p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                      {p.responsible ? <span className="flex items-center gap-1"><Avatar name={p.responsible} id={p.responsibleId ?? 0} size="xs" />{p.responsible}</span> : <span>No owner</span>}
                      {p.targetDate && <span className={cn(overdue && 'font-medium text-rose-600 dark:text-rose-400')}>Target {fmtDate(p.targetDate, 'dd MMM')}</span>}
                      {p.taskId && (
                        <Link to={`/tasks?task=${p.taskId}`} className="flex items-center gap-1 font-medium text-brand-600 hover:underline dark:text-brand-300">
                          <SquareArrowOutUpRight className="size-3" />{p.taskRef}
                        </Link>
                      )}
                      {p.taskStatus && <TaskStatusBadge s={p.taskStatus} />}
                    </div>
                  </div>
                  {!p.taskId && data.can.convert && p.status === 'Open' && (
                    <Button size="sm" variant="outline" className="self-start" icon={<Wand2 className="size-3.5" />} onClick={() => setConvert(p)}>Convert to task</Button>
                  )}
                </li>
              )
            })}
          </ol>
        )}
      </div>

      <ConvertDialog point={convert} defaultProjectId={n.projectId} onClose={() => setConvert(null)} />
      <ConfirmDialog open={confirmDelete} onClose={() => setConfirmDelete(false)} onConfirm={() => del.mutate()} loading={del.isPending} tone="danger"
        title="Delete these meeting notes?" description="Linked tasks are kept." confirmLabel="Delete" />
    </Card>
  )
}

interface ConvertProps { point: MeetingPoint | null; defaultProjectId: number | null; onClose: () => void }

/** Mounted only while a point is selected, so each opening starts from that point's defaults. */
function ConvertDialog(props: ConvertProps) {
  return props.point ? <ConvertForm key={props.point.id} {...props} point={props.point} /> : null
}

function ConvertForm({ point, defaultProjectId, onClose }: ConvertProps & { point: MeetingPoint }) {
  const { data: projects = [] } = useProjects()
  const [f, setF] = useState({ projectId: (defaultProjectId ?? '') as number | '', category: 'Planning' as WorkTaskCategory, priority: 'General' as WorkTaskPriority,
    targetDate: point.targetDate ?? '', estimatedHours: '4' })
  const [err, setErr] = useState<ApiError | null>(null)
  const go = useAction((v: typeof f) => api.post<{ id: number; refNo: string }>(`/api/meetings/points/${point.id}/convert`, {
    projectId: v.projectId || null, category: v.category, priority: v.priority, targetDate: v.targetDate || null, estimatedHours: Number(v.estimatedHours) || 0,
  }), { success: (r) => `Task ${r.refNo} created`, invalidate: [['work', 'meetings'], ['work', 'tasks']], silentError: true, onSuccess: onClose })
  const submit = (e: FormEvent) => { e.preventDefault(); go.mutate(f, { onError: setErr }) }
  return (
    <Modal open onClose={onClose} title="Convert to task" description={point.point} size="md"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="convert-form" loading={go.isPending} icon={<ArrowUpRight className="size-4" />}>Create task</Button></>}>
      <form id="convert-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label="Project" required error={err?.field('projectId')}>
          <Select value={f.projectId} onChange={(e) => setF({ ...f, projectId: e.target.value ? Number(e.target.value) : '' })}>
            <option value="">Select…</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </Field>
        <Field label="Category">
          <Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value as WorkTaskCategory })}>
            {TASK_CATEGORIES.map((c) => <option key={c} value={c}>{humanize(c)}</option>)}
          </Select>
        </Field>
        <Field label="Priority">
          <Select value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value as WorkTaskPriority })}>
            {TASK_PRIORITIES.map((p) => <option key={p}>{p}</option>)}
          </Select>
        </Field>
        <Field label="Target date"><Input type="date" value={f.targetDate} onChange={(e) => setF({ ...f, targetDate: e.target.value })} /></Field>
        <Field label="Estimated hours"><Input type="number" min={0} step={0.5} value={f.estimatedHours} onChange={(e) => setF({ ...f, estimatedHours: e.target.value })} /></Field>
        <p className="self-end text-xs text-muted sm:pb-2">Assigned to {point.responsible ?? 'nobody (point has no owner)'}.</p>
        {err && !err.field('projectId') && <p className="text-sm text-rose-600 sm:col-span-2">{err.message}</p>}
      </form>
    </Modal>
  )
}

type PointRow = UpsertMeeting['points'][number] & { key: string }
let keySeq = 0
const newPoint = (): PointRow => ({ key: `n${++keySeq}`, id: null, point: '', responsibleId: null, targetDate: null, status: 'Open' })

interface EditorProps { open: boolean; note: MeetingDetail['note'] | null; onClose: () => void; onSaved: (id: number) => void }

/** Mounted only while open, so each opening starts from fresh state. */
function MeetingEditor(props: EditorProps) {
  return props.open ? <MeetingEditorForm key={props.note?.id ?? 'new'} {...props} /> : null
}

function MeetingEditorForm({ note, onClose, onSaved }: EditorProps) {
  const { user } = useAuth()
  const { today } = useNow()
  const { data: projects = [] } = useProjects()
  const [f, setF] = useState(() => note
    ? { title: note.title, date: note.date, projectId: (note.projectId ?? '') as number | '', summary: note.summary ?? '', attendeeIds: note.attendees.map((a) => a.id) }
    : { title: '', date: today, projectId: '' as number | '', summary: '', attendeeIds: user ? [user.employeeId] : [] })
  const [points, setPoints] = useState<PointRow[]>(() => note
    ? note.points.map((p) => ({ key: `e${p.id}`, id: p.id, point: p.point, responsibleId: p.responsibleId, targetDate: p.targetDate, status: p.status }))
    : [newPoint(), newPoint()])
  const [err, setErr] = useState<ApiError | null>(null)

  const save = useAction((body: UpsertMeeting) => note ? api.put(`/api/meetings/${note.id}`, body).then(() => ({ id: note.id })) : api.post<{ id: number }>('/api/meetings', body), {
    success: note ? 'Meeting notes updated' : 'Meeting notes saved', invalidate: [['work', 'meetings']], silentError: true,
    onSuccess: (r) => { onClose(); onSaved(r.id) },
  })
  const submit = (e: FormEvent) => {
    e.preventDefault(); setErr(null)
    save.mutate({
      title: f.title, date: f.date, projectId: f.projectId || null, summary: f.summary || null, attendeeIds: f.attendeeIds,
      points: points.filter((p) => p.point.trim()).map(({ key: _key, ...p }) => p),
    }, { onError: setErr })
  }
  const upd = (key: string, patch: Partial<PointRow>) => setPoints((ps) => ps.map((p) => (p.key === key ? { ...p, ...patch } : p)))

  return (
    <Modal open onClose={onClose} size="xl" title={note ? 'Edit meeting notes' : 'New meeting notes'}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="meeting-form" loading={save.isPending}>Save notes</Button></>}>
      <form id="meeting-form" onSubmit={submit} className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-[1fr_160px_200px]">
          <Field label="Meeting title" required error={err?.field('title')}><Input autoFocus value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} maxLength={200} placeholder="e.g. Sprint planning" /></Field>
          <Field label="Date" required><Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
          <Field label="Project" error={err?.field('projectId')}>
            <Select value={f.projectId} onChange={(e) => setF({ ...f, projectId: e.target.value ? Number(e.target.value) : '' })}>
              <option value="">— None —</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </Field>
        </div>
        <Field label="Attendees" error={err?.field('attendeeIds')}><PeopleMultiPicker value={f.attendeeIds} onChange={(attendeeIds) => setF({ ...f, attendeeIds })} /></Field>
        <Field label="Summary"><Textarea value={f.summary} onChange={(e) => setF({ ...f, summary: e.target.value })} rows={2} maxLength={4000} placeholder="Key decisions and context" /></Field>

        <div>
          <SectionTitle action={<Button size="sm" variant="ghost" icon={<ListPlus className="size-3.5" />} onClick={() => setPoints((p) => [...p, newPoint()])}>Add point</Button>}>Discussion points</SectionTitle>
          <div className="space-y-2">
            {points.map((p, i) => (
              <div key={p.key} className="grid gap-2 rounded-2xl border border-border p-3 md:grid-cols-[24px_1fr_200px_150px_auto]">
                <span className="pt-2.5 font-mono text-xs text-muted">{i + 1}.</span>
                <Textarea value={p.point} onChange={(e) => upd(p.key, { point: e.target.value })} rows={1} className="min-h-10" placeholder="What was discussed / agreed?" maxLength={2000} />
                <EmployeePicker value={p.responsibleId} onChange={(id) => upd(p.key, { responsibleId: id })} placeholder="Responsible" />
                <Input type="date" value={p.targetDate ?? ''} onChange={(e) => upd(p.key, { targetDate: e.target.value || null })} aria-label="Target date" />
                <div className="flex items-center gap-1">
                  <Button size="icon" variant="ghost" aria-label={p.status === 'Done' ? 'Mark open' : 'Mark done'} onClick={() => upd(p.key, { status: p.status === 'Done' ? 'Open' : 'Done' })}>
                    {p.status === 'Done' ? <CheckCircle2 className="size-4 text-emerald-500" /> : <Circle className="size-4" />}
                  </Button>
                  <Button size="icon" variant="ghost" aria-label="Remove point" onClick={() => setPoints((ps) => ps.filter((x) => x.key !== p.key))}><X className="size-4" /></Button>
                </div>
              </div>
            ))}
            {points.length === 0 && <p className="text-sm text-muted">No points yet.</p>}
          </div>
        </div>
        {err && !err.field('title') && !err.field('projectId') && !err.field('attendeeIds') && <p className="text-sm text-rose-600">{err.message}</p>}
      </form>
    </Modal>
  )
}
