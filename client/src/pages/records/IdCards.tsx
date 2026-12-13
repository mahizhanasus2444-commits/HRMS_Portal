import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useQuery } from '@tanstack/react-query'
import { addYears, format } from 'date-fns'
import { CheckSquare, Contact, Droplet, IdCard, MapPin, Phone, Printer, Search, Square, Users } from 'lucide-react'
import { api, qs } from '../../lib/api'
import { useDepartments } from '../../lib/queries'
import { cn, fmtDate, initials, plural } from '../../lib/utils'
import { Button, Card, EmptyState, ErrorState, Field, Input, PageHeader, Select, Skeleton, StatusBadge } from '../../components/ui'
import type { IdCardData, IdCardPerson } from '../../lib/types/records'

/** Print stylesheet scoped to this page: only the portal'd sheet prints, 4 people (front + back) = 8 cards per A4. */
const PRINT_CSS = `
#idc-print-root { display: none; }
.idc, .idc * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
@media print {
  @page { size: A4 portrait; margin: 10mm; }
  body > *:not(#idc-print-root) { display: none !important; }
  #idc-print-root { display: block !important; }
  html, body { background: #fff !important; }
  .idc-page { display: grid; grid-template-columns: 85.6mm 85.6mm; column-gap: 8mm; row-gap: 7mm; justify-content: center; break-after: page; }
  .idc-page:last-child { break-after: auto; }
  .idc { box-shadow: none !important; break-inside: avoid; outline: 0.2mm dashed #cbd5e1; outline-offset: 1mm; }
}
`

function hash(s: string) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) } return h >>> 0 }

/** Decorative QR-like block (not a scannable code) derived deterministically from the employee code. */
function QrBlock({ seed, size = 21 }: { seed: string; size?: number }) {
  const cells = useMemo(() => {
    let h = hash(seed)
    const out: boolean[] = []
    for (let i = 0; i < size * size; i++) { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; out.push(((h >>> 0) & 3) === 0 || ((h >>> 0) & 7) === 5) }
    return out
  }, [seed, size])
  const finder = (r: number, c: number) => {
    const inBox = (r0: number, c0: number) => r >= r0 && r < r0 + 7 && c >= c0 && c < c0 + 7
    for (const [r0, c0] of [[0, 0], [0, size - 7], [size - 7, 0]]) {
      if (inBox(r0, c0)) { const rr = r - r0, cc = c - c0; return rr === 0 || rr === 6 || cc === 0 || cc === 6 || (rr >= 2 && rr <= 4 && cc >= 2 && cc <= 4) ? 1 : 0 }
    }
    return -1
  }
  return (
    <svg viewBox={`0 0 ${size} ${size}`} className="h-full w-full" shapeRendering="crispEdges" aria-hidden>
      <rect width={size} height={size} fill="#fff" />
      {cells.map((on, i) => {
        const r = Math.floor(i / size), c = i % size
        const f = finder(r, c)
        const fill = f === 1 || (f === -1 && on)
        return fill ? <rect key={i} x={c} y={r} width={1} height={1} fill="#1e1b4b" /> : null
      })}
    </svg>
  )
}

const GRADIENT = 'linear-gradient(135deg, #4f46e5 0%, #7c3aed 48%, #c026d3 100%)'

function CardFront({ p, company }: { p: IdCardPerson; company: string }) {
  return (
    <div className="idc relative overflow-hidden rounded-[3.2mm] text-white shadow-[0_18px_40px_-18px_rgb(60_30_160/0.7)]" style={{ width: '85.6mm', height: '54mm', background: GRADIENT }}>
      <span className="absolute -top-[14mm] -right-[10mm] size-[38mm] rounded-full" style={{ background: 'radial-gradient(circle, rgb(255 255 255 / 0.28), transparent 70%)' }} />
      <span className="absolute -bottom-[18mm] -left-[8mm] size-[40mm] rounded-full" style={{ background: 'radial-gradient(circle, rgb(56 189 248 / 0.35), transparent 70%)' }} />
      <span className="absolute inset-0 opacity-[0.12]" style={{ backgroundImage: 'radial-gradient(rgb(255 255 255) 0.5px, transparent 0.6px)', backgroundSize: '2.4mm 2.4mm' }} />
      <div className="relative flex h-full flex-col p-[3.6mm]">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-[1.6mm]">
            <span className="grid size-[6mm] place-items-center rounded-[1.6mm] bg-white/95 text-[8px] font-black text-indigo-700">{company.slice(0, 3).toUpperCase()}</span>
            <span className="text-[10px] leading-none font-extrabold tracking-wide">{company} <span className="font-medium opacity-80">People</span></span>
          </div>
          <span className="rounded-full bg-white/18 px-[1.8mm] py-[0.5mm] text-[6.5px] font-bold tracking-[0.18em] ring-1 ring-white/30">EMPLOYEE</span>
        </div>
        <div className="mt-[3mm] flex flex-1 items-center gap-[3.2mm]">
          <div className="grid size-[19mm] shrink-0 place-items-center rounded-full bg-white/20 p-[0.8mm] ring-2 ring-white/70">
            <div className="grid size-full place-items-center rounded-full text-[20px] font-black tracking-tight text-indigo-700" style={{ background: 'linear-gradient(160deg, #ffffff, #e0e7ff)' }}>{initials(p.name)}</div>
          </div>
          <div className="min-w-0">
            <div className="truncate text-[13.5px] leading-tight font-extrabold">{p.name}</div>
            <div className="truncate text-[8.5px] font-medium opacity-90">{p.designation}</div>
            <div className="mt-[1.8mm] grid grid-cols-[auto_1fr] gap-x-[2mm] gap-y-[0.6mm] text-[7.5px]">
              <span className="opacity-70">ID</span><span className="font-bold tracking-wide">{p.employeeCode}</span>
              <span className="opacity-70">Dept</span><span className="truncate font-semibold">{p.department}</span>
            </div>
          </div>
        </div>
        <div className="flex items-end justify-between">
          <span className="inline-flex items-center gap-[1mm] rounded-full bg-white px-[2mm] py-[0.6mm] text-[7.5px] font-extrabold text-rose-600">
            <Droplet className="size-[2.6mm] fill-rose-500 text-rose-500" />{p.bloodGroup ?? '—'}
          </span>
          <span className="text-[6.5px] opacity-80">Since {fmtDate(p.dateOfJoining, 'MMM yyyy')}</span>
        </div>
      </div>
    </div>
  )
}

function CardBack({ p, company, issued }: { p: IdCardPerson; company: string; issued: Date }) {
  return (
    <div className="idc relative overflow-hidden rounded-[3.2mm] bg-white text-slate-800 shadow-[0_18px_40px_-18px_rgb(60_30_160/0.5)] ring-1 ring-slate-200" style={{ width: '85.6mm', height: '54mm' }}>
      <div className="h-[2.2mm]" style={{ background: GRADIENT }} />
      <div className="flex h-[calc(100%-2.2mm)] gap-[3mm] p-[3.2mm]">
        <div className="flex min-w-0 flex-1 flex-col gap-[1.6mm] text-[7.2px] leading-snug">
          <div>
            <div className="text-[6px] font-bold tracking-[0.14em] text-indigo-600">IN CASE OF EMERGENCY</div>
            <div className="truncate font-bold">{p.emergencyContactName ?? 'Not provided'}</div>
            <div className="flex items-center gap-[0.8mm] text-slate-600"><Phone className="size-[2.4mm]" />{p.emergencyContactPhone ?? '—'}</div>
          </div>
          <div>
            <div className="text-[6px] font-bold tracking-[0.14em] text-indigo-600">ADDRESS</div>
            <div className="line-clamp-2 text-slate-600">{p.address ?? '—'}</div>
          </div>
          <div className="mt-auto rounded-[1.4mm] bg-slate-50 px-[1.8mm] py-[1.2mm] ring-1 ring-slate-200">
            <div className="text-[6px] font-bold tracking-[0.14em] text-slate-500">IF FOUND, PLEASE RETURN TO</div>
            <div className="truncate font-semibold">{company} HR · {p.workLocation ?? 'Head office'}</div>
          </div>
        </div>
        <div className="flex w-[19mm] shrink-0 flex-col items-center justify-between">
          <div className="size-[18mm] rounded-[1mm] bg-white p-[0.8mm] ring-1 ring-slate-200"><QrBlock seed={p.employeeCode} /></div>
          <div className="w-full space-y-[0.4mm] text-[6px] text-slate-500">
            <div className="flex justify-between"><span>Issued</span><span className="font-semibold text-slate-700">{format(issued, 'dd/MM/yy')}</span></div>
            <div className="flex justify-between"><span>Valid till</span><span className="font-semibold text-slate-700">{format(addYears(issued, 3), 'dd/MM/yy')}</span></div>
          </div>
          <div className="w-full border-t border-slate-300 pt-[0.5mm] text-center text-[5.5px] text-slate-400">Authorised signatory</div>
        </div>
      </div>
    </div>
  )
}

/** /documents/id-cards — select employees and print premium ID cards (HR). */
export default function IdCards() {
  const depts = useDepartments()
  const [departmentId, setDepartmentId] = useState('')
  const [joinedAfter, setJoinedAfter] = useState('')
  const [status, setStatus] = useState('')
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [issued] = useState(() => new Date())
  const q = useQuery({
    queryKey: ['records', 'id-cards', departmentId, joinedAfter, status],
    queryFn: () => api.get<IdCardData>(`/api/documents/id-cards${qs({ departmentId, joinedAfter, status })}`),
  })
  const list = useMemo(() => {
    const s = search.trim().toLowerCase()
    return (q.data?.items ?? []).filter((p) => !s || `${p.name} ${p.employeeCode} ${p.designation}`.toLowerCase().includes(s))
  }, [q.data, search])
  const chosen = (q.data?.items ?? []).filter((p) => selected.has(p.id))
  const company = q.data?.company ?? 'STS'
  const toggle = (id: number) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const allSelected = list.length > 0 && list.every((p) => selected.has(p.id))
  const pages: IdCardPerson[][] = []
  for (let i = 0; i < chosen.length; i += 4) pages.push(chosen.slice(i, i + 4))

  return (
    <div className="space-y-6">
      <style>{PRINT_CSS}</style>
      <PageHeader icon={<IdCard />} title="ID cards" subtitle="Select employees, preview both sides and print on A4 (8 cards per sheet)."
        actions={<Button icon={<Printer className="size-4" />} disabled={chosen.length === 0} onClick={() => window.print()}>Print {chosen.length ? plural(chosen.length, 'card set') : ''}</Button>} />

      <div className="grid gap-6 xl:grid-cols-[360px_minmax(0,1fr)]">
        <Card className="flex flex-col p-4 xl:max-h-[calc(100vh-12rem)]">
          <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-1">
            <Field label="Department">
              <Select value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
                <option value="">All departments</option>
                {depts.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </Select>
            </Field>
            <div className="grid grid-cols-2 gap-3 sm:col-span-2 xl:col-span-1">
              <Field label="Joined after"><Input type="date" value={joinedAfter} onChange={(e) => setJoinedAfter(e.target.value)} /></Field>
              <Field label="Status">
                <Select value={status} onChange={(e) => setStatus(e.target.value)}>
                  <option value="">Any</option><option value="Probation">Probation</option><option value="Active">Active</option><option value="OnNotice">On notice</option>
                </Select>
              </Field>
            </div>
          </div>
          <div className="mt-3"><Input icon={<Search />} placeholder="Search name or code" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
          <div className="mt-3 flex items-center justify-between text-xs text-muted">
            <button type="button" className="inline-flex cursor-pointer items-center gap-1.5 font-semibold text-brand-600 hover:underline"
              onClick={() => setSelected((s) => { const n = new Set(s); list.forEach((p) => (allSelected ? n.delete(p.id) : n.add(p.id))); return n })}>
              {allSelected ? <CheckSquare className="size-4" /> : <Square className="size-4" />}{allSelected ? 'Clear' : 'Select'} all {list.length}
            </button>
            <span>{selected.size} selected</span>
          </div>
          <div className="mt-2 -mx-1 min-h-0 flex-1 space-y-1 overflow-y-auto px-1">
            {q.isLoading ? [0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-12" />)
              : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} />
              : list.length === 0 ? <EmptyState icon={<Users />} title="No employees match" className="py-8" />
              : list.map((p) => (
                <label key={p.id} className={cn('flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 transition-colors',
                  selected.has(p.id) ? 'border-brand-300 bg-brand-50/70 dark:border-brand-500/40 dark:bg-brand-500/10' : 'border-transparent hover:bg-surface-2')}>
                  <input type="checkbox" className="size-4 accent-brand-600" checked={selected.has(p.id)} onChange={() => toggle(p.id)} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold">{p.name}</div>
                    <div className="truncate text-xs text-muted">{p.employeeCode} · {p.department} · joined {fmtDate(p.dateOfJoining, 'dd MMM yy')}</div>
                  </div>
                  {p.status !== 'Active' && <StatusBadge status={p.status} />}
                </label>
              ))}
          </div>
        </Card>

        <Card className="p-5">
          {chosen.length === 0 ? (
            <EmptyState icon={<Contact />} title="Pick employees to preview their cards" description="Use the filters to find new joiners, then select them to print."
              action={list.length > 0 && <Button size="sm" variant="secondary" onClick={() => setSelected(new Set(list.slice(0, 8).map((p) => p.id)))}>Select first {Math.min(8, list.length)}</Button>} />
          ) : (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center gap-3 text-sm text-muted">
                <MapPin className="size-4" />Front and back are printed side by side so each pair folds or laminates together. Use “Actual size” in the print dialog.
              </div>
              {chosen.map((p) => (
                <div key={p.id} className="flex flex-wrap items-center gap-5">
                  <CardFront p={p} company={company} />
                  <CardBack p={p} company={company} issued={issued} />
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {createPortal(
        <div id="idc-print-root">
          {pages.map((pg, i) => (
            <div key={i} className="idc-page">
              {pg.map((p) => [<CardFront key={`f${p.id}`} p={p} company={company} />, <CardBack key={`b${p.id}`} p={p} company={company} issued={issued} />])}
            </div>
          ))}
        </div>,
        document.body,
      )}
    </div>
  )
}
