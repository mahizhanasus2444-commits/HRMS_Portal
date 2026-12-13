import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { format } from 'date-fns'
import {
  AlertOctagon, ArrowLeft, CalendarClock, CheckCircle2, ChevronLeft, ChevronRight, FileWarning, Hourglass, Pencil, Plus, Printer, Search, ShieldAlert, Trash2, X,
} from 'lucide-react'
import { api, qs, type ApiError } from '../../lib/api'
import { useAction, useProjects } from '../../lib/queries'
import { useAuth } from '../../lib/auth'
import type { IncidentList, IncidentReport, IncidentRow, RcaSeverity, RcaStatus, UpsertIncident } from '../../lib/types/work'
import { cn, fmtDate, toDate } from '../../lib/utils'
import {
  Button, Card, ConfirmDialog, EmptyState, ErrorState, Field, Input, Modal, PageHeader, Pagination, Segmented, Select, Skeleton, Stat, Textarea, useDebounced,
} from '../../components/ui'
import { EmployeePicker, ProjectTag, RcaStatusBadge, SeverityBadge } from './components'
import { rcaStatusLabel } from './shared'

const PAGE_SIZE = 12
const sevBar: Record<RcaSeverity, string> = { High: 'bg-rose-500', Medium: 'bg-amber-500', Low: 'bg-sky-500' }

const durationLabel = (from: string | null, to: string | null) => {
  const f = toDate(from), t = toDate(to)
  if (!f || !t) return null
  const mins = Math.round((t.getTime() - f.getTime()) / 60000)
  if (mins < 60) return `${mins} min`
  const h = Math.floor(mins / 60), m = mins % 60
  return h >= 48 ? `${Math.round(h / 24)} days` : `${h}h${m ? ` ${m}m` : ''}`
}

export default function Incidents() {
  const [params, setParams] = useSearchParams()
  const viewId = params.get('id') ? Number(params.get('id')) : null
  const setParam = (k: string, v: string | null) => setParams((p) => { const n = new URLSearchParams(p); if (v === null) n.delete(k); else n.set(k, v); return n })
  const [editor, setEditor] = useState<{ open: boolean; report: IncidentReport | null }>({ open: false, report: null })

  // ?new=1 (from quick-create) opens the editor once, then the param is cleared.
  const wantsNew = params.get('new') === '1'
  if (wantsNew && !editor.open) setEditor({ open: true, report: null })
  useEffect(() => {
    if (wantsNew) setParams((p) => { const n = new URLSearchParams(p); n.delete('new'); return n }, { replace: true })
  }, [wantsNew, setParams])

  return (
    <>
      {viewId ? <ReportView id={viewId} onBack={() => setParam('id', null)} onEdit={(r) => setEditor({ open: true, report: r })} />
        : <IncidentListView onOpen={(id) => setParam('id', String(id))} onNew={() => setEditor({ open: true, report: null })} />}
      <IncidentEditor open={editor.open} report={editor.report} onClose={() => setEditor({ open: false, report: null })}
        onSaved={(id) => setParam('id', String(id))} />
    </>
  )
}

// ---------------- List ----------------
function IncidentListView({ onOpen, onNew }: { onOpen: (id: number) => void; onNew: () => void }) {
  const { isManager } = useAuth()
  const { data: projects = [] } = useProjects(true)
  const [projectId, setProjectId] = useState('')
  const [severity, setSeverity] = useState('')
  const [status, setStatus] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [search, setSearch] = useState('')
  const q = useDebounced(search)
  const [page, setPage] = useState(1)
  const filters = { projectId, severity, status, from, to, q, page, pageSize: PAGE_SIZE }
  const { data, isLoading, error, refetch, isPlaceholderData } = useQuery({
    queryKey: ['work', 'incidents', 'list', filters], queryFn: () => api.get<IncidentList>(`/api/incidents${qs(filters)}`), placeholderData: keepPreviousData,
  })
  const set = (fn: (v: string) => void) => (v: string) => { fn(v); setPage(1) }
  const anyFilter = projectId || severity || status || from || to || search
  const sm = data?.summary

  return (
    <div className="space-y-6">
      <PageHeader icon={<FileWarning />} title="Incident reports" subtitle="Root-cause analyses for production incidents — what happened, why, and what we changed."
        actions={isManager && <Button icon={<Plus className="size-4" />} onClick={onNew}>New report</Button>} />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {!sm ? Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-[86px] rounded-3xl" />) : <>
          <Stat label="Reports" value={sm.total} icon={<FileWarning />} tone="brand" hint={anyFilter ? 'Matching filters' : 'All time'} />
          <Stat label="High severity" value={sm.high} icon={<AlertOctagon />} tone="red" onClick={() => set(setSeverity)(severity === 'High' ? '' : 'High')} />
          <Stat label="Yet to conclude" value={sm.open} icon={<Hourglass />} tone="amber" onClick={() => set(setStatus)(status === 'YetToConclude' ? '' : 'YetToConclude')} />
          <Stat label="Resolved / closed" value={sm.resolved + sm.closed} icon={<CheckCircle2 />} tone="green" />
        </>}
      </div>

      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-border p-4">
          <div className="w-full sm:w-64"><Input icon={<Search />} value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} placeholder="Search title, ref, root cause…" /></div>
          <Select className="w-auto" value={projectId} onChange={(e) => set(setProjectId)(e.target.value)} aria-label="Product">
            <option value="">All products</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
          <Select className="w-auto" value={severity} onChange={(e) => set(setSeverity)(e.target.value)} aria-label="Severity">
            <option value="">Any severity</option>{(['High', 'Medium', 'Low'] as const).map((s) => <option key={s}>{s}</option>)}
          </Select>
          <Select className="w-auto" value={status} onChange={(e) => set(setStatus)(e.target.value)} aria-label="Status">
            <option value="">Any status</option>{(['YetToConclude', 'Resolved', 'Closed'] as const).map((s) => <option key={s} value={s}>{rcaStatusLabel(s)}</option>)}
          </Select>
          <div className="flex items-center gap-1.5">
            <Input type="date" className="w-auto" value={from} onChange={(e) => set(setFrom)(e.target.value)} aria-label="From date" />
            <span className="text-xs text-muted">to</span>
            <Input type="date" className="w-auto" value={to} onChange={(e) => set(setTo)(e.target.value)} aria-label="To date" />
          </div>
          {anyFilter && <Button variant="ghost" size="sm" icon={<X className="size-3.5" />} onClick={() => {
            setProjectId(''); setSeverity(''); setStatus(''); setFrom(''); setTo(''); setSearch(''); setPage(1)
          }}>Reset</Button>}
        </div>
        {isLoading ? <div className="grid gap-3 p-4 md:grid-cols-2">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-36" />)}</div>
          : error ? <ErrorState error={error} onRetry={refetch} />
          : !data || data.items.length === 0 ? (
            <EmptyState icon={<ShieldAlert />} title={anyFilter ? 'No reports match' : 'No incidents recorded'}
              description={anyFilter ? 'Try widening the date range or clearing filters.' : 'When something goes wrong in production, capture the RCA here so the whole team learns from it.'}
              action={isManager && !anyFilter && <Button size="sm" icon={<Plus className="size-4" />} onClick={onNew}>Write the first report</Button>} />
          ) : (
            <div className={cn('grid gap-3 p-4 md:grid-cols-2', isPlaceholderData && 'opacity-60')}>
              {data.items.map((i) => <IncidentCard key={i.id} i={i} onOpen={() => onOpen(i.id)} />)}
            </div>
          )}
        {data && data.total > PAGE_SIZE && <Pagination page={page} pageSize={PAGE_SIZE} total={data.total} onPage={setPage} />}
      </Card>
    </div>
  )
}

function IncidentCard({ i, onOpen }: { i: IncidentRow; onOpen: () => void }) {
  const dur = durationLabel(i.impactFrom, i.impactTo)
  return (
    <button type="button" onClick={onOpen} className="card card-hover group relative cursor-pointer overflow-hidden p-4 pl-5 text-left">
      <span className={cn('absolute inset-y-0 left-0 w-1', sevBar[i.severity])} />
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs text-muted"><span className="font-mono">{i.refNo}</span><ProjectTag name={i.project} color={i.projectColor} /></div>
          <h3 className="mt-1 line-clamp-2 font-semibold group-hover:text-brand-700 dark:group-hover:text-brand-300">{i.title}</h3>
        </div>
        <RcaStatusBadge s={i.status} />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted">
        <SeverityBadge s={i.severity} />
        <span className="flex items-center gap-1"><CalendarClock className="size-3.5" />{fmtDate(i.impactFrom ?? i.createdAt, 'dd MMM yyyy, hh:mm a')}</span>
        {dur && <span>· impact {dur}</span>}
      </div>
      <div className="mt-3 flex items-center justify-between border-t border-border pt-3 text-xs text-muted">
        <span>{i.preparedBy ? `Prepared by ${i.preparedBy}` : 'Preparer not set'}</span>
        {!i.hasRootCause && <span className="font-medium text-amber-600 dark:text-amber-300">Root cause pending</span>}
      </div>
    </button>
  )
}

// ---------------- Report view ----------------
function ReportView({ id, onBack, onEdit }: { id: number; onBack: () => void; onEdit: (r: IncidentReport) => void }) {
  const { isHr } = useAuth()
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['work', 'incidents', 'detail', id], queryFn: () => api.get<{ report: IncidentReport; canEdit: boolean }>(`/api/incidents/${id}`),
  })
  const [confirmDelete, setConfirmDelete] = useState(false)
  const del = useAction(() => api.del(`/api/incidents/${id}`), { success: 'Report deleted', invalidate: [['work', 'incidents']], onSuccess: onBack })
  const docRef = useRef<HTMLDivElement>(null)

  const print = () => {
    const w = window.open('', '_blank', 'width=900,height=1000')
    if (!w || !docRef.current) return
    const styles = [...document.querySelectorAll('style, link[rel="stylesheet"]')].map((n) => n.outerHTML).join('')
    w.document.write(`<!doctype html><html><head><title>${data?.report.refNo ?? 'Incident report'}</title>${styles}
      <style>body{background:#fff!important;padding:24px} .no-print{display:none!important} *{box-shadow:none!important}</style></head>
      <body>${docRef.current.outerHTML}</body></html>`)
    w.document.close()
    setTimeout(() => { w.focus(); w.print() }, 400)
  }

  if (isLoading) return <div className="space-y-4"><Skeleton className="h-10 w-40" /><Skeleton className="h-[600px] rounded-3xl" /></div>
  if (error || !data) return <Card><ErrorState error={error} onRetry={refetch} /></Card>
  const r = data.report
  const dur = durationLabel(r.impactFrom, r.impactTo)
  const sections: { n: string; title: string; body: string | null; accent?: string }[] = [
    { n: '1', title: 'Incident details', body: r.details },
    { n: '2', title: 'Impact', body: r.impactBrief },
    { n: '3', title: 'Commercial impact', body: r.commercialImpact },
    { n: '4', title: 'Analysis performed', body: r.analysis },
    { n: '5', title: 'Root cause', body: r.rootCause, accent: 'border-rose-200 bg-rose-50/60 dark:border-rose-500/20 dark:bg-rose-500/[0.06]' },
    { n: '6', title: 'Solution', body: r.solution, accent: 'border-emerald-200 bg-emerald-50/60 dark:border-emerald-500/20 dark:bg-emerald-500/[0.06]' },
    { n: '7', title: 'Corrective & preventive action', body: r.correctiveAction },
    { n: '8', title: 'Observation (larger perspective)', body: r.observation },
    { n: '9', title: 'Learnings', body: r.learnings },
    { n: '10', title: 'Conclusion', body: r.conclusion },
  ]

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="ghost" icon={<ArrowLeft className="size-4" />} onClick={onBack}>All reports</Button>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" icon={<Printer className="size-4" />} onClick={print}>Print / PDF</Button>
          {data.canEdit && <Button icon={<Pencil className="size-4" />} onClick={() => onEdit(r)}>Edit report</Button>}
          {isHr && <Button variant="ghost" size="icon" aria-label="Delete report" onClick={() => setConfirmDelete(true)}><Trash2 className="size-4 text-rose-500" /></Button>}
        </div>
      </div>

      <article ref={docRef} className="card mx-auto max-w-4xl overflow-hidden !bg-surface">
        <header className="relative overflow-hidden border-b border-border bg-gradient-to-br from-brand-50 via-white to-fuchsia-50 px-6 py-7 sm:px-10 dark:from-brand-500/10 dark:via-surface dark:to-fuchsia-500/5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="text-[11px] font-semibold tracking-[0.18em] text-brand-600 uppercase dark:text-brand-300">Incident report · RCA</div>
              <h1 className="font-display mt-1 text-2xl leading-tight font-extrabold tracking-tight sm:text-[28px]">{r.title}</h1>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted">
                <span className="font-mono">{r.refNo}</span>·<ProjectTag name={r.project} color={r.projectColor} className="text-sm" />
                {r.projectClient && <>· <span>{r.projectClient}</span></>}
              </div>
            </div>
            <div className="flex flex-col items-end gap-1.5"><SeverityBadge s={r.severity} /><RcaStatusBadge s={r.status} /></div>
          </div>
        </header>

        <section className="grid grid-cols-2 gap-px border-b border-border bg-border sm:grid-cols-4">
          {[
            ['Issue from', fmtDate(r.issueFrom, 'dd MMM yyyy, hh:mm a')],
            ['Impact from', fmtDate(r.impactFrom, 'dd MMM yyyy, hh:mm a')],
            ['Impact to', r.impactTo ? fmtDate(r.impactTo, 'dd MMM yyyy, hh:mm a') : 'Ongoing / not set'],
            ['Impact duration', dur ?? '—'],
            ['Reported by', r.reportedBy ?? '—'],
            ['Reported at', fmtDate(r.reportedAt, 'dd MMM yyyy, hh:mm a')],
            ['Prepared by', r.preparedBy ? `${r.preparedBy}${r.preparedByDesignation ? ` (${r.preparedByDesignation})` : ''}` : '—'],
            ['Last updated', fmtDate(r.updatedAt, 'dd MMM yyyy')],
          ].map(([k, v]) => (
            <div key={k} className="bg-surface px-5 py-3">
              <div className="text-[11px] font-medium tracking-wide text-muted uppercase">{k}</div>
              <div className="mt-0.5 text-sm font-medium">{v}</div>
            </div>
          ))}
        </section>

        <div className="space-y-6 px-6 py-8 sm:px-10">
          {sections.map((s) => (
            <section key={s.n} className={cn('break-inside-avoid', s.accent && `rounded-2xl border p-4 ${s.accent}`)}>
              <h2 className="flex items-baseline gap-2.5 text-base font-bold">
                <span className="font-display text-sm text-brand-500 tabular">{s.n.padStart(2, '0')}</span>{s.title}
              </h2>
              {s.body ? <p className="mt-2 text-[15px] leading-relaxed whitespace-pre-wrap text-fg/90">{s.body}</p>
                : <p className="mt-2 text-sm text-muted italic">Not recorded yet.</p>}
            </section>
          ))}
        </div>
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-6 py-4 text-xs text-muted sm:px-10">
          <span>Created by {r.createdBy} on {fmtDate(r.createdAt, 'dd MMM yyyy')}</span>
          <span>{r.refNo} · {rcaStatusLabel(r.status)}</span>
        </footer>
      </article>

      <ConfirmDialog open={confirmDelete} onClose={() => setConfirmDelete(false)} onConfirm={() => del.mutate()} loading={del.isPending}
        title={`Delete ${r.refNo}?`} description="The report is removed permanently." confirmLabel="Delete" tone="danger" />
    </div>
  )
}

// ---------------- Editor ----------------
const toLocalInput = (v: string | null) => { const d = toDate(v); return d ? format(d, "yyyy-MM-dd'T'HH:mm") : '' }
const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : null)

type Form = Omit<UpsertIncident, 'projectId'> & { projectId: number | '' }
const STEPS = [
  { title: 'Incident', fields: ['projectId', 'title', 'severity', 'status', 'issueFrom', 'impactFrom', 'impactTo', 'reportedBy', 'reportedAt', 'preparedById'] },
  { title: 'Details & impact', fields: ['details', 'impactBrief', 'commercialImpact'] },
  { title: 'Analysis', fields: ['analysis', 'rootCause'] },
  { title: 'Resolution', fields: ['solution', 'correctiveAction'] },
  { title: 'Wrap-up', fields: ['observation', 'learnings', 'conclusion'] },
]

interface EditorProps { open: boolean; report: IncidentReport | null; onClose: () => void; onSaved: (id: number) => void }

/** Mounted only while open, so each opening starts from fresh state. */
function IncidentEditor(props: EditorProps) {
  return props.open ? <IncidentEditorForm key={props.report?.id ?? 'new'} {...props} /> : null
}

function IncidentEditorForm({ report, onClose, onSaved }: EditorProps) {
  const { user } = useAuth()
  const { data: projects = [] } = useProjects(true)
  const [f, setF] = useState<Form>(() => report ? { ...report } : {
    projectId: '', issueFrom: null, impactFrom: null, impactTo: null, reportedBy: '', reportedAt: null, title: '', details: '', impactBrief: '',
    severity: 'Medium', commercialImpact: '', analysis: '', rootCause: '', solution: '', correctiveAction: '', observation: '', learnings: '', conclusion: '',
    preparedById: user?.employeeId ?? null, status: 'YetToConclude',
  })
  const [step, setStep] = useState(0)
  const [err, setErr] = useState<ApiError | null>(null)

  const save = useAction((body: UpsertIncident) => report ? api.put(`/api/incidents/${report.id}`, body).then(() => ({ id: report.id, refNo: report.refNo }))
    : api.post<{ id: number; refNo: string }>('/api/incidents', body), {
    success: (r) => report ? 'Report updated' : `Report ${r.refNo} created`, invalidate: [['work', 'incidents']], silentError: true,
    onSuccess: (r) => { onClose(); onSaved(r.id) },
  })
  const submit = (e?: FormEvent) => {
    e?.preventDefault()
    setErr(null)
    save.mutate({ ...f, projectId: Number(f.projectId) || 0 }, {
      onError: (x) => {
        setErr(x)
        const bad = STEPS.findIndex((s) => s.fields.some((fl) => x.field(fl)))
        if (bad >= 0) setStep(bad)
      },
    })
  }
  const txt = (k: keyof Form) => ({ value: (f[k] as string | null) ?? '', onChange: (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value }) })
  const dt = (k: 'issueFrom' | 'impactFrom' | 'impactTo' | 'reportedAt') => ({ type: 'datetime-local', value: toLocalInput(f[k]), onChange: (e: { target: { value: string } }) => setF({ ...f, [k]: fromLocalInput(e.target.value) }) })
  const stepHasError = (i: number) => !!err && STEPS[i].fields.some((fl) => err.field(fl))
  const last = step === STEPS.length - 1

  let body: ReactNode
  if (step === 0) body = (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Product" required error={err?.field('projectId')}>
        <Select value={f.projectId} onChange={(e) => setF({ ...f, projectId: e.target.value ? Number(e.target.value) : '' })}>
          <option value="">Select product…</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </Select>
      </Field>
      <Field label="Prepared by" error={err?.field('preparedById')}>
        <EmployeePicker value={f.preparedById} onChange={(id) => setF({ ...f, preparedById: id })} />
      </Field>
      <Field label="Incident brief (title)" required className="sm:col-span-2" error={err?.field('title')}>
        <Input {...txt('title')} maxLength={300} placeholder="e.g. Login failures after certificate renewal" />
      </Field>
      <Field label="Severity">
        <Segmented value={f.severity} onChange={(severity: RcaSeverity) => setF({ ...f, severity })} options={(['High', 'Medium', 'Low'] as const).map((s) => ({ value: s, label: s }))} />
      </Field>
      <Field label="Status" error={err?.field('status')}>
        <Segmented size="sm" value={f.status} onChange={(status: RcaStatus) => setF({ ...f, status })}
          options={(['YetToConclude', 'Resolved', 'Closed'] as const).map((s) => ({ value: s, label: rcaStatusLabel(s) }))} />
      </Field>
      <Field label="Issue from"><Input {...dt('issueFrom')} /></Field>
      <Field label="Reported at"><Input {...dt('reportedAt')} /></Field>
      <Field label="Impact from"><Input {...dt('impactFrom')} /></Field>
      <Field label="Impact to" error={err?.field('impactTo')}><Input {...dt('impactTo')} /></Field>
      <Field label="Reported by" className="sm:col-span-2" hint="Person, client desk or monitoring system that raised it."><Input {...txt('reportedBy')} maxLength={200} /></Field>
    </div>
  )
  else if (step === 1) body = (
    <div className="space-y-4">
      <Field label="Incident details" hint="What happened, in sequence."><Textarea {...txt('details')} rows={5} maxLength={4000} /></Field>
      <Field label="Impact brief" hint="Who and what was affected, and for how long."><Textarea {...txt('impactBrief')} rows={3} maxLength={4000} /></Field>
      <Field label="Commercial impact"><Textarea {...txt('commercialImpact')} rows={2} maxLength={4000} /></Field>
    </div>
  )
  else if (step === 2) body = (
    <div className="space-y-4">
      <Field label="Analysis performed"><Textarea {...txt('analysis')} rows={5} maxLength={4000} /></Field>
      <Field label="Root cause" error={err?.field('rootCause')} hint="Required before the report can be resolved or closed."><Textarea {...txt('rootCause')} rows={4} maxLength={4000} /></Field>
    </div>
  )
  else if (step === 3) body = (
    <div className="space-y-4">
      <Field label="Solution"><Textarea {...txt('solution')} rows={4} maxLength={4000} /></Field>
      <Field label="Corrective & preventive action"><Textarea {...txt('correctiveAction')} rows={4} maxLength={4000} /></Field>
    </div>
  )
  else body = (
    <div className="space-y-4">
      <Field label="Observation (larger perspective)"><Textarea {...txt('observation')} rows={3} maxLength={4000} /></Field>
      <Field label="Learnings"><Textarea {...txt('learnings')} rows={3} maxLength={4000} /></Field>
      <Field label="Conclusion"><Textarea {...txt('conclusion')} rows={3} maxLength={4000} /></Field>
    </div>
  )

  return (
    <Modal open onClose={onClose} size="xl" title={report ? `Edit ${report.refNo}` : 'New incident report'} description="Fill in what you know now — you can complete the analysis later."
      footer={<div className="flex w-full items-center justify-between gap-2">
        <Button variant="ghost" icon={<ChevronLeft className="size-4" />} disabled={step === 0} onClick={() => setStep(step - 1)}>Back</Button>
        <div className="flex gap-2">
          {!last && <Button variant="secondary" loading={save.isPending} onClick={() => submit()}>Save</Button>}
          {last ? <Button loading={save.isPending} onClick={() => submit()}>Save report</Button>
            : <Button onClick={() => setStep(step + 1)}>Next<ChevronRight className="size-4" /></Button>}
        </div>
      </div>}>
      <div className="grid gap-6 md:grid-cols-[180px_1fr]">
        <ol className="flex gap-1 overflow-x-auto md:flex-col">
          {STEPS.map((s, i) => (
            <li key={s.title}>
              <button type="button" onClick={() => setStep(i)}
                className={cn('flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm whitespace-nowrap transition-colors',
                  step === i ? 'bg-brand-50 font-semibold text-brand-700 dark:bg-brand-500/10 dark:text-brand-200' : 'text-muted hover:bg-surface-2 hover:text-fg')}>
                <span className={cn('grid size-6 shrink-0 place-items-center rounded-full text-xs font-bold',
                  stepHasError(i) ? 'bg-rose-500 text-white' : step === i ? 'bg-brand-gradient text-white' : i < step ? 'bg-emerald-500 text-white' : 'bg-surface-2 text-muted ring-1 ring-border')}>
                  {stepHasError(i) ? '!' : i < step ? <CheckCircle2 className="size-3.5" /> : i + 1}
                </span>
                {s.title}
              </button>
            </li>
          ))}
        </ol>
        <form onSubmit={submit} className="min-w-0">
          {body}
          {err && !STEPS.some((s) => s.fields.some((fl) => err.field(fl))) && <p className="mt-3 text-sm text-rose-600">{err.message}</p>}
        </form>
      </div>
    </Modal>
  )
}
