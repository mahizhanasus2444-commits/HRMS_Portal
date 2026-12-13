import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import {
  CheckCircle2, CircleDashed, Clock3, FileWarning, FolderCheck, IdCard, ListChecks, Pencil, Plus, Search, Settings2, ShieldCheck, Users, XCircle,
} from 'lucide-react'
import { api } from '../../lib/api'
import { useAction, useDepartments } from '../../lib/queries'
import { cn } from '../../lib/utils'
import {
  Avatar, Badge, Button, Card, Drawer, EmptyState, ErrorState, Field, Input, Modal, PageHeader, Progress, Select, Skeleton, Stat, StatusBadge, Table, Td, Th,
} from '../../components/ui'
import type { DocState, DocumentMatrix, DocumentType, MatrixRow, UpsertDocumentType } from '../../lib/types/records'
import { DocumentChecklistPanel } from './components'
import { docTypeIcon } from './lib'

type View = 'all' | 'incomplete' | 'complete' | 'review' | 'rejected'

const cellStyle: Record<DocState, string> = {
  Verified: 'bg-emerald-500 text-white shadow-[0_4px_12px_-4px_rgb(16_185_129/0.7)]',
  Pending: 'bg-amber-400 text-white shadow-[0_4px_12px_-4px_rgb(245_158_11/0.7)]',
  Rejected: 'bg-rose-500 text-white shadow-[0_4px_12px_-4px_rgb(244_63_94/0.7)]',
  Missing: 'border border-dashed border-slate-300 text-slate-300 dark:border-slate-600 dark:text-slate-600',
}
const cellIcon: Record<DocState, React.ReactNode> = {
  Verified: <CheckCircle2 className="size-3.5" />, Pending: <Clock3 className="size-3.5" />, Rejected: <XCircle className="size-3.5" />, Missing: <CircleDashed className="size-3.5" />,
}

/** /documents/hr — compliance matrix of employees × required document types. */
export default function DocumentsHr() {
  const [departmentId, setDepartmentId] = useState('')
  const [view, setView] = useState<View>('all')
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState<MatrixRow | null>(null)
  const [typesOpen, setTypesOpen] = useState(false)
  const depts = useDepartments()
  const q = useQuery({
    queryKey: ['records', 'matrix', departmentId],
    queryFn: () => api.get<DocumentMatrix>(`/api/documents/matrix${departmentId ? `?departmentId=${departmentId}` : ''}`),
  })

  const rows = useMemo(() => {
    const s = search.trim().toLowerCase()
    return (q.data?.rows ?? []).filter((r) => {
      if (s && !`${r.name} ${r.employeeCode} ${r.designation}`.toLowerCase().includes(s)) return false
      if (view === 'incomplete') return r.missing > 0
      if (view === 'complete') return r.missing === 0
      if (view === 'review') return r.pendingReview > 0
      if (view === 'rejected') return r.cells.some((c) => c.state === 'Rejected')
      return true
    })
  }, [q.data, search, view])

  const k = q.data?.kpis
  return (
    <div className="space-y-6">
      <PageHeader icon={<FolderCheck />} title="Document tracker" subtitle="Who has submitted what — verify, reject and upload on behalf of employees."
        actions={<>
          <Link to="/documents/id-cards"><Button variant="secondary" icon={<IdCard className="size-4" />}>ID cards</Button></Link>
          <Button variant="secondary" icon={<Settings2 className="size-4" />} onClick={() => setTypesOpen(true)}>Document types</Button>
        </>} />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {q.isLoading || !k ? [0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[86px]" />) : <>
          <Stat label="Overall completion" value={`${k.overallPercent}%`} icon={<ListChecks />} tone="brand" hint={`${k.employees} employees tracked`} />
          <Stat label="Fully submitted" value={k.fullyComplete} icon={<ShieldCheck />} tone="green" hint={`${k.fullyVerified} fully verified`} onClick={() => setView('complete')} />
          <Stat label="Awaiting review" value={k.pendingReview} icon={<Clock3 />} tone="amber" hint="files pending HR verification" onClick={() => setView('review')} />
          <Stat label="Missing documents" value={k.missingDocs} icon={<FileWarning />} tone="red" hint="required items not yet submitted" onClick={() => setView('incomplete')} />
        </>}
      </div>

      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-border p-4">
          <div className="min-w-56 flex-1"><Input icon={<Search />} placeholder="Search employee, code or designation" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
          <Select className="w-48" value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} aria-label="Department">
            <option value="">All departments</option>
            {depts.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </Select>
          <Select className="w-48" value={view} onChange={(e) => setView(e.target.value as View)} aria-label="Status">
            <option value="all">All employees</option>
            <option value="incomplete">Incomplete</option>
            <option value="complete">Fully submitted</option>
            <option value="review">Has files to review</option>
            <option value="rejected">Has rejected files</option>
          </Select>
        </div>
        <div className="flex flex-wrap items-center gap-3 px-4 pt-3 text-xs text-muted">
          {(['Verified', 'Pending', 'Rejected', 'Missing'] as DocState[]).map((s) => (
            <span key={s} className="inline-flex items-center gap-1.5"><span className={cn('grid size-5 place-items-center rounded-md', cellStyle[s])}>{cellIcon[s]}</span>{s === 'Pending' ? 'Pending review' : s}</span>
          ))}
          <span className="ml-auto">{rows.length} of {q.data?.rows.length ?? 0} employees</span>
        </div>

        {q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.isLoading ? (
          <div className="space-y-2 p-4">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-12" />)}</div>
        ) : rows.length === 0 ? (
          <EmptyState icon={<Users />} title="No employees match" description="Try a different department, status or search." />
        ) : (
          <Table className="mt-2 max-h-[65vh] overflow-auto">
            <thead className="sticky top-0 z-10">
              <tr>
                <Th className="sticky left-0 z-20 min-w-60">Employee</Th>
                {q.data!.types.map((t) => (
                  <Th key={t.id} className="text-center"><span className="inline-flex max-w-24 flex-col items-center gap-1 whitespace-normal normal-case tracking-normal [&>svg]:size-3.5">{docTypeIcon(t.name)}<span className="leading-tight">{t.name}</span></span></Th>
                ))}
                <Th className="min-w-40">Completion</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.employeeId} className="group hover:bg-brand-50/40 dark:hover:bg-white/[0.02]">
                  <Td className="sticky left-0 z-[5] bg-surface group-hover:bg-brand-50/60 dark:group-hover:bg-surface-2">
                    <button type="button" className="flex cursor-pointer items-center gap-3 text-left" onClick={() => setOpen(r)}>
                      <Avatar name={r.name} id={r.employeeId} size="sm" />
                      <span className="min-w-0">
                        <span className="block truncate font-semibold hover:text-brand-600">{r.name}</span>
                        <span className="block truncate text-xs text-muted">{r.employeeCode} · {r.department}</span>
                      </span>
                    </button>
                  </Td>
                  {r.cells.map((c) => (
                    <Td key={c.typeId} className="text-center">
                      <button type="button" title={`${q.data!.types.find((t) => t.id === c.typeId)?.name}: ${c.state}`} onClick={() => setOpen(r)}
                        className={cn('inline-grid size-7 cursor-pointer place-items-center rounded-lg transition-transform hover:scale-110', cellStyle[c.state])}>{cellIcon[c.state]}</button>
                    </Td>
                  ))}
                  <Td>
                    <div className="flex items-center gap-2">
                      <Progress value={r.percent} className="w-20" color={r.percent === 100 ? '#10b981' : undefined} />
                      <span className="w-9 text-xs font-semibold tabular">{r.percent}%</span>
                      {r.pendingReview > 0 && <Badge tone="amber">{r.pendingReview}</Badge>}
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      <Drawer open={!!open} onClose={() => setOpen(null)} width="max-w-2xl"
        title={open && <span className="flex items-center gap-3"><Avatar name={open.name} id={open.employeeId} size="sm" />{open.name}</span>}
        description={open && <span className="flex flex-wrap items-center gap-2">{open.employeeCode} · {open.designation} · {open.department} <StatusBadge status={open.status} /></span>}>
        {open && <DocumentChecklistPanel employeeId={open.employeeId} />}
      </Drawer>

      {typesOpen && <DocTypesModal onClose={() => setTypesOpen(false)} />}
    </div>
  )
}

// ---------------------------------------------------------------- document types master
const blankType: UpsertDocumentType = { name: '', category: 'Personal', description: '', isRequired: true, allEmployees: true, sortOrder: 0, isActive: true }

function DocTypesModal({ onClose }: { onClose: () => void }) {
  const q = useQuery({ queryKey: ['records', 'doc-types', 'all'], queryFn: () => api.get<DocumentType[]>('/api/documents/types?all=true') })
  const [edit, setEdit] = useState<{ id: number | null; form: UpsertDocumentType } | null>(null)
  const save = useAction((v: { id: number | null; form: UpsertDocumentType }) => v.id ? api.put(`/api/documents/types/${v.id}`, v.form) : api.post('/api/documents/types', v.form), {
    success: 'Document type saved', invalidate: [['records']], onSuccess: () => setEdit(null),
  })
  const set = (p: Partial<UpsertDocumentType>) => setEdit((e) => e && { ...e, form: { ...e.form, ...p } })

  return (
    <Modal open onClose={onClose} size="lg" title="Document types" description="The checklist every employee sees. Required types count towards completion.">
      {edit ? (
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(edit) }}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name" required error={save.error?.field('name')}><Input autoFocus value={edit.form.name} onChange={(e) => set({ name: e.target.value })} /></Field>
            <Field label="Category">
              <Select value={edit.form.category} onChange={(e) => set({ category: e.target.value as UpsertDocumentType['category'] })}>
                <option value="Personal">Personal</option><option value="Office">Office</option>
              </Select>
            </Field>
            <Field label="Description" className="sm:col-span-2"><Input value={edit.form.description ?? ''} onChange={(e) => set({ description: e.target.value })} /></Field>
            <Field label="Sort order"><Input type="number" value={edit.form.sortOrder} onChange={(e) => set({ sortOrder: Number(e.target.value) })} /></Field>
            <Field label="Allowed for"><Select value="all" disabled><option value="all">All employees</option></Select></Field>
          </div>
          <div className="flex flex-wrap gap-5 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-brand-600" checked={edit.form.isRequired} onChange={(e) => set({ isRequired: e.target.checked })} />Required</label>
            <label className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-brand-600" checked={edit.form.isActive} onChange={(e) => set({ isActive: e.target.checked })} />Active</label>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setEdit(null)}>Back</Button>
            <Button type="submit" loading={save.isPending}>Save</Button>
          </div>
        </form>
      ) : q.isLoading ? <Skeleton className="h-60" /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : (
        <div className="space-y-3">
          <div className="flex justify-end"><Button size="sm" icon={<Plus className="size-4" />} onClick={() => setEdit({ id: null, form: { ...blankType, sortOrder: (q.data?.length ?? 0) + 1 } })}>Add type</Button></div>
          <ul className="divide-y divide-border rounded-2xl border border-border">
            {q.data!.map((t) => (
              <li key={t.id} className={cn('flex items-center gap-3 px-4 py-3', !t.isActive && 'opacity-50')}>
                <span className="grid size-8 place-items-center rounded-lg bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300 [&>svg]:size-4">{docTypeIcon(t.name)}</span>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold">{t.name}</div>
                  <div className="truncate text-xs text-muted">{t.category} · {t.description || 'No description'}</div>
                </div>
                {t.isRequired ? <Badge tone="brand">Required</Badge> : <Badge>Optional</Badge>}
                {!t.isActive && <Badge>Inactive</Badge>}
                <Button variant="ghost" size="icon" aria-label="Edit" onClick={() => setEdit({ id: t.id, form: { name: t.name, category: t.category, description: t.description, isRequired: t.isRequired, allEmployees: t.allEmployees, sortOrder: t.sortOrder, isActive: t.isActive } })}><Pencil className="size-4" /></Button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Modal>
  )
}
