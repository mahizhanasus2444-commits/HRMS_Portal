import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { differenceInCalendarDays } from 'date-fns'
import {
  AlertTriangle, BadgeCheck, CheckCircle2, History, Hourglass, Pencil, Plus, Search, Settings2, ShieldCheck, ShieldQuestion, Trash2, UserPlus, XOctagon,
} from 'lucide-react'
import { api } from '../../lib/api'
import { useAction, useEmployeeLookup } from '../../lib/queries'
import { cn, fmtDate, ago, isoDate, toDate, plural } from '../../lib/utils'
import {
  Avatar, Badge, Button, Card, CardHeader, ConfirmDialog, Drawer, EmptyState, ErrorState, Field, Input, Modal, PageHeader, Select, Skeleton, Stat,
  StatusBadge, Table, Td, Textarea, Th,
} from '../../components/ui'
import type { BgvCheckType, BgvEmployee, BgvEmployeeCheck, BgvList, BgvStatus } from '../../lib/types/records'
import { BgvBadge } from './components'
import { bgvLabel } from './lib'

const STATUSES: BgvStatus[] = ['Initiated', 'InProgress', 'Clear', 'Discrepancy', 'Failed']
const dotColor: Record<BgvStatus, string> = { Initiated: 'bg-sky-500', InProgress: 'bg-violet-500', Clear: 'bg-emerald-500', Discrepancy: 'bg-amber-500', Failed: 'bg-rose-500' }

/** /documents/background — background verification tracker (HR). */
export default function BackgroundVerification() {
  const [status, setStatus] = useState<BgvStatus | ''>('')
  const [typeId, setTypeId] = useState('')
  const [search, setSearch] = useState('')
  const [emp, setEmp] = useState<number | null>(null)
  const [initiate, setInitiate] = useState<{ employeeId?: number } | null>(null)
  const [typesOpen, setTypesOpen] = useState(false)
  const types = useQuery({ queryKey: ['records', 'bgv', 'types'], queryFn: () => api.get<BgvCheckType[]>('/api/bgv/types') })
  const q = useQuery({ queryKey: ['records', 'bgv', 'checks'], queryFn: () => api.get<BgvList>('/api/bgv/checks') })

  const rows = useMemo(() => {
    const s = search.trim().toLowerCase()
    return (q.data?.items ?? []).filter((r) =>
      (!status || r.status === status) && (!typeId || r.checkTypeId === Number(typeId))
      && (!s || `${r.employee} ${r.employeeCode} ${r.agency ?? ''} ${r.department}`.toLowerCase().includes(s)))
  }, [q.data, status, typeId, search])

  const k = q.data?.kpis
  return (
    <div className="space-y-6">
      <PageHeader icon={<ShieldCheck />} title="Background verification" subtitle="Initiate and track identity, education, employment and other checks."
        actions={<>
          <Button variant="secondary" icon={<Settings2 className="size-4" />} onClick={() => setTypesOpen(true)}>Check types</Button>
          <Button icon={<Plus className="size-4" />} onClick={() => setInitiate({})}>Initiate checks</Button>
        </>} />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {!k ? [0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-[86px]" />) : <>
          <Stat label="Open checks" value={k.open} icon={<Hourglass />} tone="violet" hint="initiated or in progress" onClick={() => setStatus('InProgress')} />
          <Stat label="Clear" value={k.clear} icon={<BadgeCheck />} tone="green" onClick={() => setStatus('Clear')} />
          <Stat label="Discrepancies" value={k.discrepancy} icon={<AlertTriangle />} tone="amber" onClick={() => setStatus('Discrepancy')} />
          <Stat label="Failed" value={k.failed} icon={<XOctagon />} tone="red" onClick={() => setStatus('Failed')} />
          <Stat label="Avg turnaround" value={`${k.avgTurnaroundDays}d`} icon={<History />} tone="blue" hint="initiation → completion" />
        </>}
      </div>

      {q.data && q.data.uncoveredJoiners.length > 0 && (
        <Card>
          <CardHeader icon={<ShieldQuestion className="size-4" />} title="Recent joiners without checks" subtitle={`${plural(q.data.uncoveredJoiners.length, 'person', 'people')} joined in the last 120 days`} />
          <div className="flex gap-3 overflow-x-auto px-5 pb-5">
            {q.data.uncoveredJoiners.map((j) => (
              <div key={j.id} className="flex min-w-64 items-center gap-3 rounded-2xl border border-border bg-surface/70 p-3">
                <Avatar name={j.name} id={j.id} size="sm" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold">{j.name}</div>
                  <div className="truncate text-xs text-muted">{j.department} · joined {fmtDate(j.dateOfJoining, 'dd MMM')}</div>
                </div>
                <Button size="sm" variant="secondary" icon={<UserPlus className="size-3.5" />} onClick={() => setInitiate({ employeeId: j.id })}>Start</Button>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-border p-4">
          <div className="min-w-56 flex-1"><Input icon={<Search />} placeholder="Search employee, code, agency" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
          <Select className="w-44" value={status} onChange={(e) => setStatus(e.target.value as BgvStatus | '')} aria-label="Status">
            <option value="">All statuses</option>
            {STATUSES.map((s) => <option key={s} value={s}>{bgvLabel[s]}</option>)}
          </Select>
          <Select className="w-48" value={typeId} onChange={(e) => setTypeId(e.target.value)} aria-label="Check type">
            <option value="">All check types</option>
            {types.data?.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </Select>
        </div>
        {q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.isLoading ? (
          <div className="space-y-2 p-4">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-12" />)}</div>
        ) : rows.length === 0 ? (
          <EmptyState icon={<ShieldCheck />} title="No checks found" description={q.data?.items.length ? 'Try clearing the filters.' : 'Initiate background checks for new joiners to start tracking.'}
            action={<Button size="sm" icon={<Plus className="size-4" />} onClick={() => setInitiate({})}>Initiate checks</Button>} />
        ) : (
          <Table>
            <thead><tr><Th>Employee</Th><Th>Check</Th><Th>Agency</Th><Th>Initiated</Th><Th>Completed</Th><Th>Status</Th><Th>Notes</Th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const age = r.completedOn ? null : differenceInCalendarDays(new Date(), toDate(r.initiatedOn)!)
                return (
                  <tr key={r.id} className="cursor-pointer hover:bg-brand-50/40 dark:hover:bg-white/[0.02]" onClick={() => setEmp(r.employeeId)}>
                    <Td>
                      <div className="flex items-center gap-3">
                        <Avatar name={r.employee} id={r.employeeId} size="sm" />
                        <div className="min-w-0"><div className="truncate font-semibold">{r.employee}</div><div className="truncate text-xs text-muted">{r.employeeCode} · {r.department}</div></div>
                      </div>
                    </Td>
                    <Td className="font-medium">{r.checkType}</Td>
                    <Td className="text-muted">{r.agency ?? '—'}</Td>
                    <Td className="whitespace-nowrap">{fmtDate(r.initiatedOn)}</Td>
                    <Td className="whitespace-nowrap">{r.completedOn ? fmtDate(r.completedOn) : <span className={cn('text-xs', age! > 21 ? 'font-semibold text-rose-600' : 'text-muted')}>{age} days open</span>}</Td>
                    <Td><BgvBadge status={r.status} /></Td>
                    <Td className="max-w-64 truncate text-xs text-muted">{r.notes ?? ''}</Td>
                  </tr>
                )
              })}
            </tbody>
          </Table>
        )}
      </Card>

      {emp && <EmployeeBgvDrawer employeeId={emp} onClose={() => setEmp(null)} onInitiate={() => setInitiate({ employeeId: emp })} />}
      {initiate && <InitiateModal employeeId={initiate.employeeId} types={types.data ?? []} onClose={() => setInitiate(null)} />}
      {typesOpen && <CheckTypesModal types={types.data ?? []} onClose={() => setTypesOpen(false)} />}
    </div>
  )
}

// ---------------------------------------------------------------- employee drawer
function EmployeeBgvDrawer({ employeeId, onClose, onInitiate }: { employeeId: number; onClose: () => void; onInitiate: () => void }) {
  const q = useQuery({ queryKey: ['records', 'bgv', 'employee', employeeId], queryFn: () => api.get<BgvEmployee>(`/api/bgv/employees/${employeeId}`) })
  const [editing, setEditing] = useState<BgvEmployeeCheck | null>(null)
  const [del, setDel] = useState<BgvEmployeeCheck | null>(null)
  const remove = useAction((id: number) => api.del(`/api/bgv/checks/${id}`), { success: 'Check removed', invalidate: [['records', 'bgv']], onSuccess: () => setDel(null) })
  const e = q.data?.employee
  const checks = q.data?.checks ?? []
  const done = checks.filter((c) => c.status === 'Clear').length

  return (
    <Drawer open onClose={onClose} width="max-w-2xl"
      title={e ? <span className="flex items-center gap-3"><Avatar name={e.name} id={e.id} size="sm" />{e.name}</span> : 'Loading…'}
      description={e && <span className="flex flex-wrap items-center gap-2">{e.employeeCode} · {e.designation} · joined {fmtDate(e.dateOfJoining)} <StatusBadge status={e.status} /></span>}
      footer={<Button icon={<Plus className="size-4" />} onClick={onInitiate}>Initiate more checks</Button>}>
      {q.isLoading ? <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-28" />)}</div>
        : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} />
        : checks.length === 0 ? <EmptyState icon={<ShieldQuestion />} title="No checks yet" description="Initiate the standard checks for this employee." />
        : (
          <div className="space-y-4">
            <div className="flex items-center gap-3 rounded-2xl border border-border bg-surface-2/60 p-3">
              <div className="flex h-2.5 flex-1 overflow-hidden rounded-full bg-slate-200/70 dark:bg-white/5">
                {checks.map((c) => <span key={c.id} className={cn('h-full border-r border-surface last:border-0', dotColor[c.status])} style={{ width: `${100 / checks.length}%` }} />)}
              </div>
              <span className="text-xs font-semibold whitespace-nowrap">{done}/{checks.length} clear</span>
            </div>
            {checks.map((c) => (
              <div key={c.id} className="rounded-2xl border border-border bg-surface/70 p-4">
                <div className="flex flex-wrap items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2"><span className="font-semibold">{c.checkType}</span><BgvBadge status={c.status} /></div>
                    <div className="mt-0.5 text-xs text-muted">
                      {c.agency ?? 'No agency'} · initiated {fmtDate(c.initiatedOn)}{c.completedOn ? ` · completed ${fmtDate(c.completedOn)}` : ''}
                    </div>
                    {c.notes && <p className="mt-2 rounded-lg bg-surface-2 px-2.5 py-1.5 text-xs">{c.notes}</p>}
                  </div>
                  <Button size="sm" variant="secondary" icon={<Pencil className="size-3.5" />} onClick={() => setEditing(c)}>Update</Button>
                  <Button size="icon" variant="ghost" aria-label="Delete check" onClick={() => setDel(c)}><Trash2 className="size-4" /></Button>
                </div>
                {c.events.length > 0 && (
                  <ol className="relative mt-3 ml-1.5 space-y-2.5 border-l border-border pl-4">
                    {c.events.map((ev) => (
                      <li key={ev.id} className="relative text-xs">
                        <span className={cn('absolute top-1 -left-[21px] size-2.5 rounded-full ring-2 ring-surface', dotColor[ev.status])} />
                        <span className="font-semibold">{bgvLabel[ev.status]}</span>
                        {ev.note && <span className="text-muted"> — {ev.note}</span>}
                        <div className="text-[11px] text-muted">{ev.by ?? 'System'} · {ago(ev.at)}</div>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            ))}
          </div>
        )}
      {editing && <UpdateCheckModal check={editing} onClose={() => setEditing(null)} />}
      <ConfirmDialog open={!!del} onClose={() => setDel(null)} title="Delete this check?" tone="danger" confirmLabel="Delete" loading={remove.isPending}
        description={del ? `${del.checkType} and its history will be removed.` : undefined} onConfirm={() => del && remove.mutate(del.id)} />
    </Drawer>
  )
}

function UpdateCheckModal({ check, onClose }: { check: BgvEmployeeCheck; onClose: () => void }) {
  const [f, setF] = useState({ status: check.status, agency: check.agency ?? '', initiatedOn: check.initiatedOn, completedOn: check.completedOn ?? '', notes: check.notes ?? '', note: '' })
  const closed = f.status === 'Clear' || f.status === 'Discrepancy' || f.status === 'Failed'
  const save = useAction(() => api.put(`/api/bgv/checks/${check.id}`, {
    status: f.status, agency: f.agency || null, initiatedOn: f.initiatedOn, completedOn: closed ? (f.completedOn || isoDate(new Date())) : null, notes: f.notes || null, note: f.note || null,
  }), { success: 'Check updated', invalidate: [['records', 'bgv']], onSuccess: onClose })
  return (
    <Modal open onClose={onClose} title={`Update ${check.checkType} check`} size="md"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} onClick={() => save.mutate()}>Save</Button></>}>
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2">
          {STATUSES.map((s) => (
            <button key={s} type="button" onClick={() => setF({ ...f, status: s })}
              className={cn('cursor-pointer rounded-xl border px-3 py-1.5 text-sm font-medium transition-all', f.status === s ? 'border-brand-500 bg-brand-50 text-brand-700 ring-4 ring-brand-500/10 dark:bg-brand-500/15 dark:text-brand-200' : 'border-border hover:border-brand-300')}>
              <span className={cn('mr-1.5 inline-block size-2 rounded-full', dotColor[s])} />{bgvLabel[s]}
            </button>
          ))}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Agency / verifier"><Input value={f.agency} onChange={(e) => setF({ ...f, agency: e.target.value })} /></Field>
          <Field label="Initiated on" error={save.error?.field('initiatedOn')}><Input type="date" value={f.initiatedOn} onChange={(e) => setF({ ...f, initiatedOn: e.target.value })} /></Field>
          {closed && <Field label="Completed on" error={save.error?.field('completedOn')} hint="Defaults to today"><Input type="date" value={f.completedOn} onChange={(e) => setF({ ...f, completedOn: e.target.value })} /></Field>}
        </div>
        <Field label="Notes (kept on the check)"><Textarea value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
        <Field label="History note" hint="Added to the history log" error={save.error?.field('note')}>
          <Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder={f.status === 'Discrepancy' || f.status === 'Failed' ? 'Describe the finding (required)' : 'e.g. Agency requested additional documents'} />
        </Field>
      </div>
    </Modal>
  )
}

function InitiateModal({ employeeId, types, onClose }: { employeeId?: number; types: BgvCheckType[]; onClose: () => void }) {
  const emps = useEmployeeLookup()
  const active = types.filter((t) => t.isActive)
  const [f, setF] = useState(() => ({ employeeId: employeeId ? String(employeeId) : '', ids: active.map((t) => t.id), agency: '', initiatedOn: isoDate(new Date()), notes: '' }))
  const save = useAction(() => api.post('/api/bgv/checks', { employeeId: Number(f.employeeId), checkTypeIds: f.ids, agency: f.agency || null, initiatedOn: f.initiatedOn, notes: f.notes || null }), {
    success: () => `${plural(f.ids.length, 'check')} initiated`, invalidate: [['records', 'bgv']], onSuccess: onClose,
  })
  const toggle = (id: number) => setF((x) => ({ ...x, ids: x.ids.includes(id) ? x.ids.filter((i) => i !== id) : [...x.ids, id] }))
  return (
    <Modal open onClose={onClose} title="Initiate background checks" size="md"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} disabled={!f.employeeId || f.ids.length === 0} onClick={() => save.mutate()}>Initiate {f.ids.length || ''}</Button></>}>
      <div className="space-y-4">
        <Field label="Employee" required error={save.error?.field('employeeId')}>
          <Select value={f.employeeId} onChange={(e) => setF({ ...f, employeeId: e.target.value })}>
            <option value="">Select employee…</option>
            {emps.data?.map((e) => <option key={e.id} value={e.id}>{e.name} · {e.employeeCode} · {e.department}</option>)}
          </Select>
        </Field>
        <Field label="Checks" error={save.error?.field('checkTypeIds')}>
          <div className="grid gap-2 sm:grid-cols-2">
            {active.map((t) => (
              <label key={t.id} className={cn('flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 transition-colors', f.ids.includes(t.id) ? 'border-brand-400 bg-brand-50/60 dark:bg-brand-500/10' : 'border-border')}>
                <input type="checkbox" className="mt-0.5 size-4 accent-brand-600" checked={f.ids.includes(t.id)} onChange={() => toggle(t.id)} />
                <span><span className="block text-sm font-semibold text-fg">{t.name}</span>{t.description && <span className="block text-xs">{t.description}</span>}</span>
              </label>
            ))}
          </div>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Agency / verifier"><Input value={f.agency} onChange={(e) => setF({ ...f, agency: e.target.value })} placeholder="e.g. In-house HR" /></Field>
          <Field label="Initiated on" error={save.error?.field('initiatedOn')}><Input type="date" value={f.initiatedOn} onChange={(e) => setF({ ...f, initiatedOn: e.target.value })} /></Field>
        </div>
        <Field label="Notes"><Textarea value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
      </div>
    </Modal>
  )
}

function CheckTypesModal({ types, onClose }: { types: BgvCheckType[]; onClose: () => void }) {
  const [edit, setEdit] = useState<{ id: number | null; name: string; description: string; sortOrder: number; isActive: boolean } | null>(null)
  const save = useAction(() => edit!.id ? api.put(`/api/bgv/types/${edit!.id}`, edit!) : api.post('/api/bgv/types', edit!), {
    success: 'Check type saved', invalidate: [['records', 'bgv']], onSuccess: () => setEdit(null),
  })
  return (
    <Modal open onClose={onClose} title="Check types" description="Checks available when initiating verification.">
      {edit ? (
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
          <Field label="Name" required error={save.error?.field('name')}><Input autoFocus value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
          <Field label="Description"><Input value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field>
          <div className="grid grid-cols-2 items-end gap-4">
            <Field label="Sort order"><Input type="number" value={edit.sortOrder} onChange={(e) => setEdit({ ...edit, sortOrder: Number(e.target.value) })} /></Field>
            <label className="flex h-10 items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-brand-600" checked={edit.isActive} onChange={(e) => setEdit({ ...edit, isActive: e.target.checked })} />Active</label>
          </div>
          <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setEdit(null)}>Back</Button><Button type="submit" loading={save.isPending}>Save</Button></div>
        </form>
      ) : (
        <div className="space-y-3">
          <div className="flex justify-end"><Button size="sm" icon={<Plus className="size-4" />} onClick={() => setEdit({ id: null, name: '', description: '', sortOrder: types.length + 1, isActive: true })}>Add type</Button></div>
          <ul className="divide-y divide-border rounded-2xl border border-border">
            {types.map((t) => (
              <li key={t.id} className={cn('flex items-center gap-3 px-4 py-3', !t.isActive && 'opacity-50')}>
                <CheckCircle2 className="size-4 text-brand-500" />
                <div className="min-w-0 flex-1"><div className="text-sm font-semibold">{t.name}</div><div className="truncate text-xs text-muted">{t.description || '—'}</div></div>
                {!t.isActive && <Badge>Inactive</Badge>}
                <Button variant="ghost" size="icon" aria-label="Edit" onClick={() => setEdit({ id: t.id, name: t.name, description: t.description ?? '', sortOrder: t.sortOrder, isActive: t.isActive })}><Pencil className="size-4" /></Button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Modal>
  )
}

