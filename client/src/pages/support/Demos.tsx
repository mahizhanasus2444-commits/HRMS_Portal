import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, CalendarClock, IndianRupee, Mail, MonitorPlay, Phone, Plus, Search, Target, Trash2, Trophy } from 'lucide-react'
import { api, qs } from '../../lib/api'
import { useAction } from '../../lib/queries'
import { DEMO_STAGES, type DemoStage, type ProductDemo } from '../../lib/types/support'
import { cn, fmtDate, isoDate, toDate } from '../../lib/utils'
import {
  Badge, Button, Card, ConfirmDialog, EmptyState, ErrorState, Field, Input, Menu, MenuItem, Modal, PageHeader, Select, Skeleton, Stat, Textarea,
  useDebounced,
} from '../../components/ui'
import { EmployeeSelect, PersonCell, ProductSelect, ProductTag } from './components'
import { demoTone, inr, label } from './helpers'

const stageGradient: Record<DemoStage, string> = {
  Scheduled: 'from-sky-400 to-blue-600', Done: 'from-fuchsia-500 to-purple-600', FollowUp: 'from-amber-400 to-orange-500', Won: 'from-emerald-400 to-teal-600', Lost: 'from-rose-500 to-pink-600',
}

export default function Demos() {
  const [params, setParams] = useSearchParams()
  const [stage, setStage] = useState<DemoStage | ''>('')
  const [search, setSearch] = useState('')
  const [product, setProduct] = useState<number | ''>('')
  const [edit, setEdit] = useState<ProductDemo | 'new' | null>(null)
  const s = useDebounced(search)
  const wantsNew = params.get('new') === '1'
  if (wantsNew && edit === null) setEdit('new')
  useEffect(() => {
    if (wantsNew) setParams((p) => { const n = new URLSearchParams(p); n.delete('new'); return n }, { replace: true })
  }, [wantsNew, setParams])

  // All demos for KPIs; filter locally (the list is small).
  const q = useQuery({ queryKey: ['support', 'demos', s, product], queryFn: () => api.get<ProductDemo[]>(`/api/support/demos${qs({ search: s || undefined, projectId: product || undefined })}`) })
  const setStageM = useAction((v: { id: number; stage: DemoStage }) => api.post(`/api/support/demos/${v.id}/stage`, { stage: v.stage }), {
    success: (_, v) => `Moved to ${label(v.stage)}`, invalidate: [['support', 'demos']],
  })
  const all = useMemo(() => q.data ?? [], [q.data])
  const rows = stage ? all.filter((d) => d.stage === stage) : all
  const [today] = useState(() => { const t = new Date(); t.setHours(0, 0, 0, 0); return t })
  const kpi = useMemo(() => {
    const won = all.filter((d) => d.stage === 'Won'), lost = all.filter((d) => d.stage === 'Lost')
    const open = all.filter((d) => d.stage !== 'Won' && d.stage !== 'Lost')
    return {
      pipeline: open.reduce((a, d) => a + (d.expectedRevenue ?? 0), 0), openCount: open.length,
      won: won.reduce((a, d) => a + (d.expectedRevenue ?? 0), 0), wonCount: won.length,
      winRate: won.length + lost.length ? Math.round((won.length / (won.length + lost.length)) * 100) : 0,
      upcoming: all.filter((d) => d.stage === 'Scheduled' && toDate(d.demoDate)! >= today).length,
    }
  }, [all, today])

  return (
    <div className="space-y-6">
      <PageHeader title="Product demos" icon={<MonitorPlay />} subtitle="Prospect demos from first call to won or lost — with expected revenue and go-live."
        actions={<Button icon={<Plus className="size-4" />} onClick={() => setEdit('new')}>New demo</Button>} />

      {q.isPending ? <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-24 rounded-2xl" />)}</div> : (
        <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
          <Stat label="Open pipeline" value={inr(kpi.pipeline)} icon={<IndianRupee />} tone="brand" hint={`${kpi.openCount} active prospects`} />
          <Stat label="Won value" value={inr(kpi.won)} icon={<Trophy />} tone="green" hint={`${kpi.wonCount} deals won`} />
          <Stat label="Win rate" value={`${kpi.winRate}%`} icon={<Target />} tone="violet" hint="Won ÷ (won + lost)" />
          <Stat label="Upcoming demos" value={kpi.upcoming} icon={<CalendarClock />} tone="blue" hint="Scheduled from today" />
        </div>
      )}

      <Card>
        <div className="flex flex-wrap items-center gap-1.5 border-b border-border px-4 pt-4 pb-3">
          {([''] as (DemoStage | '')[]).concat(DEMO_STAGES).map((st) => {
            const count = st ? all.filter((d) => d.stage === st).length : all.length
            return (
              <button key={st || 'all'} type="button" onClick={() => setStage(st)}
                className={cn('inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-all',
                  stage === st ? (st ? `bg-gradient-to-br text-white shadow-md ${stageGradient[st]}` : 'bg-brand-gradient text-white shadow-md') : 'bg-surface-2 text-muted hover:text-fg')}>
                {st ? label(st) : 'All'}<span className="rounded-full bg-black/10 px-1.5 tabular dark:bg-white/10">{count}</span>
              </button>
            )
          })}
        </div>
        <div className="grid gap-2 border-b border-border p-4 sm:grid-cols-[1.5fr_1fr]">
          <Input icon={<Search />} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search customer, contact, requirement…" />
          <ProductSelect value={product} onChange={setProduct} allLabel="All products" />
        </div>
        {q.isPending ? <div className="grid gap-3 p-4 md:grid-cols-2">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-40" />)}</div>
          : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} />
            : rows.length === 0 ? <EmptyState icon={<MonitorPlay />} title="No demos here" description="Log a demo to start tracking the pipeline." action={<Button size="sm" onClick={() => setEdit('new')}>New demo</Button>} /> : (
              <div className="grid gap-3 p-4 md:grid-cols-2 2xl:grid-cols-3">
                {rows.map((d) => (
                  <div key={d.id} className="card card-hover relative overflow-hidden p-4">
                    <span className={cn('absolute inset-y-0 left-0 w-1 bg-gradient-to-b', stageGradient[d.stage])} />
                    <div className="flex items-start justify-between gap-2">
                      <button type="button" className="min-w-0 cursor-pointer text-left" onClick={() => setEdit(d)}>
                        <div className="truncate font-display text-base font-bold">{d.customer}</div>
                        <div className="truncate text-xs text-muted">{d.contactPerson ?? 'No contact'}{d.reference ? ` · ${d.reference}` : ''}</div>
                      </button>
                      {d.canEdit ? (
                        <Menu trigger={({ onClick }) => <button type="button" onClick={onClick} className="cursor-pointer"><Badge tone={demoTone[d.stage]} dot>{label(d.stage)}</Badge></button>}>
                          {(close) => DEMO_STAGES.filter((x) => x !== d.stage).map((x) => (
                            <MenuItem key={x} icon={<ArrowRight />} onClick={() => { close(); setStageM.mutate({ id: d.id, stage: x }) }}>Move to {label(x)}</MenuItem>
                          ))}
                        </Menu>
                      ) : <Badge tone={demoTone[d.stage]} dot>{label(d.stage)}</Badge>}
                    </div>
                    {d.requirements && <p className="mt-2 line-clamp-2 text-sm text-muted">{d.requirements}</p>}
                    <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                      <div><div className="text-muted">Demo</div><div className="font-semibold">{fmtDate(d.demoDate, 'dd MMM')}</div></div>
                      <div><div className="text-muted">Revenue</div><div className="font-semibold">{inr(d.expectedRevenue)}</div></div>
                      <div><div className="text-muted">Go-live</div><div className="font-semibold">{d.expectedGoLive ? fmtDate(d.expectedGoLive, 'MMM yyyy') : '—'}</div></div>
                    </div>
                    <div className="mt-3 flex items-center justify-between gap-2 border-t border-border pt-3">
                      <PersonCell id={d.conductedById} name={d.conductedBy} sub={d.product ? <ProductTag name={d.product} color={d.productColor} /> : undefined} />
                      <div className="flex shrink-0 gap-1">
                        {d.contactPhone && <a href={`tel:${d.contactPhone}`} className="grid size-8 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-fg" aria-label="Call"><Phone className="size-4" /></a>}
                        {d.contactEmail && <a href={`mailto:${d.contactEmail}`} className="grid size-8 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-fg" aria-label="Email"><Mail className="size-4" /></a>}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
      </Card>
      {edit && <DemoModal demo={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
    </div>
  )
}

function DemoModal({ demo, onClose }: { demo: ProductDemo | null; onClose: () => void }) {
  const editable = !demo || demo.canEdit
  const [f, setF] = useState(() => ({
    customer: demo?.customer ?? '', contactPerson: demo?.contactPerson ?? '', contactPhone: demo?.contactPhone ?? '', contactEmail: demo?.contactEmail ?? '',
    projectId: (demo?.projectId ?? '') as number | '', demoDate: demo?.demoDate ?? isoDate(new Date()), conductedById: demo?.conductedById ?? null as number | null,
    attendedBy: demo?.attendedBy ?? '', requirements: demo?.requirements ?? '', expectedSegments: demo?.expectedSegments ?? '',
    expectedRevenue: demo?.expectedRevenue?.toString() ?? '', expectedGoLive: demo?.expectedGoLive ?? '', stage: (demo?.stage ?? 'Scheduled') as DemoStage,
    reference: demo?.reference ?? '', notes: demo?.notes ?? '',
  }))
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }))
  const [confirmDel, setConfirmDel] = useState(false)
  const save = useAction(() => {
    const n = (s: string) => s.trim() || null
    const body = {
      customer: f.customer, contactPerson: n(f.contactPerson), contactPhone: n(f.contactPhone), contactEmail: n(f.contactEmail), projectId: f.projectId || null,
      demoDate: f.demoDate, conductedById: f.conductedById, attendedBy: n(f.attendedBy), requirements: n(f.requirements), expectedSegments: n(f.expectedSegments),
      expectedRevenue: f.expectedRevenue ? Number(f.expectedRevenue) : null, expectedGoLive: f.expectedGoLive || null, stage: f.stage, reference: n(f.reference), notes: n(f.notes),
    }
    return demo ? api.put(`/api/support/demos/${demo.id}`, body) : api.post('/api/support/demos', body)
  }, { success: demo ? 'Demo updated' : 'Demo added', invalidate: [['support', 'demos']], onSuccess: onClose })
  const del = useAction(() => api.del(`/api/support/demos/${demo!.id}`), { success: 'Demo deleted', invalidate: [['support', 'demos']], onSuccess: onClose })
  const err = (k: string) => save.error?.field(k)
  const submit = (e: FormEvent) => { e.preventDefault(); save.mutate() }
  return (
    <Modal open onClose={onClose} size="xl" title={demo ? demo.customer : 'New product demo'}
      footer={<>
        {demo && editable && <Button variant="ghost" className="mr-auto text-rose-600" icon={<Trash2 className="size-4" />} onClick={() => setConfirmDel(true)}>Delete</Button>}
        <Button variant="secondary" onClick={onClose}>Close</Button>
        {editable && <Button type="submit" form="demo-form" loading={save.isPending} disabled={f.customer.trim().length < 2}>Save</Button>}
      </>}>
      <form id="demo-form" onSubmit={submit}>
        <fieldset disabled={!editable} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Customer" required className="sm:col-span-2" error={err('customer')}><Input value={f.customer} maxLength={200} onChange={(e) => set('customer', e.target.value)} /></Field>
            <Field label="Stage"><Select value={f.stage} onChange={(e) => set('stage', e.target.value as DemoStage)}>{DEMO_STAGES.map((s) => <option key={s} value={s}>{label(s)}</option>)}</Select></Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Contact person"><Input value={f.contactPerson} maxLength={150} onChange={(e) => set('contactPerson', e.target.value)} /></Field>
            <Field label="Phone"><Input type="tel" value={f.contactPhone} maxLength={30} onChange={(e) => set('contactPhone', e.target.value)} /></Field>
            <Field label="Email" error={err('contactEmail')}><Input type="email" value={f.contactEmail} maxLength={200} onChange={(e) => set('contactEmail', e.target.value)} /></Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Product"><ProductSelect value={f.projectId} onChange={(v) => set('projectId', v)} allLabel="—" /></Field>
            <Field label="Demo date" required><Input type="date" value={f.demoDate} onChange={(e) => set('demoDate', e.target.value)} /></Field>
            <Field label="Conducted by"><EmployeeSelect value={f.conductedById} onChange={(v) => set('conductedById', v)} placeholder="—" /></Field>
          </div>
          <Field label="Attended by (our team)"><Input value={f.attendedBy} maxLength={500} placeholder="Names" onChange={(e) => set('attendedBy', e.target.value)} /></Field>
          <Field label="Requirements"><Textarea rows={3} value={f.requirements} maxLength={4000} onChange={(e) => set('requirements', e.target.value)} /></Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Expected segments"><Input value={f.expectedSegments} maxLength={500} placeholder="B2B, B2C" onChange={(e) => set('expectedSegments', e.target.value)} /></Field>
            <Field label="Expected revenue (₹)" error={err('expectedRevenue')}><Input type="number" min={0} step={1000} value={f.expectedRevenue} onChange={(e) => set('expectedRevenue', e.target.value)} /></Field>
            <Field label="Expected go-live"><Input type="date" value={f.expectedGoLive} onChange={(e) => set('expectedGoLive', e.target.value)} /></Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Reference"><Input value={f.reference} maxLength={200} placeholder="Referral, website…" onChange={(e) => set('reference', e.target.value)} /></Field>
            <Field label="Notes" className="sm:col-span-2"><Input value={f.notes} maxLength={4000} onChange={(e) => set('notes', e.target.value)} /></Field>
          </div>
        </fieldset>
      </form>
      <ConfirmDialog open={confirmDel} onClose={() => setConfirmDel(false)} onConfirm={() => del.mutate()} loading={del.isPending} tone="danger" confirmLabel="Delete" title="Delete this demo?" />
    </Modal>
  )
}
