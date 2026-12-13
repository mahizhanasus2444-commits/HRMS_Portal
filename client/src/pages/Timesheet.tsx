import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useBlocker, useSearchParams } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { addDays, format, isSameMonth, isSameYear, startOfWeek } from 'date-fns'
import { toast } from 'sonner'
import {
  AlertTriangle, CalendarRange, Check, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Copy, History, Plus, RotateCcw, Save,
  Send, Trash2, Undo2, XCircle, Clock, PieChart,
} from 'lucide-react'
import {
  Badge, Button, Card, CardHeader, EmptyState, ErrorState, Input, Menu, MenuItem, Modal, PageHeader, Select, Skeleton, StatusBadge,
} from '../components/ui'
import { api, qs } from '../lib/api'
import { useAction, useProjects } from '../lib/queries'
import type { Project, TimesheetHistoryItem, TimesheetRow, TimesheetWeek } from '../lib/types'
import { cn, fmtDate, isoDate, minutesToHm, toDate } from '../lib/utils'

// ---------------------------------------------------------------- model

interface EditRow { key: string; projectId: number; project: string; color: string; task: string; hours: string[] }
interface SaveRow { projectId: number; task: string; hours: number[] }

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const MAX_DAY = 12
let seq = 0
const newKey = () => `row-${++seq}`
const emptyHours = () => Array.from({ length: 7 }, () => '')
const blankRow = (): EditRow => ({ key: newKey(), projectId: 0, project: '', color: '#94a3b8', task: '', hours: emptyHours() })

const num = (s: string) => {
  const n = parseFloat(s)
  return Number.isFinite(n) ? n : 0
}
/** Clamp to 0–24 and snap to quarter hours. */
const normalize = (s: string) => {
  if (s.trim() === '') return ''
  const n = Math.round(Math.min(24, Math.max(0, num(s))) * 4) / 4
  return n === 0 ? '' : String(n)
}
const fmtH = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, ''))
const fromRow = (r: TimesheetRow): EditRow => ({
  key: newKey(), projectId: r.projectId, project: r.project, color: r.color, task: r.task, hours: r.hours.map((h) => (h ? String(h) : '')),
})
const toEdit = (w: TimesheetWeek) => w.rows.map(fromRow)
const isBlank = (r: EditRow) => !r.projectId && !r.task.trim() && r.hours.every((h) => num(h) === 0)
const rowTotal = (r: EditRow) => r.hours.reduce((a, h) => a + num(h), 0)
const toPayload = (rows: EditRow[]): SaveRow[] =>
  rows.filter((r) => r.projectId > 0).map((r) => ({ projectId: r.projectId, task: r.task.trim(), hours: r.hours.map(num) }))
const signature = (rows: EditRow[]) =>
  JSON.stringify(rows.filter((r) => !isBlank(r)).map((r) => [r.projectId, r.task.trim(), r.hours.map(num)]))
const dupKey = (r: { projectId: number; task: string }) => `${r.projectId}|${r.task.trim().toLowerCase()}`

const mondayOf = (d: Date) => startOfWeek(d, { weekStartsOn: 1 })
function weekLabel(startIso: string) {
  const s = toDate(startIso)!
  const e = addDays(s, 6)
  if (isSameMonth(s, e)) return `${format(s, 'd')} – ${format(e, 'd MMM yyyy')}`
  if (isSameYear(s, e)) return `${format(s, 'd MMM')} – ${format(e, 'd MMM yyyy')}`
  return `${format(s, 'd MMM yyyy')} – ${format(e, 'd MMM yyyy')}`
}
const fetchWeek = (start: string) => api.get<TimesheetWeek>(`/api/timesheets/week${qs({ start })}`)

// ---------------------------------------------------------------- page

export default function Timesheet() {
  const qc = useQueryClient()
  const [params, setParams] = useSearchParams()
  const [now] = useState(() => new Date())
  const thisWeek = isoDate(mondayOf(now))
  const maxWeek = isoDate(addDays(toDate(thisWeek)!, 7))
  const paramDate = toDate(/^\d{4}-\d{2}-\d{2}$/.test(params.get('week') ?? '') ? params.get('week') : null)
  const weekStart = paramDate && !Number.isNaN(paramDate.getTime()) ? isoDate(mondayOf(paramDate)) : thisWeek
  const weekDates = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(toDate(weekStart)!, i)), [weekStart])
  const todayIso = isoDate(now)

  const goWeek = (iso: string) => {
    const next = new URLSearchParams(params)
    if (iso === thisWeek) next.delete('week')
    else next.set('week', iso)
    setParams(next)
  }
  const shiftWeek = (n: number) => goWeek(isoDate(addDays(toDate(weekStart)!, 7 * n)))

  const week = useQuery({ queryKey: ['timesheet', 'week', weekStart], queryFn: () => fetchWeek(weekStart) })
  const history = useQuery({ queryKey: ['timesheet', 'history'], queryFn: () => api.get<TimesheetHistoryItem[]>('/api/timesheets/history') })
  const projects = useProjects()
  const data = week.data

  // ----- draft state (kept separate from server data so refetches never clobber unsaved edits)
  const [rows, setRows] = useState<EditRow[]>([])
  const [draftSrc, setDraftSrc] = useState<TimesheetWeek | null>(null)
  const [showErrors, setShowErrors] = useState(false)
  const baseline = useMemo(() => (draftSrc ? signature(toEdit(draftSrc)) : '[]'), [draftSrc])
  const currentSig = signature(rows)
  const dirty = !!draftSrc && draftSrc.weekStart === weekStart && draftSrc.canEdit && currentSig !== baseline

  if (data && data !== draftSrc && (!dirty || draftSrc?.weekStart !== data.weekStart)) {
    setDraftSrc(data)
    setRows(toEdit(data))
    setShowErrors(false)
  }

  const ready = !!data && draftSrc?.weekStart === data.weekStart
  const canEdit = !!data?.canEdit
  const rowsRef = useRef(rows)
  useEffect(() => { rowsRef.current = rows })

  // ----- derived totals
  const daily = useMemo(() => Array.from({ length: 7 }, (_, i) => rows.reduce((a, r) => a + num(r.hours[i]), 0)), [rows])
  const total = daily.reduce((a, b) => a + b, 0)
  const dupes = useMemo(() => {
    const seen = new Map<string, number>()
    rows.forEach((r) => { if (r.projectId) seen.set(dupKey(r), (seen.get(dupKey(r)) ?? 0) + 1) })
    return new Set([...seen].filter(([, c]) => c > 1).map(([k]) => k))
  }, [rows])

  const validate = (): string | null => {
    if (rows.some((r) => !r.projectId && rowTotal(r) > 0)) return 'Pick a project for every row with hours.'
    if (rows.some((r) => r.projectId && rowTotal(r) > 0 && !r.task.trim())) return 'Describe the task for every row with hours.'
    if (rows.some((r) => r.task.trim().length > 300)) return 'Task descriptions must be 300 characters or fewer.'
    if (dupes.size) return 'Two rows have the same project and task — merge them into one row.'
    if (daily.some((h) => h > 24)) return "A day can't have more than 24 hours."
    return null
  }

  // ----- mutations
  const saveM = useAction(
    (vars: { weekStart: string; rows: SaveRow[]; sig: string }) => api.put<TimesheetWeek>('/api/timesheets/week', { weekStart: vars.weekStart, rows: vars.rows }),
    {
      invalidate: [['timesheet', 'history'], ['dashboard']],
      onSuccess: (w, vars) => {
        qc.setQueryData(['timesheet', 'week', w.weekStart], w)
        setDraftSrc(w)
        // Only replace the grid if the user didn't keep typing while the save was in flight.
        if (signature(rowsRef.current) === vars.sig) { setRows(toEdit(w)); setShowErrors(false) }
      },
    },
  )
  const submitM = useAction(() => api.post('/api/timesheets/week/submit', { weekStart }), {
    success: 'Timesheet submitted for approval', invalidate: [['timesheet'], ['dashboard'], ['approvals']],
  })
  const recallM = useAction(() => api.post('/api/timesheets/week/recall', { weekStart }), {
    success: 'Timesheet recalled — you can edit it again', invalidate: [['timesheet'], ['dashboard'], ['approvals']],
  })

  const save = async (quiet = false) => {
    const err = validate()
    if (err) { setShowErrors(true); toast.error(err); return false }
    try {
      await saveM.mutateAsync({ weekStart, rows: toPayload(rows), sig: currentSig })
      if (!quiet) toast.success('Draft saved')
      return true
    } catch {
      return false // the error toast is shown by useAction; the user's edits stay in the grid
    }
  }

  const [confirmSubmit, setConfirmSubmit] = useState(false)
  const submit = async () => {
    if (dirty && !(await save(true))) return
    try {
      await submitM.mutateAsync()
      setConfirmSubmit(false)
    } catch { /* toast already shown */ }
  }
  const openSubmit = () => {
    const err = validate()
    if (err) { setShowErrors(true); toast.error(err); return }
    if (total <= 0) { toast.error('Add your hours before submitting.'); return }
    setConfirmSubmit(true)
  }

  // ----- keyboard save + unsaved-change guards
  const saveRef = useRef(save)
  useEffect(() => { saveRef.current = save })
  useEffect(() => {
    if (!canEdit) return
    const onKey = (e: globalThis.KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); void saveRef.current() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [canEdit])
  useEffect(() => {
    if (!dirty) return
    const onBeforeUnload = (e: BeforeUnloadEvent) => { e.preventDefault() }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [dirty])
  const blocker = useBlocker(({ currentLocation, nextLocation }) =>
    dirty && (currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search))

  // ----- row editing
  const tableRef = useRef<HTMLTableElement>(null)
  const focusKey = useRef<string | null>(null)
  useEffect(() => {
    if (!focusKey.current) return
    tableRef.current?.querySelector<HTMLElement>(`[data-project="${focusKey.current}"]`)?.focus()
    focusKey.current = null
  }, [rows])

  const update = (key: string, patch: Partial<EditRow>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)))
  const setHour = (key: string, i: number, v: string) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, hours: r.hours.map((h, j) => (j === i ? v : h)) } : r)))
  const addRow = () => {
    const r = blankRow()
    focusKey.current = r.key
    setRows((rs) => [...rs, r])
  }
  const removeRow = (key: string) => setRows((rs) => rs.filter((r) => r.key !== key))
  const discard = () => { if (draftSrc) { setRows(toEdit(draftSrc)); setShowErrors(false) } }

  const onHourKey = (e: KeyboardEvent<HTMLInputElement>, rowIdx: number, col: number) => {
    if (e.key !== 'Enter') return
    e.preventDefault()
    const target = tableRef.current?.querySelector<HTMLInputElement>(`[data-cell="${rowIdx + (e.shiftKey ? -1 : 1)}-${col}"]`)
    if (target) target.focus()
    else if (!e.shiftKey) addRow()
  }

  const copyLastWeek = async (withHours: boolean) => {
    const prev = isoDate(addDays(toDate(weekStart)!, -7))
    try {
      const w = await qc.fetchQuery({ queryKey: ['timesheet', 'week', prev], queryFn: () => fetchWeek(prev), staleTime: 30_000 })
      if (!w.rows.length) { toast.info('Last week has no entries to copy.'); return }
      const active = projects.data ? new Set(projects.data.filter((p) => p.isActive).map((p) => p.id)) : null
      const existing = new Set(rows.filter((r) => r.projectId).map(dupKey))
      const candidates = w.rows.filter((r) => !existing.has(dupKey(r)))
      const usable = candidates.filter((r) => !active || active.has(r.projectId))
      const skipped = candidates.length - usable.length
      if (!usable.length) {
        toast.info(skipped ? 'Last week only has rows for inactive projects.' : 'All of last week\'s rows are already in this week.')
        return
      }
      const copied = usable.map((r) => ({ ...fromRow(r), hours: withHours ? r.hours.map((h) => (h ? String(h) : '')) : emptyHours() }))
      setRows((rs) => [...rs.filter((r) => !isBlank(r)), ...copied])
      toast.success(`Copied ${copied.length} row${copied.length > 1 ? 's' : ''} from last week${withHours ? ' with hours' : ''}`
        + (skipped ? ` (${skipped} inactive project${skipped > 1 ? 's' : ''} skipped)` : ''))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not load last week')
    }
  }

  // ----- render
  const status = data?.status ?? 'Draft'
  const isEmptyWeek = data && !data.id && !data.rows.length
  const busy = saveM.isPending || submitM.isPending

  return (
    <div className="space-y-6">
      <PageHeader title="Timesheet" subtitle="Log the hours you spend on each project, then submit the week for approval."
        actions={
          <div className="flex items-center gap-1.5">
            <Button variant="secondary" size="icon" aria-label="Previous week" onClick={() => shiftWeek(-1)}><ChevronLeft className="size-4" /></Button>
            <div className="flex min-w-44 items-center justify-center gap-2 px-2 text-sm font-semibold tabular" aria-live="polite">
              <CalendarRange className="size-4 text-muted" />{weekLabel(weekStart)}
            </div>
            <Button variant="secondary" size="icon" aria-label="Next week" disabled={weekStart >= maxWeek} onClick={() => shiftWeek(1)}><ChevronRight className="size-4" /></Button>
            <Button variant="ghost" size="sm" disabled={weekStart === thisWeek} onClick={() => goWeek(thisWeek)}>This week</Button>
          </div>
        } />

      <div className="grid gap-6 2xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-4">
          {/* Status banners */}
          {data && status === 'Rejected' && (
            <Banner tone="red" icon={<XCircle />} title="Returned for changes"
              text={<>{data.reviewComment ? <>“{data.reviewComment}”</> : 'Please review and resubmit.'}{data.reviewedBy && <span className="opacity-75"> — {data.reviewedBy}{data.reviewedAt && `, ${fmtDate(data.reviewedAt, 'd MMM')}`}</span>}</>} />
          )}
          {data && status === 'Submitted' && (
            <Banner tone="blue" icon={<Send />} title="Waiting for approval"
              text={<>Submitted {data.submittedAt ? fmtDate(data.submittedAt, "d MMM 'at' h:mm a") : ''}. Recall it if you need to make changes.</>}
              action={<Button variant="secondary" size="sm" icon={<Undo2 className="size-3.5" />} loading={recallM.isPending} onClick={() => recallM.mutate()}>Recall</Button>} />
          )}
          {data && status === 'Approved' && (
            <Banner tone="green" icon={<CheckCircle2 />} title="Approved"
              text={<>{data.reviewedBy ? `Approved by ${data.reviewedBy}` : 'Approved'}{data.reviewedAt && ` on ${fmtDate(data.reviewedAt, 'd MMM yyyy')}`}{data.reviewComment && <> · “{data.reviewComment}”</>}</>} />
          )}

          <Card className="overflow-hidden">
            {/* Toolbar */}
            <div className="flex flex-col gap-3 border-b border-border px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-wrap items-center gap-2.5">
                {data ? <StatusBadge status={status} /> : <Skeleton className="h-5 w-16 rounded-full" />}
                <span className="text-sm text-muted"><span className="font-semibold text-fg tabular">{fmtH(total)}h</span> logged</span>
                {canEdit && (dirty ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-600 dark:text-amber-400" role="status">
                    <span className="size-1.5 rounded-full bg-amber-500" />Unsaved changes
                  </span>
                ) : saveM.isPending ? null : data?.id ? (
                  <span className="inline-flex items-center gap-1 text-xs text-muted" role="status"><Check className="size-3.5" />All changes saved</span>
                ) : null)}
              </div>
              {canEdit && (
                <div className="flex flex-wrap items-center gap-2">
                  <Menu align="right" trigger={({ onClick, open }) => (
                    <Button variant="ghost" size="sm" icon={<Copy className="size-3.5" />} onClick={onClick} aria-expanded={open} aria-haspopup="menu">
                      Copy last week<ChevronDown className="size-3.5" />
                    </Button>
                  )}>
                    {(close) => (
                      <>
                        <MenuItem icon={<Copy />} onClick={() => { close(); void copyLastWeek(false) }}>Projects &amp; tasks only</MenuItem>
                        <MenuItem icon={<Clock />} onClick={() => { close(); void copyLastWeek(true) }}>Projects, tasks &amp; hours</MenuItem>
                      </>
                    )}
                  </Menu>
                  {dirty && <Button variant="ghost" size="sm" icon={<RotateCcw className="size-3.5" />} onClick={discard}>Discard</Button>}
                  <Button variant="secondary" size="sm" icon={<Save className="size-3.5" />} loading={saveM.isPending && !confirmSubmit}
                    disabled={!dirty || busy} onClick={() => void save()} title="Save draft (Ctrl+S)">
                    Save draft
                  </Button>
                  <Button size="sm" icon={<Send className="size-3.5" />} disabled={busy || total <= 0} onClick={openSubmit}>Submit</Button>
                </div>
              )}
            </div>

            {week.error && !data ? <ErrorState error={week.error} onRetry={() => week.refetch()} />
              : !data || !ready ? <GridSkeleton />
              : !rows.length && !canEdit ? (
                <EmptyState icon={<Clock />} title="Nothing logged this week" description={isEmptyWeek ? 'No timesheet was created for this week.' : undefined} />
              ) : !rows.length ? (
                <EmptyState icon={<Clock />} title="No hours logged yet"
                  description="Add a row for each project and task you worked on, or start from last week's timesheet."
                  action={
                    <div className="flex flex-wrap justify-center gap-2">
                      <Button icon={<Plus className="size-4" />} onClick={addRow}>Add row</Button>
                      <Button variant="secondary" icon={<Copy className="size-4" />} onClick={() => void copyLastWeek(false)}>Copy last week</Button>
                    </div>
                  } />
              ) : (
                <div className="overflow-x-auto">
                  <table ref={tableRef} className="w-full min-w-[1040px] table-fixed border-separate border-spacing-0 text-sm">
                    <thead>
                      <tr className="text-xs text-muted">
                        <th scope="col" className="w-48 border-b border-border bg-surface-2 px-3 py-2.5 text-left font-medium uppercase tracking-wide">Project</th>
                        <th scope="col" className="border-b border-border bg-surface-2 px-3 py-2.5 text-left font-medium uppercase tracking-wide">Task</th>
                        {weekDates.map((d, i) => {
                          const isToday = isoDate(d) === todayIso
                          return (
                            <th key={i} scope="col" className={cn('w-[74px] border-b border-border px-1 py-2 text-center font-medium', i >= 5 ? 'bg-slate-100/70 dark:bg-slate-800/50' : 'bg-surface-2',
                              isToday && 'text-brand-600 dark:text-brand-300')}>
                              <div className="uppercase tracking-wide">{DAYS[i]}</div>
                              <div className={cn('mx-auto mt-0.5 grid size-6 place-items-center rounded-full text-[13px] tabular', isToday ? 'bg-brand-600 font-semibold text-white' : 'text-fg')}>{format(d, 'd')}</div>
                            </th>
                          )
                        })}
                        <th scope="col" className="w-20 border-b border-border bg-surface-2 px-3 py-2.5 text-right font-medium uppercase tracking-wide">Total</th>
                        {canEdit && <th scope="col" className="w-11 border-b border-border bg-surface-2"><span className="sr-only">Remove</span></th>}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r, ri) => (
                        <GridRow key={r.key} row={r} index={ri} canEdit={canEdit} projects={projects.data ?? []} showErrors={showErrors}
                          duplicate={!!r.projectId && dupes.has(dupKey(r))} todayIdx={weekDates.findIndex((d) => isoDate(d) === todayIso)}
                          onUpdate={update} onHour={setHour} onRemove={removeRow} onHourKey={onHourKey} />
                      ))}
                    </tbody>
                    <tfoot>
                      <tr>
                        <td colSpan={2} className="border-t border-border px-3 py-2.5">
                          {canEdit ? (
                            <Button variant="ghost" size="sm" icon={<Plus className="size-4" />} onClick={addRow} className="-ml-2">Add row</Button>
                          ) : <span className="text-xs font-medium text-muted uppercase">Daily total</span>}
                        </td>
                        {daily.map((h, i) => {
                          const over = h > 24
                          const warn = !over && h > MAX_DAY
                          return (
                            <td key={i} className={cn('border-t border-border px-1 py-2.5 text-center font-semibold tabular', i >= 5 && 'bg-slate-50/70 dark:bg-slate-800/30',
                              over ? 'text-rose-600 dark:text-rose-400' : warn ? 'text-amber-600 dark:text-amber-400' : h ? '' : 'text-muted')}>
                              {h ? fmtH(h) : '–'}
                            </td>
                          )
                        })}
                        <td className="border-t border-border px-3 py-2.5 text-right text-base font-semibold tabular">{fmtH(total)}</td>
                        {canEdit && <td className="border-t border-border" />}
                      </tr>
                      <tr>
                        <td colSpan={2} className="px-3 pb-3 text-xs text-muted">Clocked attendance</td>
                        {daily.map((h, i) => {
                          const att = data.attendanceMinutes[i] ?? 0
                          const over = h > 24
                          const exceeds = att > 0 && h * 60 > att + 5
                          const long = h > MAX_DAY
                          const tip = over ? 'More than 24 hours logged' : long ? `More than ${MAX_DAY}h logged in a day` : exceeds ? `Logged ${fmtH(h)}h but attendance shows ${minutesToHm(att)}` : undefined
                          return (
                            <td key={i} className={cn('px-1 pb-3 text-center text-[11px] leading-tight tabular', i >= 5 && 'bg-slate-50/70 dark:bg-slate-800/30')} title={tip}>
                              <span className={cn('inline-flex items-center gap-0.5', over ? 'text-rose-600 dark:text-rose-400' : (exceeds || long) ? 'font-medium text-amber-600 dark:text-amber-400' : 'text-muted')}>
                                {(over || exceeds || long) && <AlertTriangle className="size-3" aria-hidden />}
                                {att > 0 ? minutesToHm(att) : '—'}
                              </span>
                              {tip && <span className="sr-only">{tip}</span>}
                            </td>
                          )
                        })}
                        <td className="px-3 pb-3 text-right text-[11px] text-muted tabular">{minutesToHm(data.attendanceMinutes.reduce((a, b) => a + b, 0))}</td>
                        {canEdit && <td />}
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            {canEdit && rows.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-surface-2/50 px-4 py-2.5 text-xs text-muted">
                <span>Hours in 0.25 steps (15 min). <kbd className="rounded border border-border bg-surface px-1">Tab</kbd> moves across, <kbd className="rounded border border-border bg-surface px-1">Enter</kbd> moves down.</span>
                <span><kbd className="rounded border border-border bg-surface px-1">Ctrl</kbd>+<kbd className="rounded border border-border bg-surface px-1">S</kbd> saves the draft</span>
              </div>
            )}
          </Card>
        </div>

        {/* Side panel */}
        <div className="space-y-4">
          <Breakdown rows={rows} total={total} loading={!ready} />
          <HistoryPanel items={history.data} loading={history.isPending} error={history.error} current={weekStart} onPick={goWeek} />
        </div>
      </div>

      {/* Submit confirmation */}
      <Modal open={confirmSubmit} onClose={() => !busy && setConfirmSubmit(false)} size="sm" title="Submit timesheet?"
        description={`Week of ${weekLabel(weekStart)}`}
        footer={<>
          <Button variant="secondary" disabled={busy} onClick={() => setConfirmSubmit(false)}>Cancel</Button>
          <Button icon={<Send className="size-4" />} loading={busy} onClick={() => void submit()}>Submit for approval</Button>
        </>}>
        <div className="space-y-3 text-sm">
          <div className="flex items-center justify-between rounded-xl bg-surface-2 px-4 py-3">
            <span className="text-muted">Total hours</span>
            <span className="text-lg font-semibold tabular">{fmtH(total)}h</span>
          </div>
          {dirty && <p className="text-muted">Your unsaved changes will be saved first.</p>}
          <p className="text-muted">Your manager will be notified. You can recall the timesheet until it's reviewed.</p>
        </div>
      </Modal>

      {/* Unsaved-changes route guard */}
      <Modal open={blocker.state === 'blocked'} onClose={() => blocker.reset?.()} size="sm" title="You have unsaved changes"
        description="Your timesheet edits haven't been saved yet."
        footer={<>
          <Button variant="ghost" onClick={() => blocker.proceed?.()}>Discard</Button>
          <Button variant="secondary" onClick={() => blocker.reset?.()}>Keep editing</Button>
          <Button loading={saveM.isPending} icon={<Save className="size-4" />}
            onClick={async () => { if (await save()) blocker.proceed?.(); else blocker.reset?.() }}>Save &amp; continue</Button>
        </>}>
        <p className="text-sm text-muted">Save your draft before leaving, or discard the changes.</p>
      </Modal>
    </div>
  )
}

// ---------------------------------------------------------------- grid row

function GridRow({ row, index, canEdit, projects, showErrors, duplicate, todayIdx, onUpdate, onHour, onRemove, onHourKey }: {
  row: EditRow; index: number; canEdit: boolean; projects: Project[]; showErrors: boolean; duplicate: boolean; todayIdx: number
  onUpdate: (key: string, patch: Partial<EditRow>) => void
  onHour: (key: string, i: number, v: string) => void
  onRemove: (key: string) => void
  onHourKey: (e: KeyboardEvent<HTMLInputElement>, rowIdx: number, col: number) => void
}) {
  const t = rowTotal(row)
  const name = row.project || `Row ${index + 1}`
  const projectMissing = showErrors && !row.projectId && t > 0
  const taskMissing = showErrors && !!row.projectId && t > 0 && !row.task.trim()
  const inList = projects.some((p) => p.id === row.projectId)
  const cellBase = 'border-b border-border'

  if (!canEdit) {
    return (
      <tr className="transition-colors hover:bg-surface-2/50">
        <td className={cn(cellBase, 'px-3 py-2.5')}>
          <div className="flex min-w-0 items-center gap-2">
            <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: row.color }} aria-hidden />
            <span className="truncate font-medium">{row.project}</span>
          </div>
        </td>
        <td className={cn(cellBase, 'px-3 py-2.5 text-muted')}><span className="line-clamp-2">{row.task}</span></td>
        {row.hours.map((h, i) => (
          <td key={i} className={cn(cellBase, 'px-1 py-2.5 text-center tabular', i >= 5 && 'bg-slate-50/70 dark:bg-slate-800/30', !num(h) && 'text-muted/60',
            i === todayIdx && 'bg-brand-50/40 dark:bg-brand-500/5')}>
            {num(h) ? fmtH(num(h)) : '–'}
          </td>
        ))}
        <td className={cn(cellBase, 'px-3 py-2.5 text-right font-semibold tabular')}>{fmtH(t)}</td>
      </tr>
    )
  }

  return (
    <tr className="group">
      <td className={cn(cellBase, 'px-2 py-1.5')}>
        <div className="relative">
          <span className="pointer-events-none absolute top-1/2 left-3 size-2.5 -translate-y-1/2 rounded-full" style={{ backgroundColor: row.projectId ? row.color : 'transparent', boxShadow: row.projectId ? undefined : 'inset 0 0 0 1.5px var(--color-slate-300)' }} aria-hidden />
          <Select data-project={row.key} aria-label={`Project for row ${index + 1}`} aria-invalid={projectMissing || duplicate}
            value={row.projectId || ''} className={cn('h-9 w-full truncate pl-7 text-[13px]', !row.projectId && 'text-muted')}
            onChange={(e) => {
              const id = Number(e.target.value)
              const p = projects.find((x) => x.id === id)
              onUpdate(row.key, { projectId: id, project: p?.name ?? '', color: p?.color ?? '#94a3b8' })
            }}>
            <option value="">Select project…</option>
            {!inList && row.projectId > 0 && <option value={row.projectId}>{row.project} (inactive)</option>}
            {projects.filter((p) => p.isActive).map((p) => <option key={p.id} value={p.id}>{p.name}{p.client ? ` · ${p.client}` : ''}</option>)}
          </Select>
        </div>
      </td>
      <td className={cn(cellBase, 'px-2 py-1.5')}>
        <Input aria-label={`Task for ${name}`} aria-invalid={taskMissing || duplicate} placeholder="What did you work on?" maxLength={300}
          value={row.task} className="h-9 text-[13px]" title={duplicate ? 'Another row has the same project and task' : undefined}
          onChange={(e) => onUpdate(row.key, { task: e.target.value })} />
      </td>
      {row.hours.map((h, i) => (
        <td key={i} className={cn(cellBase, 'px-1 py-1.5', i >= 5 && 'bg-slate-50/70 dark:bg-slate-800/30', i === todayIdx && 'bg-brand-50/40 dark:bg-brand-500/5')}>
          <input type="number" inputMode="decimal" min={0} max={24} step={0.25} data-cell={`${index}-${i}`}
            aria-label={`${name}, ${DAYS[i]} hours`} placeholder="0" value={h}
            onChange={(e) => onHour(row.key, i, e.target.value)}
            onBlur={(e) => { const v = normalize(e.target.value); if (v !== h) onHour(row.key, i, v) }}
            onFocus={(e) => e.currentTarget.select()}
            onKeyDown={(e) => onHourKey(e, index, i)}
            onWheel={(e) => e.currentTarget.blur()}
            className={cn('h-9 w-full rounded-lg border border-transparent bg-transparent px-1 text-center text-sm tabular transition-colors [appearance:textfield] placeholder:text-muted/40 hover:border-border focus:border-brand-500 focus:bg-surface focus:ring-4 focus:ring-brand-500/10 focus:outline-none [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none',
              num(h) > MAX_DAY && 'text-amber-600 dark:text-amber-400', num(h) > 0 && 'font-medium')} />
        </td>
      ))}
      <td className={cn(cellBase, 'px-3 py-1.5 text-right font-semibold tabular', !t && 'text-muted')}>{fmtH(t)}</td>
      <td className={cn(cellBase, 'px-1 py-1.5 text-center')}>
        <Button variant="ghost" size="icon" className="size-8 text-muted opacity-60 group-hover:opacity-100 hover:text-rose-600 focus-visible:opacity-100"
          aria-label={`Remove ${name}`} onClick={() => onRemove(row.key)}>
          <Trash2 className="size-4" />
        </Button>
      </td>
    </tr>
  )
}

function GridSkeleton() {
  return (
    <div className="space-y-3 p-4">
      <Skeleton className="h-9 w-full" />
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="flex gap-2"><Skeleton className="h-9 w-48" /><Skeleton className="h-9 flex-1" />{Array.from({ length: 7 }, (_, j) => <Skeleton key={j} className="hidden h-9 w-14 sm:block" />)}</div>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------- side panels

function Banner({ tone, icon, title, text, action }: { tone: 'red' | 'blue' | 'green'; icon: ReactNode; title: string; text: ReactNode; action?: ReactNode }) {
  const cls = {
    red: 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-200',
    blue: 'border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-500/20 dark:bg-sky-500/10 dark:text-sky-200',
    green: 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-200',
  }[tone]
  return (
    <div className={cn('flex animate-fade-in flex-col gap-3 rounded-2xl border px-4 py-3 sm:flex-row sm:items-center', cls)} role="status">
      <span className="shrink-0 [&>svg]:size-5">{icon}</span>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold">{title}</div>
        <div className="text-sm opacity-90">{text}</div>
      </div>
      {action}
    </div>
  )
}

function Breakdown({ rows, total, loading }: { rows: EditRow[]; total: number; loading: boolean }) {
  const items = useMemo(() => {
    const map = new Map<number, { name: string; color: string; hours: number }>()
    for (const r of rows) {
      if (!r.projectId) continue
      const h = rowTotal(r)
      if (!h) continue
      const cur = map.get(r.projectId) ?? { name: r.project, color: r.color, hours: 0 }
      cur.hours += h
      map.set(r.projectId, cur)
    }
    return [...map.values()].sort((a, b) => b.hours - a.hours)
  }, [rows])

  return (
    <Card>
      <CardHeader title="By project" subtitle="Hours this week" icon={<PieChart className="size-4" />} />
      <div className="px-5 pb-5">
        {loading ? <div className="space-y-3">{Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-8 w-full" />)}</div>
          : !items.length ? <p className="py-4 text-center text-sm text-muted">No hours logged yet.</p>
          : (
            <>
              <div className="mb-4 flex h-2.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800" aria-hidden>
                {items.map((p) => <div key={p.name} className="h-full transition-[width] duration-500" style={{ width: `${(p.hours / total) * 100}%`, backgroundColor: p.color }} />)}
              </div>
              <ul className="space-y-3">
                {items.map((p) => {
                  const pct = total > 0 ? Math.round((p.hours / total) * 100) : 0
                  return (
                    <li key={p.name}>
                      <div className="mb-1 flex items-center justify-between gap-2 text-sm">
                        <span className="flex min-w-0 items-center gap-2"><span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: p.color }} /><span className="truncate">{p.name}</span></span>
                        <span className="shrink-0 tabular"><span className="font-semibold">{fmtH(p.hours)}h</span> <span className="text-xs text-muted">{pct}%</span></span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${pct}%`, backgroundColor: p.color }} />
                      </div>
                    </li>
                  )
                })}
              </ul>
            </>
          )}
      </div>
    </Card>
  )
}

function HistoryPanel({ items, loading, error, current, onPick }: {
  items: TimesheetHistoryItem[] | undefined; loading: boolean; error: unknown; current: string; onPick: (week: string) => void
}) {
  return (
    <Card>
      <CardHeader title="Recent weeks" subtitle="Jump to a previous timesheet" icon={<History className="size-4" />} />
      <div className="px-2 pb-3">
        {loading ? <div className="space-y-2 px-3 pb-2">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
          : error ? <p className="px-3 py-4 text-sm text-muted">Couldn't load history.</p>
          : !items?.length ? <p className="px-3 py-4 text-center text-sm text-muted">Your submitted weeks will appear here.</p>
          : (
            <ul className="space-y-0.5">
              {items.map((w) => {
                const active = w.weekStart === current
                return (
                  <li key={w.id}>
                    <button type="button" onClick={() => onPick(w.weekStart)} aria-current={active ? 'true' : undefined}
                      className={cn('flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition-colors cursor-pointer',
                        active ? 'bg-brand-50 dark:bg-brand-500/10' : 'hover:bg-surface-2')}>
                      <div className="min-w-0">
                        <div className={cn('truncate text-sm font-medium tabular', active && 'text-brand-700 dark:text-brand-200')}>{weekLabel(w.weekStart)}</div>
                        <div className="mt-0.5"><StatusBadge status={w.status} /></div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="text-sm font-semibold tabular">{fmtH(Number(w.total))}h</div>
                        {w.status === 'Rejected' && w.reviewComment && <Badge tone="red" className="mt-0.5">Feedback</Badge>}
                      </div>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
      </div>
    </Card>
  )
}
