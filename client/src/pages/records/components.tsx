/* Shared building blocks for the Records module (documents, BGV, recruitment, ID cards). */
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  CheckCircle2, CircleDashed, Download, Eye, FileImage, FileText, FileType2, Loader2, ShieldCheck, Star, Trash2, UploadCloud, XCircle, Clock3,
} from 'lucide-react'
import { api } from '../../lib/api'
import { useAction } from '../../lib/queries'
import { cn, fmtDate, ago, plural } from '../../lib/utils'
import {
  Badge, Button, ConfirmDialog, Drawer, EmptyState, ErrorState, Ring, Segmented, Skeleton, type Tone,
} from '../../components/ui'
import type {
  BgvStatus, CandidateStage, ChecklistType, DocState, EmployeeDoc, InterviewResult, InterviewStatus,
} from '../../lib/types/records'
import { ACCEPT, bgvLabel, bgvTone, docTypeIcon, fetchBlob, fmtBytes, ivLabel, stageTone, uploadDocuments, useChecklist, validateFiles } from './lib'


export interface PreviewTarget { url: string; name: string; contentType: string; meta?: ReactNode }

/** Drawer preview: images and PDFs render inline from an object URL created from an authorised blob fetch. */
export function FilePreviewDrawer({ target, onClose, footer }: { target: PreviewTarget | null; onClose: () => void; footer?: ReactNode }) {
  const inline = !!target && (target.contentType === 'application/pdf' || target.contentType.startsWith('image/'))
  const q = useQuery({
    queryKey: ['records', 'blob', target?.url],
    queryFn: () => fetchBlob(target!.url),
    enabled: !!target && inline,
    staleTime: 60_000, gcTime: 60_000,
  })
  const blob = q.data
  // Ref callback with cleanup (React 19): creates the object URL when the element mounts and revokes it on unmount.
  const attach = useCallback((el: HTMLImageElement | HTMLIFrameElement | null) => {
    if (!el || !blob) return
    const u = URL.createObjectURL(blob)
    el.src = u
    return () => URL.revokeObjectURL(u)
  }, [blob])
  const [downloading, setDownloading] = useState(false)
  const download = async () => {
    if (!target) return
    setDownloading(true)
    try { await api.download(`${target.url}${target.url.includes('?') ? '&' : '?'}download=true`, target.name) } finally { setDownloading(false) }
  }
  return (
    <Drawer open={!!target} onClose={onClose} width="max-w-3xl" title={<span className="block max-w-[36rem] truncate">{target?.name}</span>} description={target?.meta}
      footer={<>{footer}<Button variant="secondary" icon={<Download className="size-4" />} loading={downloading} onClick={download}>Download</Button></>}>
      {!inline ? (
        <EmptyState icon={<FileType2 />} title="No inline preview for this file type" description="Download the file to open it in Word or another viewer." />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : !blob ? (
        <div className="grid h-[70vh] place-items-center"><Loader2 className="size-6 animate-spin text-brand-500" /></div>
      ) : target!.contentType.startsWith('image/') ? (
        <div className="grid min-h-[60vh] place-items-center rounded-2xl border border-border bg-[repeating-conic-gradient(var(--color-surface-2)_0_25%,transparent_0_50%)] bg-[length:20px_20px] p-4">
          <img ref={attach} alt={target!.name} className="max-h-[75vh] max-w-full rounded-xl shadow-lg" />
        </div>
      ) : (
        <iframe ref={attach} title={target!.name} className="h-[75vh] w-full rounded-2xl border border-border bg-white" />
      )}
    </Drawer>
  )
}

export function FileGlyph({ contentType, className }: { contentType: string; className?: string }) {
  const img = contentType.startsWith('image/')
  const pdf = contentType === 'application/pdf'
  return (
    <span className={cn('grid size-10 shrink-0 place-items-center rounded-xl text-white ring-1 ring-white/25 ring-inset bg-gradient-to-br',
      img ? 'from-sky-400 to-blue-600' : pdf ? 'from-rose-500 to-pink-600' : 'from-indigo-500 to-violet-600', className)}>
      {img ? <FileImage className="size-4.5" /> : <FileText className="size-4.5" />}
    </span>
  )
}

/** Drag & drop target + file picker. */
export function Dropzone({ onFiles, busy, compact, label = 'Drop files here or browse', disabled, multiple = true }: {
  onFiles: (files: File[]) => void; busy?: boolean; compact?: boolean; label?: string; disabled?: boolean; multiple?: boolean }) {
  const [over, setOver] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const pick = (list: FileList | null) => {
    const files = Array.from(list ?? [])
    if (files.length) onFiles(multiple ? files : files.slice(0, 1))
  }
  return (
    <div
      role="button" tabIndex={0}
      onClick={() => !busy && !disabled && input.current?.click()}
      onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && !busy && !disabled) { e.preventDefault(); input.current?.click() } }}
      onDragOver={(e) => { e.preventDefault(); if (!disabled) setOver(true) }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); if (!busy && !disabled) pick(e.dataTransfer.files) }}
      className={cn('group flex cursor-pointer items-center justify-center gap-3 rounded-2xl border-2 border-dashed text-center transition-all',
        compact ? 'px-3 py-3 text-xs' : 'flex-col px-6 py-8 text-sm',
        over ? 'border-brand-500 bg-brand-50/70 dark:bg-brand-500/10' : 'border-border hover:border-brand-300 hover:bg-brand-50/40 dark:hover:bg-white/[0.03]',
        (busy || disabled) && 'pointer-events-none opacity-60')}>
      <input ref={input} type="file" className="hidden" accept={ACCEPT} multiple={multiple} onChange={(e) => { pick(e.target.files); e.target.value = '' }} />
      <span className={cn('grid place-items-center rounded-xl bg-gradient-to-br from-brand-500 to-fuchsia-500 text-white shadow-md ring-1 ring-white/25 ring-inset transition-transform group-hover:scale-105',
        compact ? 'size-7' : 'size-11')}>
        {busy ? <Loader2 className="size-4 animate-spin" /> : <UploadCloud className={compact ? 'size-3.5' : 'size-5'} />}
      </span>
      <span>
        <span className="font-semibold text-fg">{busy ? 'Uploading…' : label}</span>
        {!compact && <span className="mt-0.5 block text-xs text-muted">PDF, JPG, PNG, WEBP, DOC, DOCX · up to 10 MB each</span>}
      </span>
    </div>
  )
}

// ---------------------------------------------------------------- badges
const docTone: Record<DocState, Tone> = { Verified: 'green', Pending: 'amber', Rejected: 'red', Missing: 'gray' }
const docIcon: Record<DocState, ReactNode> = {
  Verified: <CheckCircle2 className="size-3.5" />, Pending: <Clock3 className="size-3.5" />, Rejected: <XCircle className="size-3.5" />, Missing: <CircleDashed className="size-3.5" />,
}
export function DocStateBadge({ state, label }: { state: DocState; label?: string }) {
  return <Badge tone={docTone[state]}>{docIcon[state]}{label ?? (state === 'Pending' ? 'Pending review' : state)}</Badge>
}

export function BgvBadge({ status }: { status: BgvStatus }) { return <Badge tone={bgvTone[status]} dot>{bgvLabel[status]}</Badge> }

export function StageBadge({ stage }: { stage: CandidateStage }) { return <Badge tone={stageTone[stage]} dot>{stage}</Badge> }

const ivTone: Record<InterviewStatus, Tone> = { Scheduled: 'blue', Attended: 'green', NotAttended: 'red', Hold: 'amber', Postponed: 'violet', Cancelled: 'gray' }
export function InterviewStatusBadge({ status }: { status: InterviewStatus }) { return <Badge tone={ivTone[status]} dot>{ivLabel[status]}</Badge> }
export function ResultBadge({ result }: { result: InterviewResult }) {
  return <Badge tone={result === 'Pass' ? 'green' : result === 'Fail' ? 'red' : 'gray'}>{result === 'Pending' ? 'Result pending' : result}</Badge>
}

export function Stars({ value, onChange, size = 'sm' }: { value: number | null | undefined; onChange?: (v: number) => void; size?: 'sm' | 'md' }) {
  const v = value ?? 0
  const s = size === 'sm' ? 'size-3.5' : 'size-5'
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`Rating ${v} of 5`}>
      {[1, 2, 3, 4, 5].map((i) => {
        const icon = <Star className={cn(s, i <= v ? 'fill-amber-400 text-amber-400' : 'text-slate-300 dark:text-slate-600')} />
        return onChange
          ? <button key={i} type="button" className="cursor-pointer transition-transform hover:scale-110" onClick={() => onChange(i === v ? 0 : i)} aria-label={`${i} star`}>{icon}</button>
          : <span key={i}>{icon}</span>
      })}
    </span>
  )
}

/** Gradient icon tile used across module headers/cards. */
export function IconTile({ children, from = 'from-brand-500', to = 'to-violet-600', className }: { children: ReactNode; from?: string; to?: string; className?: string }) {
  return <span className={cn('grid size-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br text-white shadow-md ring-1 ring-white/25 ring-inset [&>svg]:size-4.5', from, to, className)}>{children}</span>
}


type DocFilter = 'all' | 'todo' | 'Personal' | 'Office'

/** The document checklist used by "My documents" and inside the HR employee drawer. */
export function DocumentChecklistPanel({ employeeId, summary = true }: { employeeId?: number; summary?: boolean }) {
  const q = useChecklist(employeeId)
  const [filter, setFilter] = useState<DocFilter>('all')
  const [preview, setPreview] = useState<{ doc: EmployeeDoc; type: string } | null>(null)
  const [reject, setReject] = useState<EmployeeDoc | null>(null)
  const [remove, setRemove] = useState<EmployeeDoc | null>(null)
  const [uploadingType, setUploadingType] = useState<number | null>(null)

  const upload = useAction(uploadDocuments, {
    success: (_, v) => `${plural(v.files.length, 'file')} uploaded`, invalidate: [['records']],
    onSuccess: () => setUploadingType(null),
  })
  const review = useAction((v: { id: number; status: 'Verified' | 'Rejected' | 'Pending'; note?: string }) => api.post(`/api/documents/${v.id}/review`, { status: v.status, note: v.note }), {
    success: (_, v) => (v.status === 'Verified' ? 'Document verified' : v.status === 'Rejected' ? 'Document rejected' : 'Moved back to pending'),
    invalidate: [['records']], onSuccess: () => { setReject(null); setPreview(null) },
  })
  const del = useAction((id: number) => api.del(`/api/documents/${id}`), { success: 'Document deleted', invalidate: [['records']], onSuccess: () => setRemove(null) })

  const types = useMemo(() => {
    const all = q.data?.types ?? []
    if (filter === 'todo') return all.filter((t) => t.status === 'Missing' || t.status === 'Rejected')
    if (filter === 'Personal' || filter === 'Office') return all.filter((t) => t.category === filter)
    return all
  }, [q.data, filter])

  if (q.isLoading) return <div className="space-y-3">{summary && <Skeleton className="h-28" />}{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24" />)}</div>
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  const d = q.data!
  const canManage = d.canManage
  const onFiles = (t: ChecklistType, files: File[]) => {
    const err = validateFiles(files)
    if (err) { toast.error(err); return }
    setUploadingType(t.id)
    upload.mutate({ employeeId, documentTypeId: t.id, files }, { onError: () => setUploadingType(null) })
  }
  const pct = d.requiredTotal ? Math.round((d.requiredUploaded / d.requiredTotal) * 100) : 100
  const todo = d.types.filter((t) => t.status === 'Missing' || t.status === 'Rejected').length

  return (
    <div className="space-y-4">
      {summary && (
        <div className="relative overflow-hidden rounded-2xl border border-border bg-gradient-to-br from-brand-50/80 via-surface to-fuchsia-50/60 p-4 dark:from-brand-500/10 dark:via-surface dark:to-fuchsia-500/5">
          <div className="flex flex-wrap items-center gap-5">
            <Ring value={pct} size={84} stroke={9} color="url(#records-ring)">
              <div><div className="font-display text-xl font-extrabold tabular">{pct}%</div><div className="text-[10px] text-muted">complete</div></div>
            </Ring>
            <svg width="0" height="0" className="absolute"><defs><linearGradient id="records-ring" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stopColor="#6366f1" /><stop offset="100%" stopColor="#d946ef" /></linearGradient></defs></svg>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-bold">{d.requiredUploaded} of {d.requiredTotal} required documents submitted</div>
              <div className="mt-1 flex flex-wrap gap-2 text-xs">
                <Badge tone="green"><ShieldCheck className="size-3.5" />{d.requiredVerified} verified</Badge>
                <Badge tone="amber"><Clock3 className="size-3.5" />{d.types.filter((t) => t.status === 'Pending').length} awaiting review</Badge>
                <Badge tone={todo ? 'red' : 'gray'}><CircleDashed className="size-3.5" />{todo} to upload</Badge>
                <Badge tone="brand"><FileText className="size-3.5" />{plural(d.totalFiles, 'file')}</Badge>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmented size="sm" value={filter} onChange={setFilter} options={[
          { value: 'all', label: 'All' }, { value: 'todo', label: `To do${todo ? ` (${todo})` : ''}` },
          { value: 'Personal', label: 'Personal' }, { value: 'Office', label: 'Office' },
        ]} />
        {canManage && !d.isSelf && <span className="text-xs text-muted">Uploading here adds files on behalf of {d.employee.name.split(' ')[0]}.</span>}
      </div>

      {types.length === 0 ? (
        <EmptyState icon={<CheckCircle2 />} title="Nothing to do here" description="Every document in this view has been submitted." className="py-8" />
      ) : (
        <div className="space-y-3">
          {types.map((t) => (
            <div key={t.id} className={cn('rounded-2xl border bg-surface/70 p-4 transition-colors',
              t.status === 'Rejected' ? 'border-rose-200 dark:border-rose-500/30' : t.status === 'Missing' && t.isRequired ? 'border-amber-200/80 dark:border-amber-500/20' : 'border-border')}>
              <div className="flex flex-wrap items-start gap-3">
                <IconTile from={t.category === 'Office' ? 'from-sky-400' : 'from-brand-500'} to={t.category === 'Office' ? 'to-blue-600' : 'to-fuchsia-500'}>{docTypeIcon(t.name)}</IconTile>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{t.name}</span>
                    {t.isRequired ? <Badge tone="brand">Required</Badge> : <Badge>Optional</Badge>}
                    <span className="text-xs text-muted">{t.category}</span>
                  </div>
                  {t.description && <p className="mt-0.5 text-xs text-muted">{t.description}</p>}
                </div>
                <DocStateBadge state={t.status} />
              </div>

              {t.files.length > 0 && (
                <ul className="mt-3 divide-y divide-border rounded-xl border border-border bg-surface">
                  {t.files.map((f) => (
                    <li key={f.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
                      <FileGlyph contentType={f.contentType} className="size-9" />
                      <div className="min-w-0 flex-1">
                        <button type="button" className="block max-w-full cursor-pointer truncate text-left text-sm font-medium hover:text-brand-600" onClick={() => setPreview({ doc: f, type: t.name })}>{f.originalName}</button>
                        <div className="text-xs text-muted">
                          {fmtBytes(f.sizeBytes)} · uploaded {ago(f.uploadedAt)}{f.uploadedBy ? ` by ${f.uploadedBy}` : ''}
                          {f.reviewedBy && f.status !== 'Pending' && <> · {f.status.toLowerCase()} by {f.reviewedBy}</>}
                        </div>
                        {f.reviewNote && <div className={cn('mt-1 rounded-lg px-2 py-1 text-xs', f.status === 'Rejected' ? 'bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300' : 'bg-surface-2 text-muted')}>“{f.reviewNote}”</div>}
                      </div>
                      <DocStateBadge state={f.status} label={f.status === 'Pending' ? 'Pending' : undefined} />
                      <div className="flex items-center gap-0.5">
                        <Button variant="ghost" size="icon" aria-label="Preview" onClick={() => setPreview({ doc: f, type: t.name })}><Eye className="size-4" /></Button>
                        <Button variant="ghost" size="icon" aria-label="Download" onClick={() => api.download(`/api/documents/${f.id}/file?download=true`, f.originalName)}><Download className="size-4" /></Button>
                        {canManage && f.status !== 'Verified' && <Button variant="ghost" size="icon" aria-label="Verify" className="text-emerald-600" loading={review.isPending && review.variables?.id === f.id} onClick={() => review.mutate({ id: f.id, status: 'Verified' })}><CheckCircle2 className="size-4" /></Button>}
                        {canManage && f.status !== 'Rejected' && <Button variant="ghost" size="icon" aria-label="Reject" className="text-rose-600" onClick={() => setReject(f)}><XCircle className="size-4" /></Button>}
                        {f.canDelete && <Button variant="ghost" size="icon" aria-label="Delete" onClick={() => setRemove(f)}><Trash2 className="size-4" /></Button>}
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              {(d.isSelf || canManage) && (
                <div className="mt-3">
                  <Dropzone compact busy={upload.isPending && uploadingType === t.id} disabled={upload.isPending && uploadingType !== t.id}
                    label={t.files.length ? 'Add another file' : t.status === 'Rejected' ? 'Upload a corrected copy' : `Upload ${t.name}`} onFiles={(fs) => onFiles(t, fs)} />
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <FilePreviewDrawer
        target={preview ? { url: `/api/documents/${preview.doc.id}/file`, name: preview.doc.originalName, contentType: preview.doc.contentType,
          meta: <span className="flex flex-wrap items-center gap-2">{preview.type} · {fmtBytes(preview.doc.sizeBytes)} · {fmtDate(preview.doc.uploadedAt)} <DocStateBadge state={preview.doc.status} /></span> } : null}
        onClose={() => setPreview(null)}
        footer={canManage && preview ? <>
          {preview.doc.status !== 'Rejected' && <Button variant="secondary" className="text-rose-600" icon={<XCircle className="size-4" />} onClick={() => setReject(preview.doc)}>Reject</Button>}
          {preview.doc.status !== 'Verified' && <Button variant="success" icon={<CheckCircle2 className="size-4" />} loading={review.isPending} onClick={() => review.mutate({ id: preview.doc.id, status: 'Verified' })}>Verify</Button>}
        </> : undefined} />

      <ConfirmDialog open={!!reject} onClose={() => setReject(null)} title="Reject document" tone="danger" confirmLabel="Reject"
        description={reject ? `${reject.originalName} — the employee will be asked to upload it again.` : undefined}
        commentLabel="Reason (shared with the employee)" commentRequired loading={review.isPending}
        onConfirm={(note) => reject && review.mutate({ id: reject.id, status: 'Rejected', note })} />
      <ConfirmDialog open={!!remove} onClose={() => setRemove(null)} title="Delete this file?" tone="danger" confirmLabel="Delete"
        description={remove?.originalName} loading={del.isPending} onConfirm={() => remove && del.mutate(remove.id)} />
    </div>
  )
}

/** Small labelled key/value used in drawers. */
export function KV({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] font-semibold tracking-wide text-muted uppercase">{label}</div>
      <div className="mt-0.5 truncate text-sm">{children ?? '—'}</div>
    </div>
  )
}

export function ChartTip({ title, rows }: { title?: ReactNode; rows: { name: string; value: ReactNode; color?: string }[] }) {
  if (!rows.length) return null
  return (
    <div className="card min-w-36 !bg-surface px-3 py-2 text-xs shadow-lg">
      {title && <div className="mb-1 font-semibold text-fg">{title}</div>}
      {rows.map((r, i) => (
        <div key={i} className="flex items-center justify-between gap-4 py-0.5">
          <span className="flex items-center gap-1.5 text-muted">{r.color && <span className="size-2 rounded-full" style={{ background: r.color }} />}{r.name}</span>
          <span className="font-semibold text-fg tabular">{r.value}</span>
        </div>
      ))}
    </div>
  )
}
