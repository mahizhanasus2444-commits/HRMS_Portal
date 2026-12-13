import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { differenceInCalendarDays } from 'date-fns'
import {
  Ban, CheckCircle2, ClipboardCopy, Download, FileText, GitBranch, Link2, Mail, Package, Pencil, Plus, Rocket, Search, ShieldCheck, Siren, X, XCircle,
} from 'lucide-react'
import { api, qs } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { useAction, useProjects } from '../../lib/queries'
import {
  APP_TYPES, CHECKLIST, REQUEST_TYPES, type ItemLookup, type ReleaseRow, type ReleaseStage, type ReleaseVersion, type ReleaseVersionStatus,
  type UpsertRelease,
} from '../../lib/types/support'
import { ago, cn, fmtDate, toDate } from '../../lib/utils'
import {
  Badge, Button, Card, ConfirmDialog, Drawer, EmptyState, ErrorState, Field, Input, Modal, PageHeader, Progress, Segmented, Select, Skeleton,
  Table, Tabs, Td, Textarea, Th, useDebounced,
} from '../../components/ui'
import { ChipGroup, EmployeeSelect, Meta, PersonCell, ProductSelect, ProductTag, StatusPill } from './components'
import { label, nowLocalInput, stageTone, toLocalInput, useSupportMeta } from './helpers'

type Tab = 'board' | 'versions' | 'report'
const TABS: Tab[] = ['board', 'versions', 'report']
const COLUMNS: { stage: ReleaseStage | 'Closed'; title: string; tone: string; icon: React.ReactNode }[] = [
  { stage: 'Requested', title: 'Awaiting approval', tone: 'from-amber-400 to-orange-500', icon: <FileText /> },
  { stage: 'Approved', title: 'Approved · to release', tone: 'from-sky-400 to-blue-600', icon: <ShieldCheck /> },
  { stage: 'Released', title: 'Released', tone: 'from-emerald-400 to-teal-600', icon: <Rocket /> },
  { stage: 'Closed', title: 'Rejected / cancelled', tone: 'from-slate-400 to-slate-600', icon: <Ban /> },
]
const checklistLabel = (k: string) => CHECKLIST.find((c) => c.key === k)?.label ?? k

export default function Releases() {
  const [params, setParams] = useSearchParams()
  const t = params.get('tab') as Tab | null
  const tab: Tab = t && TABS.includes(t) ? t : 'board'
  const setParam = (k: string, v: string | null) => setParams((p) => { const n = new URLSearchParams(p); if (v) n.set(k, v); else n.delete(k); return n }, { replace: true })
  const releaseId = Number(params.get('release')) || null
  const [form, setForm] = useState<ReleaseRow | 'new' | null>(null)
  const wantsNew = params.get('new') === '1'
  if (wantsNew && form === null) setForm('new')
  useEffect(() => {
    if (wantsNew) setParams((p) => { const n = new URLSearchParams(p); n.delete('new'); return n }, { replace: true })
  }, [wantsNew, setParams])

  return (
    <div className="space-y-6">
      <PageHeader title="Releases" icon={<Rocket />} subtitle="Request, approve and track deployments; plan versions and share release mails."
        actions={<Button icon={<Plus className="size-4" />} onClick={() => setForm('new')}>Release request</Button>} />
      <Card>
        <div className="px-2 sm:px-3">
          <Tabs value={tab} onChange={(v) => setParam('tab', v)} tabs={[{ value: 'board', label: 'Release board' }, { value: 'versions', label: 'Version plan' }, { value: 'report', label: 'Report' }]} />
        </div>
        <div className="p-4 sm:p-5">
          {tab === 'board' && <Board onOpen={(id) => setParam('release', String(id))} />}
          {tab === 'versions' && <Versions />}
          {tab === 'report' && <Report onOpen={(id) => setParam('release', String(id))} />}
        </div>
      </Card>
      {releaseId && <ReleaseDrawer id={releaseId} onClose={() => setParam('release', null)} onEdit={(r) => setForm(r)} />}
      {form && <ReleaseForm release={form === 'new' ? null : form} onClose={() => setForm(null)} onSaved={(id) => setParam('release', String(id))} />}
    </div>
  )
}

function useReleases(f: Record<string, string | number | undefined>) {
  return useQuery({ queryKey: ['support', 'releases', f], queryFn: () => api.get<ReleaseRow[]>(`/api/releases${qs(f)}`), placeholderData: keepPreviousData })
}

// ---------------------------------------------------------------- board
function Board({ onOpen }: { onOpen: (id: number) => void }) {
  const [search, setSearch] = useState('')
  const [product, setProduct] = useState<number | ''>('')
  const s = useDebounced(search)
  const q = useReleases({ search: s || undefined, projectId: product || undefined })
  const cols = useMemo(() => COLUMNS.map((c) => ({
    ...c,
    rows: (q.data ?? []).filter((r) => (c.stage === 'Closed' ? r.stage === 'Rejected' || r.stage === 'Cancelled' : r.stage === c.stage))
      .slice(0, c.stage === 'Released' || c.stage === 'Closed' ? 15 : 100),
    total: (q.data ?? []).filter((r) => (c.stage === 'Closed' ? r.stage === 'Rejected' || r.stage === 'Cancelled' : r.stage === c.stage)).length,
  })), [q.data])
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <div className="w-full sm:w-72"><Input icon={<Search />} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search ref, server, notes, SMS ID…" /></div>
        <div className="w-52"><ProductSelect value={product} onChange={setProduct} allLabel="All products" /></div>
      </div>
      {q.isPending ? <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">{COLUMNS.map((c) => <Skeleton key={c.stage} className="h-96 rounded-2xl" />)}</div>
        : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {cols.map((c) => (
              <div key={c.stage} className="flex min-h-64 flex-col rounded-2xl border border-border bg-surface-2/40 p-3">
                <div className="mb-3 flex items-center justify-between">
                  <span className="flex items-center gap-2 text-sm font-semibold">
                    <span className={cn('grid size-7 place-items-center rounded-lg bg-gradient-to-br text-white [&>svg]:size-3.5', c.tone)}>{c.icon}</span>{c.title}
                  </span>
                  <Badge>{c.total}</Badge>
                </div>
                <div className="flex-1 space-y-2.5">
                  {c.rows.length === 0 && <div className="grid h-24 place-items-center rounded-xl border border-dashed border-border text-xs text-muted">Nothing here</div>}
                  {c.rows.map((r) => <ReleaseCard key={r.id} r={r} onClick={() => onOpen(r.id)} />)}
                  {c.total > c.rows.length && <div className="text-center text-xs text-muted">+{c.total - c.rows.length} more in the report</div>}
                </div>
              </div>
            ))}
          </div>
        )}
    </div>
  )
}

function ReleaseCard({ r, onClick }: { r: ReleaseRow; onClick: () => void }) {
  const urgent = r.requestType === 'Emergency' || r.requestType === 'Hotfix' || r.requestType === 'Rollback'
  return (
    <button type="button" onClick={onClick} className="card card-hover block w-full cursor-pointer p-3 text-left">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-xs font-bold text-brand-600 dark:text-brand-300">{r.ref}</span>
        <Badge tone={urgent ? 'red' : 'gray'}>{urgent && <Siren className="size-3" />}{label(r.requestType)}</Badge>
      </div>
      <div className="mt-1.5 truncate text-sm font-semibold">{r.environment}</div>
      <div className="mt-1 flex items-center gap-2 text-xs text-muted">
        <ProductTag name={r.product} color={r.productColor} code={r.productCode} /><span>·</span><span>{label(r.appType)}</span>{r.versionNo && <><span>·</span><span>v{r.versionNo}</span></>}
      </div>
      {r.items.length > 0 && <div className="mt-2 flex flex-wrap gap-1">{r.items.slice(0, 3).map((i) => <span key={i.id} className="rounded bg-brand-50 px-1.5 py-0.5 font-mono text-[10px] text-brand-700 dark:bg-brand-500/15 dark:text-brand-200">{i.ref}</span>)}{r.items.length > 3 && <span className="text-[10px] text-muted">+{r.items.length - 3}</span>}</div>}
      <div className="mt-2 flex items-center justify-between text-[11px] text-muted">
        <span className="truncate">{r.requestedBy}</span>
        <span>{r.releasedAt ? `released ${ago(r.releasedAt)}` : ago(r.requestedAt)}</span>
      </div>
    </button>
  )
}

// ---------------------------------------------------------------- drawer
function mailText(r: ReleaseRow) {
  const lines = [
    `Subject: [Release] ${r.product}${r.versionNo ? ` v${r.versionNo}` : ''} – ${r.environment} – ${r.ref}`,
    '',
    'Hi team,',
    '',
    `The following release has been ${r.stage === 'Released' ? 'deployed' : r.stage.toLowerCase()}.`,
    '',
    `Release ref     : ${r.ref}`,
    `Product         : ${r.product}${r.versionNo ? ` (version ${r.versionNo})` : ''}`,
    `Type            : ${label(r.requestType)} · ${label(r.appType)}`,
    `Server / env    : ${r.environment}`,
    `Released at     : ${r.releasedAt ? fmtDate(r.releasedAt, 'dd MMM yyyy, hh:mm a') : r.plannedAt ? `planned ${fmtDate(r.plannedAt, 'dd MMM yyyy, hh:mm a')}` : '—'}`,
    `Released by     : ${r.releasedBy ?? '—'}`,
    `Changes         : ${r.checklist ? r.checklist.split(',').map(checklistLabel).join(', ') : '—'}`,
    `Build / path    : ${r.buildRef ?? '—'}`,
    '',
    'SMS IDs:',
    ...(r.items.length ? r.items.map((i) => `  • ${i.ref} – ${i.subject}`) : ['  • (none linked)']),
    '',
    'Release notes:',
    ...(r.notes ?? '—').split('\n').map((l) => `  ${l}`),
    ...(r.reason ? ['', `Reason: ${r.reason}`] : []),
    '',
    `Tested by: ${r.testedBy ?? '—'} · Code verified by: ${r.codeVerifiedBy ?? '—'} · Lead verified by: ${r.leadVerifiedBy ?? '—'}`,
    `Approved by: ${r.approvedBy ?? '—'}${r.approvalComment ? ` (${r.approvalComment})` : ''}`,
    `Quality check: ${r.qualityChecked ? 'Done' : 'Pending'}${r.qualityNote ? ` – ${r.qualityNote}` : ''}`,
    '',
    'Regards,',
    r.requestedBy,
  ]
  return lines.join('\n')
}

function ReleaseDrawer({ id, onClose, onEdit }: { id: number; onClose: () => void; onEdit: (r: ReleaseRow) => void }) {
  const q = useQuery({ queryKey: ['support', 'release', id], queryFn: () => api.get<ReleaseRow>(`/api/releases/${id}`) })
  const [review, setReview] = useState<'approve' | 'reject' | null>(null)
  const [mail, setMail] = useState(false)
  const r = q.data
  const act = useAction((v: { approve: boolean; comment: string }) => api.post(`/api/releases/${id}/review`, { approve: v.approve, comment: v.comment || null }), {
    success: (_, v) => (v.approve ? 'Release approved' : 'Release rejected'), invalidate: [['support']], onSuccess: () => setReview(null),
  })
  return (
    <Drawer open onClose={onClose} width="max-w-2xl"
      title={r ? <span className="flex items-center gap-2"><span className="font-mono">{r.ref}</span><Badge tone={stageTone[r.stage]} dot>{r.stage}</Badge></span> : 'Release'}
      description={r ? `${r.product} · ${label(r.requestType)} · ${label(r.appType)}` : undefined}
      footer={r ? <>
        <Button variant="secondary" icon={<Mail className="size-4" />} onClick={() => setMail(true)}>Release mail</Button>
        {r.canEdit && <Button variant="secondary" icon={<Pencil className="size-4" />} onClick={() => onEdit(r)}>Edit</Button>}
        {r.canReview && <><Button variant="danger" icon={<XCircle className="size-4" />} onClick={() => setReview('reject')}>Reject</Button>
          <Button variant="success" icon={<CheckCircle2 className="size-4" />} onClick={() => setReview('approve')}>Approve</Button></>}
      </> : undefined}>
      {q.isPending ? <div className="space-y-3"><Skeleton className="h-20" /><Skeleton className="h-40" /></div> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : r && (
        <div className="space-y-5">
          <Stepper r={r} />
          <div className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-2xl border border-border bg-surface-2/40 p-4 sm:grid-cols-3">
            <Meta label="Server / environment">{r.environment}</Meta>
            <Meta label="Version">{r.versionNo ?? '—'}</Meta>
            <Meta label="Planned">{r.plannedAt ? fmtDate(r.plannedAt, 'dd MMM, hh:mm a') : '—'}</Meta>
            <Meta label="Requested by">{r.requestedBy}</Meta>
            <Meta label="Requested">{fmtDate(r.requestedAt, 'dd MMM, hh:mm a')}</Meta>
            <Meta label="Tested by">{r.testedBy ?? '—'}</Meta>
            <Meta label="Code verified">{r.codeVerifiedBy ?? '—'}</Meta>
            <Meta label="Lead verified">{r.leadVerifiedBy ?? '—'}</Meta>
            <Meta label="Build / path"><span className="font-mono text-xs" title={r.buildRef ?? ''}>{r.buildRef ?? '—'}</span></Meta>
          </div>
          <div>
            <div className="mb-1.5 text-xs font-semibold text-muted">Change checklist</div>
            <div className="flex flex-wrap gap-1.5">{r.checklist ? r.checklist.split(',').map((k) => <Badge key={k} tone="violet">{checklistLabel(k)}</Badge>) : <span className="text-sm text-muted">Nothing ticked</span>}</div>
          </div>
          <div>
            <div className="mb-1.5 text-xs font-semibold text-muted">Release notes</div>
            <p className="rounded-2xl bg-surface-2/60 p-3 text-sm whitespace-pre-line">{r.notes}</p>
            {r.reason && <p className="mt-2 text-sm"><b>Reason:</b> {r.reason}</p>}
          </div>
          <div>
            <div className="mb-1.5 text-xs font-semibold text-muted">Linked SMS IDs</div>
            {r.items.length === 0 ? <p className="text-sm text-muted">None linked.</p> : (
              <ul className="space-y-1.5">{r.items.map((i) => (
                <li key={i.id} className="flex items-center justify-between gap-2 rounded-xl border border-border px-3 py-2 text-sm">
                  <span className="min-w-0 truncate"><span className="mr-2 font-mono text-xs font-semibold text-brand-600 dark:text-brand-300">{i.ref}</span>{i.subject}</span>
                  <StatusPill status={i.status} />
                </li>))}
              </ul>
            )}
          </div>
          {(r.approvedBy || r.approvalComment) && (
            <div className={cn('rounded-2xl border p-3 text-sm', r.approval === 'Rejected' ? 'border-rose-200 bg-rose-50/60 dark:border-rose-500/30 dark:bg-rose-500/10' : 'border-emerald-200 bg-emerald-50/50 dark:border-emerald-500/25 dark:bg-emerald-500/5')}>
              <b>{r.approval}</b> by {r.approvedBy} {r.approvedAt && <span className="text-muted">· {ago(r.approvedAt)}</span>}
              {r.approvalComment && <p className="mt-1 text-muted">{r.approvalComment}</p>}
            </div>
          )}
          {r.execution !== 'Pending' && (
            <div className="rounded-2xl border border-border p-3 text-sm">
              <b>{r.execution === 'Completed' ? 'Released' : 'Cancelled'}</b>{r.releasedAt && <> on {fmtDate(r.releasedAt, 'dd MMM yyyy, hh:mm a')} by {r.releasedBy}</>}
              <div className="mt-1 text-muted">Quality check: {r.qualityChecked ? 'done' : 'not done'}{r.qualityNote ? ` — ${r.qualityNote}` : ''}</div>
            </div>
          )}
          {r.canExecute && <ExecuteBox r={r} />}
        </div>
      )}
      <ConfirmDialog open={!!review} onClose={() => setReview(null)} loading={act.isPending}
        title={review === 'approve' ? `Approve ${r?.ref}?` : `Reject ${r?.ref}?`} tone={review === 'approve' ? 'success' : 'danger'}
        confirmLabel={review === 'approve' ? 'Approve' : 'Reject'} commentLabel={review === 'approve' ? 'Comment' : 'Reason for rejecting'} commentRequired={review === 'reject'}
        onConfirm={(c) => act.mutate({ approve: review === 'approve', comment: c })} />
      {mail && r && <MailPreview r={r} onClose={() => setMail(false)} />}
    </Drawer>
  )
}

function Stepper({ r }: { r: ReleaseRow }) {
  const steps = [
    { k: 'Requested', at: r.requestedAt, done: true },
    { k: r.approval === 'Rejected' ? 'Rejected' : 'Approved', at: r.approvedAt, done: r.approval !== 'Pending', bad: r.approval === 'Rejected' },
    { k: r.execution === 'Cancelled' ? 'Cancelled' : 'Released', at: r.releasedAt, done: r.execution !== 'Pending', bad: r.execution === 'Cancelled' },
  ]
  return (
    <div className="flex items-center">
      {steps.map((s, i) => (
        <div key={i} className="flex flex-1 items-center last:flex-none">
          <div className="flex flex-col items-center gap-1">
            <span className={cn('grid size-8 place-items-center rounded-full text-white ring-4 ring-surface', s.bad ? 'bg-rose-500' : s.done ? 'bg-brand-gradient' : 'bg-slate-300 dark:bg-slate-700')}>
              {s.bad ? <X className="size-4" /> : s.done ? <CheckCircle2 className="size-4" /> : <span className="text-xs font-bold">{i + 1}</span>}
            </span>
            <span className="text-xs font-semibold">{s.k}</span>
            <span className="text-[10px] text-muted">{s.at ? fmtDate(s.at, 'dd MMM HH:mm') : '—'}</span>
          </div>
          {i < steps.length - 1 && <div className={cn('mx-2 mb-8 h-0.5 flex-1 rounded-full', steps[i + 1].done ? 'bg-brand-400' : 'bg-border')} />}
        </div>
      ))}
    </div>
  )
}

function ExecuteBox({ r }: { r: ReleaseRow }) {
  const [status, setStatus] = useState<'Completed' | 'Cancelled'>('Completed')
  const [at, setAt] = useState(nowLocalInput())
  const [qc, setQc] = useState(true)
  const [note, setNote] = useState('')
  const m = useAction(() => api.post(`/api/releases/${r.id}/execute`, { status, releasedAt: at || null, qualityChecked: qc, qualityNote: note.trim() || null }), {
    success: status === 'Completed' ? 'Release marked as completed' : 'Release cancelled', invalidate: [['support']],
  })
  const blocked = status === 'Completed' && r.approval !== 'Approved'
  return (
    <div className="space-y-3 rounded-2xl border border-brand-200/70 bg-brand-50/40 p-4 dark:border-brand-500/20 dark:bg-brand-500/5">
      <div className="text-sm font-semibold">Execution update</div>
      <Segmented value={status} onChange={setStatus} options={[{ value: 'Completed', label: 'Completed' }, { value: 'Cancelled', label: 'Cancelled' }]} />
      {status === 'Completed' && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Released at"><Input type="datetime-local" value={at} max={nowLocalInput()} onChange={(e) => setAt(e.target.value)} /></Field>
          <label className="flex cursor-pointer items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" checked={qc} onChange={(e) => setQc(e.target.checked)} className="size-4 accent-brand-600" />Quality check done</label>
        </div>
      )}
      <Field label={status === 'Cancelled' ? 'Why cancelled?' : 'Quality check note'} error={m.error?.field('qualityNote')}>
        <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} placeholder={status === 'Cancelled' ? 'Required' : 'Smoke test results, URLs checked…'} />
      </Field>
      {blocked && <p className="text-xs text-amber-600 dark:text-amber-400">Waiting for approval before this can be marked released.</p>}
      <Button variant={status === 'Completed' ? 'success' : 'danger'} disabled={blocked} loading={m.isPending} onClick={() => m.mutate()}>
        {status === 'Completed' ? 'Mark as released' : 'Cancel release'}
      </Button>
    </div>
  )
}

function MailPreview({ r, onClose }: { r: ReleaseRow; onClose: () => void }) {
  const text = mailText(r)
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); toast.success('Release mail copied') } catch { toast.error('Copy failed — select the text manually.') }
  }
  return (
    <Modal open onClose={onClose} size="lg" title="Release mail preview" description="Copy and paste into your mail client."
      footer={<><Button variant="secondary" onClick={onClose}>Close</Button><Button icon={<ClipboardCopy className="size-4" />} onClick={copy}>Copy</Button></>}>
      <pre className="max-h-[55vh] overflow-auto rounded-2xl bg-surface-2/70 p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap">{text}</pre>
    </Modal>
  )
}

// ---------------------------------------------------------------- form
function ReleaseForm({ release, onClose, onSaved }: { release: ReleaseRow | null; onClose: () => void; onSaved: (id: number) => void }) {
  const meta = useSupportMeta()
  const [f, setF] = useState<Omit<UpsertRelease, 'projectId'> & { projectId: number | '' }>(() => release ? {
    projectId: release.projectId, versionId: release.versionId, requestType: release.requestType, appType: release.appType, environment: release.environment,
    checklist: release.checklist?.split(',') ?? [], buildRef: release.buildRef ?? '', notes: release.notes ?? '', reason: release.reason ?? '',
    plannedAt: toLocalInput(release.plannedAt), testedById: release.testedById, codeVerifiedById: release.codeVerifiedById, leadVerifiedById: release.leadVerifiedById,
    itemIds: release.items.map((i) => i.id),
  } : { projectId: '', versionId: null, requestType: 'Planned', appType: 'Web', environment: '', checklist: [], buildRef: '', notes: '', reason: '', plannedAt: '', testedById: null, codeVerifiedById: null, leadVerifiedById: null, itemIds: [] })
  const [linked, setLinked] = useState<{ id: number; ref: string; subject: string }[]>(release?.items ?? [])
  const [itemSearch, setItemSearch] = useState('')
  const s = useDebounced(itemSearch)
  const lookup = useQuery({
    queryKey: ['support', 'item-lookup', s, f.projectId], enabled: !!f.projectId,
    queryFn: () => api.get<ItemLookup[]>(`/api/support/items/lookup${qs({ search: s || undefined, projectId: f.projectId || undefined })}`),
  })
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }))
  const save = useAction((body: UpsertRelease) => (release ? api.put(`/api/releases/${release.id}`, body).then(() => ({ id: release.id, ref: release.ref })) : api.post<{ id: number; ref: string }>('/api/releases', body)), {
    success: (r) => (release ? `${r.ref} updated` : `${r.ref} requested`), invalidate: [['support']], onSuccess: (r) => { onClose(); onSaved(r.id) },
  })
  const err = (k: string) => save.error?.field(k)
  const urgent = f.requestType === 'Emergency' || f.requestType === 'Rollback' || f.requestType === 'Hotfix'
  const versions = (meta.data?.versions ?? []).filter((v) => v.projectId === f.projectId)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!f.projectId) return
    save.mutate({ ...f, projectId: f.projectId, itemIds: linked.map((l) => l.id), plannedAt: f.plannedAt || null, buildRef: f.buildRef || null, reason: f.reason || null })
  }
  return (
    <Modal open onClose={onClose} size="xl" title={release ? `Edit ${release.ref}` : 'New release request'} description="Goes to your manager for approval before it can be released."
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="release-form" loading={save.isPending} disabled={!f.projectId}>{release ? 'Save' : 'Submit request'}</Button></>}>
      <form id="release-form" onSubmit={submit} className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Product" required error={err('projectId')}><ProductSelect value={f.projectId} onChange={(v) => { set('projectId', v); set('versionId', null); setLinked([]) }} required /></Field>
          <Field label="Version" error={err('versionId')}>
            <Select value={f.versionId ?? ''} onChange={(e) => set('versionId', e.target.value ? Number(e.target.value) : null)}>
              <option value="">{versions.length ? 'Not part of a version' : 'No open versions'}</option>
              {versions.map((v) => <option key={v.id} value={v.id}>{v.versionNo}</option>)}
            </Select>
          </Field>
          <Field label="Planned at"><Input type="datetime-local" value={f.plannedAt ?? ''} onChange={(e) => set('plannedAt', e.target.value)} /></Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Request type"><Select value={f.requestType} onChange={(e) => set('requestType', e.target.value as UpsertRelease['requestType'])}>{REQUEST_TYPES.map((t) => <option key={t} value={t}>{label(t)}</option>)}</Select></Field>
          <Field label="Application type"><Segmented value={f.appType} onChange={(v) => set('appType', v)} options={APP_TYPES.map((a) => ({ value: a, label: a }))} /></Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Target server / environment" required error={err('environment')}><Input value={f.environment} maxLength={120} placeholder="PROD-WEB-01" onChange={(e) => set('environment', e.target.value)} /></Field>
          <Field label="Release path / build ref"><Input value={f.buildRef ?? ''} maxLength={400} placeholder="\\build-srv\releases\…" onChange={(e) => set('buildRef', e.target.value)} /></Field>
        </div>
        <Field label="Change checklist">
          <ChipGroup options={CHECKLIST.map((c) => c.key)} value={f.checklist} onChange={(v) => set('checklist', v)} renderLabel={checklistLabel} />
        </Field>
        <Field label="Release notes / points" required error={err('notes')}><Textarea rows={4} value={f.notes ?? ''} maxLength={4000} placeholder={'- Fixed refund ledger posting\n- New markup screen'} onChange={(e) => set('notes', e.target.value)} /></Field>
        <Field label={`Reason${urgent ? '' : ' (optional)'}`} required={urgent} error={err('reason')}><Input value={f.reason ?? ''} maxLength={1000} onChange={(e) => set('reason', e.target.value)} placeholder={urgent ? 'Why can it not wait for the planned window?' : ''} /></Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Tested by"><EmployeeSelect value={f.testedById} onChange={(v) => set('testedById', v)} placeholder="—" /></Field>
          <Field label="Code verified by"><EmployeeSelect value={f.codeVerifiedById} onChange={(v) => set('codeVerifiedById', v)} placeholder="—" /></Field>
          <Field label="Lead verified by"><EmployeeSelect value={f.leadVerifiedById} onChange={(v) => set('leadVerifiedById', v)} placeholder="—" /></Field>
        </div>
        <Field label="Linked SMS IDs" error={err('itemIds')}>
          <div className="space-y-2 rounded-xl border border-border p-2">
            <div className="flex flex-wrap gap-1.5">
              {linked.length === 0 && <span className="px-1 text-xs text-muted">None linked</span>}
              {linked.map((l) => (
                <span key={l.id} className="inline-flex items-center gap-1 rounded-full bg-brand-50 py-0.5 pr-1 pl-2 text-xs text-brand-700 dark:bg-brand-500/15 dark:text-brand-200" title={l.subject}>
                  <span className="font-mono font-semibold">{l.ref}</span>
                  <button type="button" className="grid size-4 cursor-pointer place-items-center rounded-full hover:bg-brand-100" onClick={() => setLinked(linked.filter((x) => x.id !== l.id))} aria-label="Unlink"><X className="size-3" /></button>
                </span>
              ))}
            </div>
            <Input icon={<Link2 />} value={itemSearch} disabled={!f.projectId} onChange={(e) => setItemSearch(e.target.value)} placeholder={f.projectId ? 'Search SMS ID or subject to link…' : 'Pick a product first'} className="h-9" />
            {f.projectId && (lookup.data?.length ?? 0) > 0 && (
              <ul className="max-h-40 overflow-y-auto rounded-lg border border-border">
                {lookup.data!.filter((i) => !linked.some((l) => l.id === i.id)).slice(0, 12).map((i) => (
                  <li key={i.id}>
                    <button type="button" onClick={() => setLinked([...linked, i])} className="flex w-full cursor-pointer items-center gap-2 px-2 py-1.5 text-left text-xs hover:bg-brand-50/60 dark:hover:bg-white/5">
                      <Plus className="size-3 text-brand-500" /><span className="font-mono font-semibold">{i.ref}</span><span className="truncate text-muted">{i.subject}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Field>
      </form>
    </Modal>
  )
}

// ---------------------------------------------------------------- versions
function Versions() {
  const { isManager } = useAuth()
  const [product, setProduct] = useState<number | ''>('')
  const [edit, setEdit] = useState<ReleaseVersion | 'new' | null>(null)
  const [attach, setAttach] = useState<ReleaseVersion | null>(null)
  const q = useQuery({ queryKey: ['support', 'versions', product], queryFn: () => api.get<ReleaseVersion[]>(`/api/releases/versions${qs({ projectId: product || undefined })}`) })
  const detach = useAction((v: { versionId: number; itemId: number }) => api.del(`/api/releases/versions/${v.versionId}/items/${v.itemId}`), { success: 'Removed from version', invalidate: [['support']] })
  const [today] = useState(() => new Date())
  const vTone: Record<ReleaseVersionStatus, 'gray' | 'blue' | 'green'> = { Planning: 'gray', InProgress: 'blue', Released: 'green' }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="w-52"><ProductSelect value={product} onChange={setProduct} allLabel="All products" /></div>
        {isManager && <Button icon={<Plus className="size-4" />} onClick={() => setEdit('new')}>New version</Button>}
      </div>
      {q.isPending ? <Skeleton className="h-64" /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.data.length === 0 ? (
        <EmptyState icon={<Package />} title="No versions planned" description="Group SMS IDs into a version with a planned window and expected release date." />
      ) : (
        <ol className="relative space-y-4 border-l-2 border-dashed border-border pl-6">
          {q.data.map((v) => {
            const start = toDate(v.plannedStart)!, end = toDate(v.plannedEnd)!
            const span = Math.max(1, differenceInCalendarDays(end, start))
            const elapsed = Math.min(span, Math.max(0, differenceInCalendarDays(today, start)))
            const done = v.items.filter((i) => i.status === 'Completed' || i.status === 'Closed').length
            const late = v.status !== 'Released' && v.expectedRelease && toDate(v.expectedRelease)! < today
            return (
              <li key={v.id} className="relative">
                <span className="absolute top-5 -left-[33px] size-4 rounded-full ring-4 ring-surface" style={{ background: v.productColor }} />
                <div className="card p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <GitBranch className="size-4 text-brand-500" />
                        <span className="font-display text-lg font-bold">v{v.versionNo}</span>
                        <Badge tone={vTone[v.status]} dot>{label(v.status)}</Badge>
                        {late && <Badge tone="red">Late</Badge>}
                      </div>
                      <div className="mt-0.5 text-xs text-muted">{v.product}{v.baseVersion && ` · based on ${v.baseVersion}`}{v.owner && ` · owner ${v.owner}`}</div>
                    </div>
                    <div className="text-right text-xs">
                      <div>Planned {fmtDate(v.plannedStart, 'dd MMM')} – {fmtDate(v.plannedEnd, 'dd MMM')}</div>
                      <div className="text-muted">Expected {fmtDate(v.expectedRelease, 'dd MMM')}{v.actualRelease && ` · released ${fmtDate(v.actualRelease, 'dd MMM')}`}</div>
                    </div>
                  </div>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <div><div className="mb-1 flex justify-between text-[11px] text-muted"><span>Window</span><span>{v.status === 'Released' ? 'done' : `${elapsed}/${span} days`}</span></div><Progress value={v.status === 'Released' ? 1 : elapsed} max={v.status === 'Released' ? 1 : span} /></div>
                    <div><div className="mb-1 flex justify-between text-[11px] text-muted"><span>SMS IDs done</span><span>{done}/{v.items.length} · {v.releasesDone}/{v.releases} releases</span></div><Progress value={done} max={Math.max(1, v.items.length)} color="linear-gradient(90deg,#10b981,#14b8a6)" /></div>
                  </div>
                  {v.notes && <p className="mt-3 text-sm text-muted">{v.notes}</p>}
                  {v.items.length > 0 && (
                    <ul className="mt-3 flex flex-wrap gap-1.5">
                      {v.items.map((i) => (
                        <li key={i.id} className="inline-flex items-center gap-1.5 rounded-full border border-border py-0.5 pr-1 pl-2 text-xs" title={i.subject}>
                          <span className="font-mono font-semibold">{i.ref}</span><StatusPill status={i.status} />
                          {isManager && <button type="button" aria-label="Remove" className="grid size-4 cursor-pointer place-items-center rounded-full hover:bg-surface-2" onClick={() => detach.mutate({ versionId: v.id, itemId: i.id })}><X className="size-3" /></button>}
                        </li>
                      ))}
                    </ul>
                  )}
                  {isManager && (
                    <div className="mt-3 flex gap-2">
                      <Button size="sm" variant="secondary" icon={<Link2 className="size-3.5" />} onClick={() => setAttach(v)}>Attach SMS IDs</Button>
                      <Button size="sm" variant="ghost" icon={<Pencil className="size-3.5" />} onClick={() => setEdit(v)}>Edit</Button>
                    </div>
                  )}
                </div>
              </li>
            )
          })}
        </ol>
      )}
      {edit && <VersionModal v={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
      {attach && <AttachModal v={attach} onClose={() => setAttach(null)} />}
    </div>
  )
}

function VersionModal({ v, onClose }: { v: ReleaseVersion | null; onClose: () => void }) {
  const [f, setF] = useState({
    projectId: (v?.projectId ?? '') as number | '', versionNo: v?.versionNo ?? '', baseVersion: v?.baseVersion ?? '', ownerId: v?.ownerId ?? null as number | null,
    plannedStart: v?.plannedStart ?? '', plannedEnd: v?.plannedEnd ?? '', expectedRelease: v?.expectedRelease ?? '', actualRelease: v?.actualRelease ?? '',
    status: (v?.status ?? 'Planning') as ReleaseVersionStatus, notes: v?.notes ?? '',
  })
  const set = <K extends keyof typeof f>(k: K, val: (typeof f)[K]) => setF((p) => ({ ...p, [k]: val }))
  const save = useAction(() => {
    const body = { ...f, baseVersion: f.baseVersion || null, expectedRelease: f.expectedRelease || null, actualRelease: f.actualRelease || null, notes: f.notes || null }
    return v ? api.put(`/api/releases/versions/${v.id}`, body) : api.post('/api/releases/versions', body)
  }, { success: 'Version saved', invalidate: [['support']], onSuccess: onClose })
  const err = (k: string) => save.error?.field(k)
  return (
    <Modal open onClose={onClose} size="lg" title={v ? `Edit v${v.versionNo}` : 'New version'}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} disabled={!f.projectId || !f.versionNo || !f.plannedStart || !f.plannedEnd} onClick={() => save.mutate()}>Save</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Product" required error={err('projectId')}><ProductSelect value={f.projectId} onChange={(x) => set('projectId', x)} /></Field>
        <Field label="Owner"><EmployeeSelect value={f.ownerId} onChange={(x) => set('ownerId', x)} placeholder="—" /></Field>
        <Field label="Version no" required error={err('versionNo')}><Input value={f.versionNo} maxLength={40} placeholder="4.3.0" onChange={(e) => set('versionNo', e.target.value)} /></Field>
        <Field label="Base version"><Input value={f.baseVersion} maxLength={40} placeholder="4.2.0" onChange={(e) => set('baseVersion', e.target.value)} /></Field>
        <Field label="Planned start" required><Input type="date" value={f.plannedStart} onChange={(e) => set('plannedStart', e.target.value)} /></Field>
        <Field label="Planned end" required error={err('plannedEnd')}><Input type="date" value={f.plannedEnd} onChange={(e) => set('plannedEnd', e.target.value)} /></Field>
        <Field label="Expected release"><Input type="date" value={f.expectedRelease} onChange={(e) => set('expectedRelease', e.target.value)} /></Field>
        <Field label="Actual release" error={err('actualRelease')}><Input type="date" value={f.actualRelease} onChange={(e) => set('actualRelease', e.target.value)} /></Field>
        <Field label="Status" className="sm:col-span-2"><Segmented value={f.status} onChange={(x) => set('status', x)} options={(['Planning', 'InProgress', 'Released'] as const).map((s) => ({ value: s, label: label(s) }))} /></Field>
        <Field label="Notes" className="sm:col-span-2"><Textarea value={f.notes} maxLength={2000} onChange={(e) => set('notes', e.target.value)} /></Field>
      </div>
    </Modal>
  )
}

function AttachModal({ v, onClose }: { v: ReleaseVersion; onClose: () => void }) {
  const [search, setSearch] = useState('')
  const [picked, setPicked] = useState<number[]>([])
  const s = useDebounced(search)
  const q = useQuery({ queryKey: ['support', 'item-lookup', s, v.projectId], queryFn: () => api.get<ItemLookup[]>(`/api/support/items/lookup${qs({ search: s || undefined, projectId: v.projectId })}`) })
  const save = useAction(() => api.post(`/api/releases/versions/${v.id}/items`, { itemIds: picked }), { success: 'SMS IDs attached', invalidate: [['support']], onSuccess: onClose })
  const existing = new Set(v.items.map((i) => i.id))
  return (
    <Modal open onClose={onClose} title={`Attach SMS IDs to v${v.versionNo}`} description={v.product}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={!picked.length} loading={save.isPending} onClick={() => save.mutate()}>Attach {picked.length || ''}</Button></>}>
      <Input icon={<Search />} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search SMS ID or subject…" autoFocus />
      <ul className="mt-3 max-h-80 divide-y divide-border overflow-y-auto rounded-xl border border-border">
        {q.isPending && <li className="p-3"><Skeleton className="h-8" /></li>}
        {q.data?.filter((i) => !existing.has(i.id)).map((i) => (
          <li key={i.id}>
            <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-surface-2/60">
              <input type="checkbox" className="size-4 accent-brand-600" checked={picked.includes(i.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, i.id] : picked.filter((p) => p !== i.id))} />
              <span className="font-mono text-xs font-semibold">{i.ref}</span><span className="min-w-0 flex-1 truncate">{i.subject}</span><StatusPill status={i.status} />
            </label>
          </li>
        ))}
        {q.data?.length === 0 && <li className="p-4 text-center text-sm text-muted">No matching items for this product.</li>}
      </ul>
    </Modal>
  )
}

// ---------------------------------------------------------------- report
function Report({ onOpen }: { onOpen: (id: number) => void }) {
  const projects = useProjects()
  const [search, setSearch] = useState('')
  const [product, setProduct] = useState<number | ''>('')
  const [stage, setStage] = useState('')
  const [type, setType] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const s = useDebounced(search)
  const f = { search: s || undefined, projectId: product || undefined, stage: stage || undefined, type: type || undefined, from: from || undefined, to: to || undefined }
  const q = useReleases(f)
  const [busy, setBusy] = useState(false)
  const exportCsv = async () => {
    setBusy(true)
    try { await api.download(`/api/releases/export${qs(f)}`, 'releases.csv') } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <div className="space-y-4">
      <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-[1.5fr_1fr_1fr_1fr_auto_auto_auto]">
        <Input icon={<Search />} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search…" />
        <ProductSelect value={product} onChange={setProduct} allLabel="All products" />
        <Select value={stage} onChange={(e) => setStage(e.target.value)}>
          <option value="">Any stage</option>{['Requested', 'Approved', 'Released', 'Rejected', 'Cancelled'].map((x) => <option key={x} value={x}>{x}</option>)}
        </Select>
        <Select value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">Any type</option>{REQUEST_TYPES.map((x) => <option key={x} value={x}>{label(x)}</option>)}
        </Select>
        <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From" />
        <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="To" />
        <Button variant="secondary" icon={<Download className="size-4" />} loading={busy} onClick={exportCsv}>CSV</Button>
      </div>
      {q.isPending ? <Skeleton className="h-72" /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.data.length === 0 ? (
        <EmptyState icon={<Rocket />} title="No releases match" description="Adjust the filters or raise a new release request." />
      ) : (
        <Table className={cn('rounded-2xl border border-border', q.isFetching && 'opacity-70')}>
          <thead><tr><Th>Ref</Th><Th>Product</Th><Th>Type</Th><Th>Environment</Th><Th>SMS IDs</Th><Th>Requested</Th><Th>Stage</Th><Th>Released</Th><Th>QC</Th></tr></thead>
          <tbody>
            {q.data.map((r) => (
              <tr key={r.id} onClick={() => onOpen(r.id)} className="cursor-pointer hover:bg-brand-50/40 dark:hover:bg-white/[0.03]">
                <Td className="font-mono text-xs font-semibold text-brand-600 dark:text-brand-300">{r.ref}</Td>
                <Td><ProductTag name={r.product} color={r.productColor} code={projects.data ? r.productCode : undefined} />{r.versionNo && <span className="ml-1 text-[11px] text-muted">v{r.versionNo}</span>}</Td>
                <Td className="text-xs">{label(r.requestType)} · {label(r.appType)}</Td>
                <Td className="max-w-40 truncate text-xs">{r.environment}</Td>
                <Td className="text-xs">{r.items.map((i) => i.ref).join(', ') || '—'}</Td>
                <Td className="max-w-44"><PersonCell id={r.requestedById} name={r.requestedBy} sub={fmtDate(r.requestedAt, 'dd MMM HH:mm')} /></Td>
                <Td><Badge tone={stageTone[r.stage]} dot>{r.stage}</Badge></Td>
                <Td className="text-xs whitespace-nowrap">{r.releasedAt ? fmtDate(r.releasedAt, 'dd MMM HH:mm') : '—'}</Td>
                <Td>{r.qualityChecked ? <CheckCircle2 className="size-4 text-emerald-500" /> : <span className="text-xs text-muted">—</span>}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </div>
  )
}
