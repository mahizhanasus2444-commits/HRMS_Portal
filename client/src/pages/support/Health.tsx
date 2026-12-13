import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { addDays } from 'date-fns'
import { AlertTriangle, Check, CheckCheck, ChevronLeft, ChevronRight, HeartPulse, ListChecks, Pencil, Plus, SkipForward, X } from 'lucide-react'
import { api, qs } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { useAction, useProjects } from '../../lib/queries'
import {
  HEALTH_CATEGORIES, type HealthCheckCategory, type HealthCheckStatus, type HealthDayItem, type HealthHeatmap, type HealthItem,
} from '../../lib/types/support'
import { ago, cn, fmtDate, isoDate, toDate } from '../../lib/utils'
import {
  Badge, Button, Card, CardHeader, EmptyState, ErrorState, Field, Input, Modal, PageHeader, Ring, Select, Skeleton, Table, Td, Textarea, Th,
} from '../../components/ui'
import { healthTone, label } from './helpers'

export default function Health() {
  const { isManager } = useAuth()
  const [date, setDate] = useState(() => isoDate(new Date()))
  const [product, setProduct] = useState<number | null>(null)
  const [manage, setManage] = useState(false)
  const heat = useQuery({ queryKey: ['support', 'health', 'heatmap'], queryFn: () => api.get<HealthHeatmap>('/api/support/health/heatmap?days=30') })
  const products = heat.data?.products ?? []
  const pid = product ?? products[0]?.projectId ?? null
  const [today] = useState(() => isoDate(new Date()))

  return (
    <div className="space-y-6">
      <PageHeader title="Health checks" icon={<HeartPulse />} subtitle="Daily product checklist — one click per item, issues flagged with remarks, 30-day history."
        actions={isManager ? <Button variant="secondary" icon={<ListChecks className="size-4" />} onClick={() => setManage(true)}>Manage checklist</Button> : undefined} />

      {heat.isPending ? <Skeleton className="h-12 rounded-2xl" /> : heat.isError ? <Card><ErrorState error={heat.error} onRetry={() => heat.refetch()} /></Card> : products.length === 0 ? (
        <Card><EmptyState icon={<HeartPulse />} title="No health checks configured" description={isManager ? 'Add checklist items per product to start daily checks.' : 'Ask a manager to set up the checklist.'}
          action={isManager ? <Button size="sm" onClick={() => setManage(true)}>Set up checklist</Button> : undefined} /></Card>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {products.map((p) => (
                <button key={p.projectId} type="button" onClick={() => setProduct(p.projectId)}
                  className={cn('inline-flex cursor-pointer items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm font-semibold transition-all',
                    pid === p.projectId ? 'border-transparent bg-brand-gradient text-white shadow-md' : 'border-border bg-surface text-muted hover:text-fg')}>
                  <span className="size-2 rounded-full ring-2 ring-white/60" style={{ background: p.color }} />{p.name}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1">
              <Button size="icon" variant="ghost" aria-label="Previous day" onClick={() => setDate(isoDate(addDays(toDate(date)!, -1)))}><ChevronLeft className="size-4" /></Button>
              <Input type="date" value={date} max={today} onChange={(e) => e.target.value && setDate(e.target.value)} className="w-40" />
              <Button size="icon" variant="ghost" aria-label="Next day" disabled={date >= today} onClick={() => setDate(isoDate(addDays(toDate(date)!, 1)))}><ChevronRight className="size-4" /></Button>
              {date !== today && <Button size="sm" variant="secondary" onClick={() => setDate(today)}>Today</Button>}
            </div>
          </div>
          {pid && <DayGrid projectId={pid} date={date} />}
          <HeatmapCard data={heat.data!} onPick={(p, d) => { setProduct(p); setDate(d) }} />
        </>
      )}
      {manage && <ManageModal onClose={() => setManage(false)} />}
    </div>
  )
}

function DayGrid({ projectId, date }: { projectId: number; date: string }) {
  const q = useQuery({ queryKey: ['support', 'health', 'day', projectId, date], queryFn: () => api.get<{ date: string; items: HealthDayItem[] }>(`/api/support/health/day${qs({ projectId, date })}`) })
  const [issueFor, setIssueFor] = useState<HealthDayItem | null>(null)
  const record = useAction((v: { itemId: number; status: HealthCheckStatus; remarks?: string | null }) => api.post('/api/support/health/runs', { ...v, date }), {
    invalidate: [['support', 'health']], onSuccess: () => setIssueFor(null),
  })
  const markAll = useAction(() => api.post<{ marked: number }>('/api/support/health/runs/mark-all', { projectId, date, status: 'OK' }), {
    success: (r) => `${r.marked} item(s) marked OK`, invalidate: [['support', 'health']],
  })
  const items = useMemo(() => q.data?.items ?? [], [q.data])
  const groups = useMemo(() => HEALTH_CATEGORIES.map((c) => ({ c, items: items.filter((i) => i.category === c) })).filter((g) => g.items.length), [items])
  const done = items.filter((i) => i.status).length
  const issues = items.filter((i) => i.status === 'Issue').length

  if (q.isPending) return <Skeleton className="h-80 rounded-2xl" />
  if (q.isError) return <Card><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card>
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border p-5">
        <div className="flex items-center gap-4">
          <Ring value={done} max={Math.max(1, items.length)} size={64} color={issues ? '#f43f5e' : done === items.length ? '#10b981' : 'var(--color-brand-500)'}>
            <span className="text-sm font-bold tabular">{done}/{items.length}</span>
          </Ring>
          <div>
            <div className="font-display text-lg font-bold">{fmtDate(date, 'EEEE, dd MMM')}</div>
            <div className="text-sm text-muted">{done === items.length ? (issues ? `${issues} issue(s) reported` : 'All checks passed') : `${items.length - done} check(s) remaining`}</div>
          </div>
        </div>
        <Button variant="success" icon={<CheckCheck className="size-4" />} disabled={done === items.length} loading={markAll.isPending} onClick={() => markAll.mutate()}>Mark remaining OK</Button>
      </div>
      {items.length === 0 ? <EmptyState title="No checklist items for this product" /> : (
        <div className="divide-y divide-border">
          {groups.map((g) => (
            <div key={g.c} className="p-4">
              <div className="mb-2 text-[11px] font-semibold tracking-[0.12em] text-muted uppercase">{label(g.c)}</div>
              <ul className="space-y-2">
                {g.items.map((it) => (
                  <li key={it.id} className={cn('flex flex-col gap-3 rounded-2xl border p-3 sm:flex-row sm:items-center',
                    it.status === 'OK' ? 'border-emerald-200 bg-emerald-50/40 dark:border-emerald-500/25 dark:bg-emerald-500/5'
                      : it.status === 'Issue' ? 'border-rose-200 bg-rose-50/50 dark:border-rose-500/30 dark:bg-rose-500/10' : 'border-border')}>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-sm font-semibold">{it.feature}{it.status && <Badge tone={healthTone[it.status]}>{it.status}</Badge>}</div>
                      {it.scenario && <div className="text-xs text-muted">{it.scenario}</div>}
                      {(it.remarks || it.checkedBy) && <div className="mt-1 text-xs">{it.remarks && <span className="text-rose-600 dark:text-rose-300">{it.remarks} · </span>}<span className="text-muted">{it.checkedBy} {ago(it.checkedAt)}</span></div>}
                    </div>
                    <div className="flex shrink-0 gap-1.5">
                      <Button size="sm" variant={it.status === 'OK' ? 'success' : 'secondary'} icon={<Check className="size-3.5" />}
                        loading={record.isPending && record.variables?.itemId === it.id && record.variables.status === 'OK'}
                        onClick={() => record.mutate({ itemId: it.id, status: 'OK' })}>OK</Button>
                      <Button size="sm" variant={it.status === 'Issue' ? 'danger' : 'secondary'} icon={<AlertTriangle className="size-3.5" />} onClick={() => setIssueFor(it)}>Issue</Button>
                      <Button size="sm" variant="ghost" icon={<SkipForward className="size-3.5" />} aria-label="Skip"
                        onClick={() => record.mutate({ itemId: it.id, status: 'Skipped' })}>Skip</Button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
      {issueFor && <IssueModal item={issueFor} loading={record.isPending} error={record.error?.field('remarks')} onClose={() => setIssueFor(null)}
        onSave={(remarks) => record.mutate({ itemId: issueFor.id, status: 'Issue', remarks })} />}
    </Card>
  )
}

function IssueModal({ item, onClose, onSave, loading, error }: { item: HealthDayItem; onClose: () => void; onSave: (r: string) => void; loading: boolean; error?: string }) {
  const [text, setText] = useState(item.status === 'Issue' ? item.remarks ?? '' : '')
  return (
    <Modal open onClose={onClose} size="sm" title={`Report issue · ${item.feature}`} description={item.scenario ?? undefined}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant="danger" loading={loading} disabled={!text.trim()} onClick={() => onSave(text.trim())}>Save issue</Button></>}>
      <Field label="What went wrong?" required error={error}><Textarea autoFocus rows={3} value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} placeholder="Observed behaviour, time, ticket raised…" /></Field>
    </Modal>
  )
}

function HeatmapCard({ data, onPick }: { data: HealthHeatmap; onPick: (projectId: number, date: string) => void }) {
  const cell = (d: { ok: number; issue: number; skipped: number }, total: number) => {
    const done = d.ok + d.issue + d.skipped
    if (done === 0) return 'bg-slate-200/70 dark:bg-white/5'
    if (d.issue > 0) return d.issue > 1 ? 'bg-rose-500' : 'bg-rose-400'
    if (done < total || d.skipped > 0) return 'bg-amber-300 dark:bg-amber-500/70'
    return 'bg-emerald-500'
  }
  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_340px]">
      <Card>
        <CardHeader title="Last 30 days" subtitle={`${fmtDate(data.from, 'dd MMM')} – ${fmtDate(data.to, 'dd MMM')} · click a day to open it`} icon={<HeartPulse className="size-4" />}
          action={<div className="hidden items-center gap-3 text-[11px] text-muted sm:flex">
            <span className="flex items-center gap-1"><span className="size-2.5 rounded-sm bg-emerald-500" />All OK</span>
            <span className="flex items-center gap-1"><span className="size-2.5 rounded-sm bg-amber-300" />Partial</span>
            <span className="flex items-center gap-1"><span className="size-2.5 rounded-sm bg-rose-500" />Issue</span>
            <span className="flex items-center gap-1"><span className="size-2.5 rounded-sm bg-slate-200 dark:bg-white/10" />Not run</span>
          </div>} />
        <div className="space-y-4 overflow-x-auto px-5 pb-5">
          {data.products.map((p) => {
            const okDays = p.days.filter((d) => d.ok === p.items).length
            return (
              <div key={p.projectId} className="min-w-[560px]">
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <span className="flex items-center gap-2 font-semibold"><span className="size-2 rounded-full" style={{ background: p.color }} />{p.name}</span>
                  <span className="text-muted">{okDays}/{p.days.length} clean days</span>
                </div>
                <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${p.days.length}, minmax(0, 1fr))` }}>
                  {p.days.map((d) => (
                    <button key={d.date} type="button" onClick={() => onPick(p.projectId, d.date)}
                      title={`${fmtDate(d.date, 'EEE dd MMM')}: ${d.ok} OK, ${d.issue} issue, ${d.skipped} skipped of ${p.items}`}
                      className={cn('aspect-square cursor-pointer rounded-[5px] transition-transform hover:scale-125', cell(d, p.items))} />
                  ))}
                </div>
              </div>
            )
          })}
        </div>
      </Card>
      <Card>
        <CardHeader title="Recent issues" icon={<AlertTriangle className="size-4" />} />
        <ul className="space-y-2 px-5 pb-5">
          {data.recentIssues.length === 0 && <li className="text-sm text-muted">No issues in the last 30 days.</li>}
          {data.recentIssues.map((i) => (
            <li key={i.id} className="rounded-xl border border-border p-2.5 text-xs">
              <div className="flex justify-between gap-2"><span className="font-semibold">{i.feature}</span><span className="text-muted">{fmtDate(i.date, 'dd MMM')}</span></div>
              <div className="text-muted">{i.product} · {i.checkedBy}</div>
              {i.remarks && <div className="mt-1 text-rose-600 dark:text-rose-300">{i.remarks}</div>}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  )
}

function ManageModal({ onClose }: { onClose: () => void }) {
  const q = useQuery({ queryKey: ['support', 'health', 'items'], queryFn: () => api.get<HealthItem[]>('/api/support/health/items?all=true') })
  const projects = useProjects()
  const [pid, setPid] = useState<number | ''>('')
  const [edit, setEdit] = useState<HealthItem | 'new' | null>(null)
  const projectId = pid || projects.data?.[0]?.id || ''
  const rows = (q.data ?? []).filter((i) => i.projectId === projectId)
  return (
    <Modal open onClose={onClose} size="xl" title="Health checklist" description="Items checked every day per product."
      footer={<Button variant="secondary" onClick={onClose}>Done</Button>}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <Select value={projectId} onChange={(e) => setPid(Number(e.target.value))} className="w-60">
          {projects.data?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </Select>
        <Button size="sm" icon={<Plus className="size-4" />} disabled={!projectId} onClick={() => setEdit('new')}>Add item</Button>
      </div>
      {q.isPending ? <Skeleton className="h-40" /> : rows.length === 0 ? <EmptyState title="No items for this product" /> : (
        <Table className="rounded-xl border border-border">
          <thead><tr><Th>#</Th><Th>Category</Th><Th>Page / feature</Th><Th>Scenario</Th><Th>Active</Th><Th /></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className={cn(!r.isActive && 'opacity-50')}>
                <Td className="tabular">{r.sortOrder}</Td><Td>{label(r.category)}</Td><Td className="font-medium">{r.feature}</Td>
                <Td className="max-w-64 truncate text-xs text-muted">{r.scenario}</Td>
                <Td>{r.isActive ? <Check className="size-4 text-emerald-500" /> : <X className="size-4 text-muted" />}</Td>
                <Td><Button size="icon" variant="ghost" aria-label="Edit" onClick={() => setEdit(r)}><Pencil className="size-4" /></Button></Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      {edit && projectId && <ItemModal item={edit === 'new' ? null : edit} projectId={projectId} nextOrder={rows.length + 1} onClose={() => setEdit(null)} />}
    </Modal>
  )
}

function ItemModal({ item, projectId, nextOrder, onClose }: { item: HealthItem | null; projectId: number; nextOrder: number; onClose: () => void }) {
  const [category, setCategory] = useState<HealthCheckCategory>(item?.category ?? 'B2C')
  const [feature, setFeature] = useState(item?.feature ?? '')
  const [scenario, setScenario] = useState(item?.scenario ?? '')
  const [order, setOrder] = useState(String(item?.sortOrder ?? nextOrder))
  const [active, setActive] = useState(item?.isActive ?? true)
  const save = useAction(() => {
    const body = { projectId: item?.projectId ?? projectId, category, feature, scenario: scenario || null, sortOrder: Number(order) || 0, isActive: active }
    return item ? api.put(`/api/support/health/items/${item.id}`, body) : api.post('/api/support/health/items', body)
  }, { success: 'Checklist item saved', invalidate: [['support', 'health']], onSuccess: onClose })
  return (
    <Modal open onClose={onClose} size="sm" title={item ? 'Edit check' : 'New check'}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} disabled={!feature.trim()} onClick={() => save.mutate()}>Save</Button></>}>
      <div className="space-y-3">
        <div className="grid grid-cols-[1fr_90px] gap-3">
          <Field label="Category"><Select value={category} onChange={(e) => setCategory(e.target.value as HealthCheckCategory)}>{HEALTH_CATEGORIES.map((c) => <option key={c} value={c}>{label(c)}</option>)}</Select></Field>
          <Field label="Order"><Input type="number" value={order} onChange={(e) => setOrder(e.target.value)} /></Field>
        </div>
        <Field label="Page / feature" required error={save.error?.field('feature')}><Input value={feature} maxLength={200} onChange={(e) => setFeature(e.target.value)} /></Field>
        <Field label="Scenario"><Textarea rows={2} value={scenario} maxLength={1000} onChange={(e) => setScenario(e.target.value)} /></Field>
        <label className="flex cursor-pointer items-center gap-2 text-sm"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="size-4 accent-brand-600" />Active</label>
      </div>
    </Modal>
  )
}
