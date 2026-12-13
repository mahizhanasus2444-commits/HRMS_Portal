import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import {
  ArrowRightLeft, CalendarDays, CheckSquare, Clock, History, ListChecks, MessageSquare, NotebookPen, Pencil, Plus, Send, Square, Timer, Trash2, X,
} from 'lucide-react'
import { api, type ApiError } from '../../lib/api'
import { useAction, useProjects } from '../../lib/queries'
import { useAuth } from '../../lib/auth'
import type { UpsertTask, WorkTaskCategory, WorkTaskDetail, WorkTaskPriority, WorkTaskStatus } from '../../lib/types/work'
import { cn, fmtDate, humanize } from '../../lib/utils'
import {
  Avatar, Badge, Button, ConfirmDialog, Drawer, ErrorState, Field, Input, Modal, Progress, Segmented, Select, Skeleton, Tabs, Textarea,
} from '../../components/ui'
import {
  EmployeePicker, KeyVal, ProjectTag, SectionTitle, TaskPriorityBadge, TaskStatusBadge, Timeline, type TimelineItem,
} from './components'
import { TASK_CATEGORIES, TASK_PRIORITIES, TASK_STATUSES, hrs, taskStatusLabel, useNow } from './shared'

const INVALIDATE = [['work', 'tasks']]

type DrawerTab = 'details' | 'checklist' | 'comments' | 'log' | 'history'

export function TaskDrawer({ id, onClose, onEdit }: { id: number | null; onClose: () => void; onEdit: (d: WorkTaskDetail) => void }) {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['work', 'tasks', 'detail', id], queryFn: () => api.get<WorkTaskDetail>(`/api/tasks/${id}`), enabled: id !== null,
  })
  const t = data?.task
  return (
    <Drawer open={id !== null} onClose={onClose} width="max-w-2xl"
      title={t ? <span className="flex items-center gap-2"><span className="font-mono text-xs text-muted">{t.refNo}</span><span className="line-clamp-1">{t.title}</span></span> : 'Task'}
      description={t ? <ProjectTag name={`${t.project} · ${humanize(t.category)}`} color={t.projectColor} /> : undefined}>
      {isLoading ? <div className="space-y-3"><Skeleton className="h-28" /><Skeleton className="h-10" /><Skeleton className="h-64" /></div>
        : error ? <ErrorState error={error} onRetry={refetch} />
        : data && <TaskBody key={data.task.id} d={data} onEdit={() => onEdit(data)} onDeleted={onClose} />}
    </Drawer>
  )
}

function TaskBody({ d, onEdit, onDeleted }: { d: WorkTaskDetail; onEdit: () => void; onDeleted: () => void }) {
  const t = d.task
  const [tab, setTab] = useState<DrawerTab>('details')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const comments = d.activity.filter((a) => a.kind === 'Comment')
  const changes = d.activity.filter((a) => a.kind === 'Change')
  const done = d.checklist.filter((c) => c.done).length

  const status = useAction((s: WorkTaskStatus) => api.post(`/api/tasks/${t.id}/status`, { status: s, note: null }), { success: (_, s) => `Moved to ${taskStatusLabel(s)}`, invalidate: INVALIDATE })
  const del = useAction(() => api.del(`/api/tasks/${t.id}`), { success: 'Task deleted', invalidate: INVALIDATE, onSuccess: onDeleted })
  const canMove = d.can.work

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-border bg-gradient-to-br from-brand-50/60 to-fuchsia-50/40 p-4 dark:from-brand-500/[0.07] dark:to-fuchsia-500/[0.04]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <TaskStatusBadge s={t.status} /><TaskPriorityBadge p={t.priority} />
            {t.delayed && <Badge tone="red" dot>Delayed</Badge>}
          </div>
          <div className="flex gap-1.5">
            {d.can.edit && <Button size="sm" variant="secondary" icon={<Pencil className="size-3.5" />} onClick={onEdit}>Edit</Button>}
            {d.can.delete && <Button size="icon" variant="ghost" aria-label="Delete task" onClick={() => setConfirmDelete(true)}><Trash2 className="size-4 text-rose-500" /></Button>}
          </div>
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
          <KeyVal label="Assignee">{t.assignee ? <span className="flex items-center gap-1.5"><Avatar name={t.assignee} id={t.assigneeId ?? 0} size="xs" />{t.assignee}</span> : <span className="text-amber-600">Unassigned</span>}</KeyVal>
          <KeyVal label="Assigned by">{t.assignedBy}</KeyVal>
          <KeyVal label="Category">{humanize(t.category)}</KeyVal>
          <KeyVal label="Start">{fmtDate(t.startDate)}</KeyVal>
          <KeyVal label="Target"><span className={cn(t.delayed && 'text-rose-600 dark:text-rose-400')}>{fmtDate(t.targetDate)}</span></KeyVal>
          <KeyVal label="Completed">{fmtDate(t.completedAt)}</KeyVal>
        </dl>
        <div className="mt-4">
          <div className="mb-1 flex justify-between text-xs text-muted"><span>Effort: {hrs(t.actualHours)} logged of {hrs(t.estimatedHours)} estimated</span>
            {t.estimatedHours > 0 && <span className={cn(t.actualHours > t.estimatedHours && 'font-medium text-rose-600')}>{Math.round((t.actualHours / t.estimatedHours) * 100)}%</span>}</div>
          <Progress value={t.actualHours} max={Math.max(t.estimatedHours, t.actualHours, 1)} color={t.actualHours > t.estimatedHours ? '#f43f5e' : undefined} />
        </div>
        {canMove && (
          <div className="mt-4 flex flex-wrap gap-1.5">
            {TASK_STATUSES.filter((s) => s !== t.status && (s !== 'Closed' || d.can.edit)).map((s) => (
              <Button key={s} size="sm" variant="outline" disabled={status.isPending} onClick={() => status.mutate(s)} icon={<ArrowRightLeft className="size-3" />}>{taskStatusLabel(s)}</Button>
            ))}
          </div>
        )}
      </div>

      {d.meeting && (
        <Link to="/tasks/notes" className="flex items-center gap-2 rounded-xl border border-border bg-surface-2/60 px-3 py-2 text-sm hover:border-brand-300">
          <NotebookPen className="size-4 text-brand-500" />From meeting <b className="font-semibold">{d.meeting.title}</b><span className="text-muted">· {fmtDate(d.meeting.date)}</span>
        </Link>
      )}

      <Tabs value={tab} onChange={setTab} tabs={[
        { value: 'details', label: 'Details' },
        { value: 'checklist', label: <span className="flex items-center gap-1.5"><ListChecks className="size-3.5" />Checklist {d.checklist.length > 0 && <span className="text-xs text-muted">{done}/{d.checklist.length}</span>}</span> },
        { value: 'comments', label: 'Comments', count: comments.length },
        { value: 'log', label: 'Work log', count: d.logs.length },
        { value: 'history', label: 'History' },
      ]} />

      {tab === 'details' && (
        <div>
          <SectionTitle>Description</SectionTitle>
          {d.details ? <p className="text-sm leading-relaxed whitespace-pre-wrap">{d.details}</p> : <p className="text-sm text-muted italic">No description.</p>}
        </div>
      )}
      {tab === 'checklist' && <Checklist d={d} />}
      {tab === 'comments' && <Comments d={d} />}
      {tab === 'log' && <WorkLog d={d} />}
      {tab === 'history' && (
        <Timeline items={changes.slice().reverse().map((a): TimelineItem => ({ id: a.id, icon: <History />, actor: a.actor, at: a.at, text: a.text }))} />
      )}

      <ConfirmDialog open={confirmDelete} onClose={() => setConfirmDelete(false)} onConfirm={() => del.mutate()} loading={del.isPending} tone="danger"
        title={`Delete ${t.refNo}?`} description="The task, its checklist, comments and work logs are removed permanently." confirmLabel="Delete task" />
    </div>
  )
}

function Checklist({ d }: { d: WorkTaskDetail }) {
  const base = `/api/tasks/${d.task.id}/checklist`
  const [text, setText] = useState('')
  const add = useAction((v: string) => api.post(base, { text: v }), { invalidate: INVALIDATE, onSuccess: () => setText('') })
  const toggle = useAction((v: { id: number; done: boolean }) => api.put(`${base}/${v.id}`, { done: v.done }), { invalidate: INVALIDATE })
  const remove = useAction((itemId: number) => api.del(`${base}/${itemId}`), { invalidate: INVALIDATE })
  const done = d.checklist.filter((c) => c.done).length
  return (
    <div className="space-y-3">
      {d.checklist.length > 0 && <div className="flex items-center gap-3"><Progress value={done} max={d.checklist.length} className="flex-1" /><span className="text-xs text-muted tabular">{done}/{d.checklist.length}</span></div>}
      <ul className="space-y-1">
        {d.checklist.map((c) => (
          <li key={c.id} className="group flex items-center gap-2 rounded-xl px-2 py-1.5 hover:bg-surface-2/70">
            <button type="button" disabled={!d.can.work} aria-label={c.done ? 'Mark not done' : 'Mark done'} onClick={() => toggle.mutate({ id: c.id, done: !c.done })}
              className="cursor-pointer text-brand-600 disabled:cursor-default dark:text-brand-300">
              {c.done ? <CheckSquare className="size-4.5" /> : <Square className="size-4.5 text-muted" />}
            </button>
            <span className={cn('flex-1 text-sm', c.done && 'text-muted line-through')}>{c.text}</span>
            {d.can.work && <button type="button" aria-label="Remove item" onClick={() => remove.mutate(c.id)} className="cursor-pointer rounded p-1 text-muted opacity-0 group-hover:opacity-100 hover:text-rose-600"><X className="size-3.5" /></button>}
          </li>
        ))}
      </ul>
      {d.checklist.length === 0 && <p className="text-sm text-muted">Break the task into steps to track progress.</p>}
      {d.can.work && (
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) add.mutate(text.trim()) }}>
          <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Add a checklist item…" maxLength={400} />
          <Button type="submit" variant="secondary" icon={<Plus className="size-4" />} disabled={!text.trim()} loading={add.isPending}>Add</Button>
        </form>
      )}
    </div>
  )
}

function Comments({ d }: { d: WorkTaskDetail }) {
  const [text, setText] = useState('')
  const post = useAction((v: string) => api.post(`/api/tasks/${d.task.id}/comments`, { text: v }), { invalidate: INVALIDATE, onSuccess: () => setText('') })
  const items = d.activity.filter((a) => a.kind === 'Comment').map((a): TimelineItem => ({ id: a.id, icon: <MessageSquare />, actor: a.actor, actorId: a.actorId, at: a.at, text: a.text, bubble: true }))
  return (
    <div className="space-y-4">
      <Timeline items={items} />
      <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) post.mutate(text.trim()) }}>
        <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} className="min-h-11" placeholder="Write a comment… (Ctrl+Enter to send)"
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) e.currentTarget.form?.requestSubmit() }} />
        <Button type="submit" size="icon" aria-label="Send" disabled={!text.trim()} loading={post.isPending}><Send className="size-4" /></Button>
      </form>
    </div>
  )
}

function WorkLog({ d }: { d: WorkTaskDetail }) {
  const { user } = useAuth()
  const { today } = useNow()
  const [f, setF] = useState({ date: today, hours: '1', note: '' })
  const [err, setErr] = useState<ApiError | null>(null)
  const add = useAction((v: typeof f) => api.post(`/api/tasks/${d.task.id}/logs`, { date: v.date, hours: Number(v.hours), note: v.note || null }), {
    success: 'Work logged', invalidate: INVALIDATE, silentError: true, onSuccess: () => { setF({ ...f, hours: '1', note: '' }); setErr(null) },
  })
  const remove = useAction((logId: number) => api.del(`/api/tasks/${d.task.id}/logs/${logId}`), { success: 'Log removed', invalidate: INVALIDATE })
  const total = d.logs.reduce((s, l) => s + l.hours, 0)
  return (
    <div className="space-y-4">
      {d.can.work && (
        <form className="grid gap-2 rounded-2xl border border-border p-3 sm:grid-cols-[150px_90px_1fr_auto] sm:items-end"
          onSubmit={(e: FormEvent) => { e.preventDefault(); add.mutate(f, { onError: setErr }) }}>
          <Field label="Date" error={err?.field('date')}><Input type="date" value={f.date} max={today} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
          <Field label="Hours" error={err?.field('hours')}><Input type="number" min={0.25} max={16} step={0.25} value={f.hours} onChange={(e) => setF({ ...f, hours: e.target.value })} /></Field>
          <Field label="What did you do?"><Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} maxLength={1000} placeholder="Optional" /></Field>
          <Button type="submit" icon={<Timer className="size-4" />} loading={add.isPending}>Log</Button>
        </form>
      )}
      {d.logs.length === 0 ? <p className="text-sm text-muted">No work logged yet.</p> : (
        <div>
          <div className="mb-2 flex items-center justify-between text-xs text-muted"><span>{d.logs.length} entries</span><span className="font-semibold text-fg">{hrs(total)} total</span></div>
          <ul className="divide-y divide-border rounded-2xl border border-border">
            {d.logs.map((l) => (
              <li key={l.id} className="group flex items-center gap-3 px-3 py-2.5">
                <Avatar name={l.employee} id={l.employeeId} size="xs" />
                <div className="min-w-0 flex-1">
                  <div className="text-sm"><span className="font-medium">{l.employee}</span> <span className="text-muted">· {fmtDate(l.date, 'EEE, dd MMM')}</span></div>
                  {l.note && <div className="truncate text-xs text-muted">{l.note}</div>}
                </div>
                <span className="flex items-center gap-1 text-sm font-semibold tabular"><Clock className="size-3.5 text-muted" />{hrs(l.hours)}</span>
                {l.employeeId === user?.employeeId && (
                  <button type="button" aria-label="Remove log" onClick={() => remove.mutate(l.id)} className="cursor-pointer rounded p-1 text-muted opacity-0 group-hover:opacity-100 hover:text-rose-600"><Trash2 className="size-3.5" /></button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

// ---------------- Create / edit modal ----------------
interface TaskForm { projectId: number | ''; category: WorkTaskCategory; title: string; details: string; assigneeId: number | null; startDate: string; targetDate: string; estimatedHours: string; priority: WorkTaskPriority; status: WorkTaskStatus; checklist: string }

interface TaskModalProps { open: boolean; onClose: () => void; edit: WorkTaskDetail | null; onSaved?: (id: number) => void; defaults?: Partial<TaskForm> }

/** Mounted only while open, so each opening starts from fresh state (blank, or the task being edited). */
export function TaskModal(props: TaskModalProps) {
  return props.open ? <TaskFormModal key={props.edit?.task.id ?? 'new'} {...props} /> : null
}

function TaskFormModal({ onClose, edit, onSaved, defaults }: TaskModalProps) {
  const { user } = useAuth()
  const { today } = useNow()
  const { data: projects = [] } = useProjects()
  const [f, setF] = useState<TaskForm>(() => {
    if (edit) {
      const t = edit.task
      return { projectId: t.projectId, category: t.category, title: t.title, details: edit.details ?? '', assigneeId: t.assigneeId, startDate: t.startDate ?? '',
        targetDate: t.targetDate ?? '', estimatedHours: String(t.estimatedHours), priority: t.priority, status: t.status, checklist: '' }
    }
    return { projectId: '', category: 'Support', title: '', details: '', assigneeId: user?.employeeId ?? null, startDate: today, targetDate: '',
      estimatedHours: '4', priority: 'General', status: 'YetToStart', checklist: '', ...defaults }
  })
  const [err, setErr] = useState<ApiError | null>(null)

  const save = useAction((body: UpsertTask) => edit ? api.put(`/api/tasks/${edit.task.id}`, body).then(() => ({ id: edit.task.id, refNo: edit.task.refNo }))
    : api.post<{ id: number; refNo: string }>('/api/tasks', body), {
    success: (r) => edit ? 'Task updated' : `Task ${r.refNo} created`, invalidate: INVALIDATE, silentError: true,
    onSuccess: (r) => { onClose(); onSaved?.(r.id) },
  })
  const submit = (e: FormEvent) => {
    e.preventDefault(); setErr(null)
    save.mutate({
      projectId: Number(f.projectId) || 0, category: f.category, title: f.title, details: f.details || null, assigneeId: f.assigneeId,
      startDate: f.startDate || null, targetDate: f.targetDate || null, estimatedHours: Number(f.estimatedHours) || 0, priority: f.priority,
      status: edit ? f.status : f.status, checklist: edit ? null : f.checklist.split('\n').map((s) => s.trim()).filter(Boolean),
    }, { onError: setErr })
  }

  return (
    <Modal open onClose={onClose} size="lg" title={edit ? `Edit ${edit.task.refNo}` : 'New task'}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="task-form" loading={save.isPending}>{edit ? 'Save changes' : 'Create task'}</Button></>}>
      <form id="task-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label="Title" required className="sm:col-span-2" error={err?.field('title')}>
          <Input autoFocus value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} maxLength={300} placeholder="What needs to be done?" />
        </Field>
        <Field label="Project" required error={err?.field('projectId')}>
          <Select value={f.projectId} onChange={(e) => setF({ ...f, projectId: e.target.value ? Number(e.target.value) : '' })}>
            <option value="">Select project…</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </Field>
        <Field label="Category">
          <Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value as WorkTaskCategory })}>
            {TASK_CATEGORIES.map((c) => <option key={c} value={c}>{humanize(c)}</option>)}
          </Select>
        </Field>
        <Field label="Assignee" error={err?.field('assigneeId')} hint="Managers can assign to their team; everyone can assign to themselves.">
          <EmployeePicker value={f.assigneeId} onChange={(id) => setF({ ...f, assigneeId: id })} placeholder="Unassigned" />
        </Field>
        <Field label="Priority">
          <Segmented size="sm" value={f.priority} onChange={(priority) => setF({ ...f, priority })} options={TASK_PRIORITIES.map((p) => ({ value: p, label: p }))} />
        </Field>
        <Field label="Start date"><Input type="date" value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} /></Field>
        <Field label="Target date" error={err?.field('targetDate')}><Input type="date" value={f.targetDate} min={f.startDate || undefined} onChange={(e) => setF({ ...f, targetDate: e.target.value })} /></Field>
        <Field label="Estimated hours" error={err?.field('estimatedHours')}><Input type="number" min={0} step={0.5} value={f.estimatedHours} onChange={(e) => setF({ ...f, estimatedHours: e.target.value })} /></Field>
        {edit && (
          <Field label="Status">
            <Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as WorkTaskStatus })}>
              {TASK_STATUSES.map((s) => <option key={s} value={s}>{taskStatusLabel(s)}</option>)}
            </Select>
          </Field>
        )}
        <Field label="Details" className="sm:col-span-2"><Textarea value={f.details} onChange={(e) => setF({ ...f, details: e.target.value })} rows={4} maxLength={4000} placeholder="Context, acceptance criteria, links…" /></Field>
        {!edit && (
          <Field label="Checklist" className="sm:col-span-2" hint="One item per line (optional).">
            <Textarea value={f.checklist} onChange={(e) => setF({ ...f, checklist: e.target.value })} rows={3} placeholder={'Analyse requirement\nCode review\nDeploy to UAT'} />
          </Field>
        )}
        {err && !['title', 'projectId', 'assigneeId', 'targetDate', 'estimatedHours'].some((k) => err.field(k)) && <p className="text-sm text-rose-600 sm:col-span-2">{err.message}</p>}
        {f.targetDate && f.targetDate < today && !edit && (
          <p className="flex items-center gap-1.5 text-xs text-amber-600 sm:col-span-2"><CalendarDays className="size-3.5" />The target date is in the past — the task will show as delayed.</p>
        )}
      </form>
    </Modal>
  )
}
