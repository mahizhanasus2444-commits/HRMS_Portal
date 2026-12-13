import { useMemo, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Building2, CalendarHeart, Check, ExternalLink, Eye, Moon, Palette as PaletteIcon, Pencil, Plus, Search, Sparkles, Star, Sun, SunMoon, Trash2, Users } from 'lucide-react'
import {
  Badge, Button, Card, ConfirmDialog, Drawer, EmptyState, ErrorState, Field, Input, Modal, PageHeader, Select, Skeleton, Tabs, Textarea, useDebounced,
} from '../../components/ui'
import { FestivalArt, FestiveLayer } from '../../components/Festive'
import { FestiveScene, TopDecor } from '../../components/FestiveDecor'
import { api } from '../../lib/api'
import { useAction, useEmployeeLookup } from '../../lib/queries'
import { FESTIVALS, PRESETS, useBrand, type FestivalKey } from '../../lib/theme'
import { cn, fmtDate } from '../../lib/utils'

type LoginStyle = 'Aurora' | 'Spotlight' | 'Editorial'
type Mode = 'Light' | 'Dark' | 'System'
interface CompanyRow {
  id: number; code: string; name: string; shortName: string | null; tagline: string | null; website: string | null; palette: string
  brandColor: string; deepColor: string; glowColor: string; accentColor: string; loginStyle: LoginStyle; defaultMode: Mode
  festivalThemes: boolean; isDefault: boolean; isActive: boolean; employees: number
}
interface FestivalRow { id: number; name: string; themeKey: FestivalKey; startDate: string; endDate: string; greeting: string | null; companyId: number | null; company: string | null; isActive: boolean }

type Tab = 'companies' | 'festivals' | 'gallery'
const gradient = (c: { deepColor: string; brandColor: string; glowColor: string }) => `linear-gradient(135deg, ${c.deepColor} 0%, ${c.brandColor} 55%, ${c.glowColor} 110%)`
const YEAR0 = new Date().getFullYear()
const TODAY_ISO = new Date().toISOString().slice(0, 10)
const mono = (n: string) => n.replace(/[^A-Za-z0-9 ]/g, '').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || 'S'

export default function Branding() {
  const [tab, setTab] = useState<Tab>('companies')
  return (
    <div className="space-y-6">
      <PageHeader title="Branding & themes" icon={<PaletteIcon />}
        subtitle="Each company gets its own name, colours and login page. Festival themes switch on automatically during each festival." />
      <Card>
        <div className="px-3 pt-2">
          <Tabs value={tab} onChange={setTab} tabs={[{ value: 'companies', label: 'Companies' }, { value: 'festivals', label: 'Festival calendar' }, { value: 'gallery', label: 'Theme gallery' }]} />
        </div>
        <div className="p-4 sm:p-5">
          {tab === 'companies' && <Companies />}
          {tab === 'festivals' && <Festivals />}
          {tab === 'gallery' && <Gallery />}
        </div>
      </Card>
    </div>
  )
}

// ================================================================ companies
function Companies() {
  const q = useQuery({ queryKey: ['branding', 'companies'], queryFn: () => api.get<CompanyRow[]>('/api/branding/companies') })
  const [edit, setEdit] = useState<CompanyRow | 'new' | null>(null)
  const [assign, setAssign] = useState<CompanyRow | null>(null)
  const [del, setDel] = useState<CompanyRow | null>(null)
  const remove = useAction((id: number) => api.del(`/api/branding/companies/${id}`), { success: 'Company deleted', invalidate: [['branding']] })

  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  if (!q.data) return <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-72 rounded-3xl" />)}</div>
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted">Share a company's own login link, for example <code className="rounded bg-surface-2 px-1.5 py-0.5 text-xs">/login/{q.data[0]?.code ?? 'code'}</code>. People see their company's brand after they sign in.</p>
        <Button icon={<Plus className="size-4" />} onClick={() => setEdit('new')}>Add company</Button>
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {q.data.map((c) => (
          <div key={c.id} className="card card-hover overflow-hidden">
            <div className="relative h-36 overflow-hidden p-5 text-white" style={{ backgroundImage: gradient(c) }}>
              <div className="absolute inset-0 bg-grid opacity-40" />
              <div aria-hidden className="absolute -right-4 -bottom-10 font-display text-[9rem] leading-none font-extrabold text-white/10">{mono(c.shortName ?? c.name)}</div>
              <div className="relative flex items-start justify-between">
                <div className="grid size-12 place-items-center rounded-2xl bg-white/15 font-display text-lg font-extrabold ring-1 ring-white/30 backdrop-blur" style={{ boxShadow: `0 0 0 1px ${c.accentColor}66` }}>{mono(c.shortName ?? c.name)}</div>
                <div className="flex gap-1.5">
                  {c.isDefault && <span className="rounded-full bg-white/20 px-2 py-0.5 text-[11px] font-semibold ring-1 ring-white/30"><Star className="mr-1 inline size-3" />Default</span>}
                  {!c.isActive && <span className="rounded-full bg-black/30 px-2 py-0.5 text-[11px] font-semibold">Inactive</span>}
                </div>
              </div>
              <div className="relative mt-3 font-display text-xl font-extrabold">{c.name}</div>
              <div className="relative truncate text-xs text-white/75">{c.tagline ?? '—'}</div>
            </div>
            <div className="space-y-3 p-4">
              <div className="flex items-center gap-1.5">
                {[c.deepColor, c.brandColor, c.glowColor, c.accentColor].map((x) => <span key={x} title={x} className="size-6 rounded-full ring-2 ring-surface" style={{ background: x }} />)}
                <span className="ml-2 text-xs text-muted capitalize">{PRESETS[c.palette]?.label ?? 'Custom colours'}</span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-center text-xs">
                <div className="rounded-xl bg-surface-2/70 p-2"><div className="font-semibold">{c.loginStyle}</div><div className="text-muted">Login style</div></div>
                <div className="rounded-xl bg-surface-2/70 p-2"><div className="font-semibold">{c.defaultMode}</div><div className="text-muted">Mode</div></div>
                <div className="rounded-xl bg-surface-2/70 p-2"><div className="font-semibold tabular">{c.employees}</div><div className="text-muted">People</div></div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Badge tone={c.festivalThemes ? 'green' : 'gray'} dot>{c.festivalThemes ? 'Festival themes on' : 'Festival themes off'}</Badge>
                <Badge tone="gray">/login/{c.code}</Badge>
              </div>
              <div className="flex flex-wrap gap-1.5 border-t border-border pt-3">
                <Button size="sm" variant="secondary" icon={<Pencil className="size-3.5" />} onClick={() => setEdit(c)}>Edit</Button>
                <Button size="sm" variant="ghost" icon={<Users className="size-3.5" />} onClick={() => setAssign(c)}>Assign people</Button>
                <a href={`/login/${c.code}?preview=1`} target="_blank" rel="noreferrer"><Button size="sm" variant="ghost" icon={<ExternalLink className="size-3.5" />}>Login page</Button></a>
                {!c.isDefault && <Button size="sm" variant="ghost" className="ml-auto text-rose-600" icon={<Trash2 className="size-3.5" />} onClick={() => setDel(c)} aria-label="Delete" />}
              </div>
            </div>
          </div>
        ))}
      </div>
      {edit && <CompanyEditor company={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
      {assign && <AssignPeople company={assign} onClose={() => setAssign(null)} />}
      <ConfirmDialog open={!!del} onClose={() => setDel(null)} tone="danger" title={`Delete ${del?.name}?`} loading={remove.isPending}
        description="Its festival entries are removed too. Companies that still have people can't be deleted: move them first, or deactivate the company."
        confirmLabel="Delete" onConfirm={() => del && remove.mutate(del.id, { onSuccess: () => setDel(null) })} />
    </>
  )
}

function CompanyEditor({ company, onClose }: { company: CompanyRow | null; onClose: () => void }) {
  const [f, setF] = useState(() => company ?? {
    id: 0, code: '', name: '', shortName: '', tagline: '', website: '', palette: 'burgundy', brandColor: PRESETS.burgundy.brand, deepColor: PRESETS.burgundy.deep,
    glowColor: PRESETS.burgundy.glow, accentColor: PRESETS.burgundy.accent, loginStyle: 'Aurora' as LoginStyle, defaultMode: 'System' as Mode,
    festivalThemes: true, isDefault: false, isActive: true, employees: 0,
  })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const set = <K extends keyof CompanyRow>(k: K, v: CompanyRow[K]) => setF((x) => ({ ...x, [k]: v }))
  const save = useAction(() => company ? api.put(`/api/branding/companies/${company.id}`, f) : api.post('/api/branding/companies', f), {
    success: company ? 'Company updated' : 'Company added', invalidate: [['branding']], onSuccess: onClose,
  })
  const submit = () => {
    const e: Record<string, string> = {}
    if (!f.name.trim()) e.name = 'Company name is required.'
    if (!/^[a-z0-9][a-z0-9-]{1,38}$/.test(f.code.trim())) e.code = 'Use 2–39 lowercase letters, digits or dashes.'
    setErrors(e)
    if (!Object.keys(e).length) save.mutate()
  }
  const pickPreset = (k: string) => { const p = PRESETS[k]; setF((x) => ({ ...x, palette: k, brandColor: p.brand, deepColor: p.deep, glowColor: p.glow, accentColor: p.accent })) }
  const color = (k: 'brandColor' | 'deepColor' | 'glowColor' | 'accentColor', label: string) => (
    <label className="flex items-center gap-2 rounded-xl border border-border bg-surface px-2.5 py-2 text-xs">
      <input type="color" value={f[k]} onChange={(e) => setF((x) => ({ ...x, [k]: e.target.value, palette: 'custom' }))} className="size-7 cursor-pointer rounded-lg border-0 bg-transparent p-0" />
      <span className="leading-tight"><span className="block font-semibold">{label}</span><span className="font-mono text-muted uppercase">{f[k]}</span></span>
    </label>
  )
  return (
    <Drawer open onClose={onClose} width="max-w-3xl" title={company ? `Edit ${company.name}` : 'Add company'} description="Name, colours and the look of the login page."
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={save.isPending} onClick={submit} icon={<Check className="size-4" />}>Save company</Button></>}>
      <div className="grid gap-6 lg:grid-cols-[1fr_260px]">
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Company name" required error={errors.name}><Input value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="Acme Technologies" /></Field>
            <Field label="Login code" required error={errors.code} hint={`Login link: /login/${f.code || 'code'}`}>
              <Input value={f.code} onChange={(e) => set('code', e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))} placeholder="acme" />
            </Field>
            <Field label="Short name (sidebar)"><Input value={f.shortName ?? ''} maxLength={24} onChange={(e) => set('shortName', e.target.value)} placeholder="Acme" /></Field>
            <Field label="Website"><Input value={f.website ?? ''} onChange={(e) => set('website', e.target.value)} placeholder="https://" /></Field>
          </div>
          <Field label="Tagline (shown on the login page)"><Textarea rows={2} value={f.tagline ?? ''} onChange={(e) => set('tagline', e.target.value)} /></Field>

          <div>
            <div className="mb-2 text-xs font-medium text-muted">Colour palette</div>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
              {Object.entries(PRESETS).map(([k, p]) => (
                <button key={k} type="button" onClick={() => pickPreset(k)}
                  className={cn('group cursor-pointer rounded-2xl border p-1.5 text-left transition', f.palette === k ? 'border-brand-500 ring-2 ring-brand-500/30' : 'border-border hover:border-brand-300')}>
                  <span className="block h-10 rounded-xl" style={{ backgroundImage: `linear-gradient(135deg, ${p.deep}, ${p.brand} 55%, ${p.glow})`, boxShadow: `inset 0 -3px 0 ${p.accent}` }} />
                  <span className="mt-1 block truncate px-0.5 text-[11px] font-semibold">{p.label}</span>
                </button>
              ))}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {color('brandColor', 'Brand')}{color('deepColor', 'Deep')}{color('glowColor', 'Glow')}{color('accentColor', 'Accent')}
            </div>
          </div>

          <div>
            <div className="mb-2 text-xs font-medium text-muted">Login page style</div>
            <div className="grid gap-2 sm:grid-cols-3">
              {(['Aurora', 'Spotlight', 'Editorial'] as LoginStyle[]).map((s) => (
                <button key={s} type="button" onClick={() => set('loginStyle', s)}
                  className={cn('cursor-pointer rounded-2xl border p-2 text-left transition', f.loginStyle === s ? 'border-brand-500 ring-2 ring-brand-500/30' : 'border-border hover:border-brand-300')}>
                  <LoginThumb style={s} c={f} />
                  <div className="mt-1.5 px-0.5 text-xs font-semibold">{s}</div>
                  <div className="px-0.5 text-[11px] text-muted">{{ Aurora: 'Showcase + form card', Spotlight: 'Immersive, centred', Editorial: 'Bold typography' }[s]}</div>
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Default light / dark mode">
              <div className="flex gap-1.5">
                {([['Light', <Sun key="l" />], ['Dark', <Moon key="d" />], ['System', <SunMoon key="s" />]] as [Mode, ReactNode][]).map(([m, i]) => (
                  <button key={m} type="button" onClick={() => set('defaultMode', m)}
                    className={cn('flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border py-2 text-xs font-semibold [&>svg]:size-3.5', f.defaultMode === m ? 'border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-200' : 'border-border')}>{i}{m}</button>
                ))}
              </div>
            </Field>
            <div className="space-y-2 pt-5">
              <Check2 checked={f.festivalThemes} onChange={(v) => set('festivalThemes', v)} label="Festival themes" hint="Switch to festival looks automatically" />
              <Check2 checked={f.isDefault} onChange={(v) => set('isDefault', v)} label="Default company" hint="Used when no company is chosen" />
              {!f.isDefault && <Check2 checked={f.isActive} onChange={(v) => set('isActive', v)} label="Active" hint="Shown in the login company list" />}
            </div>
          </div>
        </div>

        {/* Live preview */}
        <div className="space-y-3 lg:sticky lg:top-0 lg:self-start">
          <div className="text-xs font-medium text-muted">Live preview</div>
          <div className="overflow-hidden rounded-3xl border border-border shadow-lg">
            <div className="relative h-40 p-4 text-white" style={{ backgroundImage: gradient(f) }}>
              <div className="absolute inset-0 bg-grid opacity-40" />
              <div className="relative flex items-center gap-2">
                <span className="grid size-9 place-items-center rounded-xl bg-white/15 font-display text-sm font-extrabold ring-1 ring-white/30">{mono(f.shortName || f.name || 'Co')}</span>
                <span className="font-display text-sm font-bold">{f.shortName || f.name || 'Company'} <span style={{ color: f.accentColor }}>People</span></span>
              </div>
              <div className="relative mt-6 font-display text-lg leading-tight font-extrabold">{f.tagline || 'Your people, beautifully organised.'}</div>
            </div>
            <div className="space-y-2 bg-surface p-4">
              <div className="h-8 rounded-lg border border-border bg-surface-2" />
              <div className="h-8 rounded-lg border border-border bg-surface-2" />
              <div className="grid h-9 place-items-center rounded-lg text-xs font-semibold text-white" style={{ backgroundImage: `linear-gradient(135deg, ${f.deepColor}, ${f.brandColor}, ${f.glowColor})` }}>Sign in</div>
            </div>
          </div>
          <div className="rounded-2xl border border-border p-3">
            <div className="mb-2 text-[11px] font-semibold tracking-wider text-muted uppercase">Buttons & badges</div>
            <div className="flex flex-wrap gap-2">
              <span className="rounded-lg px-3 py-1.5 text-xs font-semibold text-white" style={{ background: f.brandColor }}>Approve</span>
              <span className="rounded-lg border px-3 py-1.5 text-xs font-semibold" style={{ borderColor: f.brandColor, color: f.brandColor }}>Details</span>
              <span className="rounded-full px-2 py-1 text-[11px] font-semibold" style={{ background: `${f.accentColor}33`, color: f.accentColor }}>Premium</span>
            </div>
          </div>
        </div>
      </div>
    </Drawer>
  )
}

function Check2({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-2.5">
      <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)}
        className={cn('relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition', checked ? 'bg-brand-500' : 'bg-border')}>
        <span className={cn('absolute top-0.5 size-4 rounded-full bg-white shadow transition-all', checked ? 'left-4.5' : 'left-0.5')} />
      </button>
      <span className="leading-tight"><span className="block text-sm font-medium">{label}</span>{hint && <span className="text-xs text-muted">{hint}</span>}</span>
    </label>
  )
}

function LoginThumb({ style, c }: { style: LoginStyle; c: { deepColor: string; brandColor: string; glowColor: string } }) {
  const g = gradient(c)
  if (style === 'Spotlight') return (
    <div className="grid h-20 place-items-center rounded-xl" style={{ backgroundImage: g }}>
      <div className="h-12 w-16 rounded-lg bg-black/40 p-1.5 ring-1 ring-white/30"><div className="h-1.5 rounded bg-white/50" /><div className="mt-1 h-1.5 rounded bg-white/30" /><div className="mt-1.5 h-2 rounded bg-white/70" /></div>
    </div>
  )
  if (style === 'Editorial') return (
    <div className="flex h-20 gap-1 rounded-xl bg-surface-2 p-1">
      <div className="flex-1 p-1.5"><div className="h-2.5 w-3/4 rounded bg-fg/70" /><div className="mt-1 h-2.5 w-1/2 rounded" style={{ background: c.brandColor }} /><div className="mt-2 h-1.5 rounded bg-border" /><div className="mt-1 h-1.5 rounded bg-border" /></div>
      <div className="w-[48%] rounded-lg" style={{ backgroundImage: g }} />
    </div>
  )
  return (
    <div className="flex h-20 gap-1 rounded-xl bg-surface-2 p-1">
      <div className="w-[55%] rounded-lg" style={{ backgroundImage: g }} />
      <div className="grid flex-1 place-items-center"><div className="w-full rounded-md bg-surface p-1 shadow-sm"><div className="h-1.5 rounded bg-border" /><div className="mt-1 h-1.5 rounded bg-border" /><div className="mt-1 h-2 rounded" style={{ background: c.brandColor }} /></div></div>
    </div>
  )
}

function AssignPeople({ company, onClose }: { company: CompanyRow; onClose: () => void }) {
  const people = useEmployeeLookup()
  const [search, setSearch] = useState('')
  const [picked, setPicked] = useState<number[]>([])
  const q = useDebounced(search).toLowerCase()
  const rows = useMemo(() => (people.data ?? []).filter((p) => !q || `${p.name} ${p.employeeCode} ${p.department}`.toLowerCase().includes(q)), [people.data, q])
  const save = useAction(() => api.post<{ updated: number }>(`/api/branding/companies/${company.id}/employees`, { employeeIds: picked }), {
    success: (r) => `${r.updated} people moved to ${company.name}`, invalidate: [['branding']], onSuccess: onClose,
  })
  return (
    <Modal open onClose={onClose} title={`Assign people to ${company.name}`} description="They will see this company's branding the next time they sign in." size="lg"
      footer={<><span className="mr-auto text-xs text-muted">{picked.length} selected</span><Button variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={!picked.length} loading={save.isPending} onClick={() => save.mutate()}>Assign</Button></>}>
      <Input icon={<Search />} placeholder="Search people…" value={search} onChange={(e) => setSearch(e.target.value)} />
      <div className="mt-3 max-h-80 divide-y divide-border overflow-y-auto rounded-xl border border-border">
        {!people.data ? <div className="p-3"><Skeleton className="h-10" /></div> : rows.length === 0 ? <EmptyState icon={<Users />} title="Nobody matches" /> : rows.map((p) => (
          <label key={p.id} className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-surface-2">
            <input type="checkbox" className="size-4 accent-[var(--brand)]" checked={picked.includes(p.id)} onChange={(e) => setPicked((x) => e.target.checked ? [...x, p.id] : x.filter((i) => i !== p.id))} />
            <span className="min-w-0 flex-1 leading-tight"><span className="block truncate text-sm font-medium">{p.name}</span><span className="text-xs text-muted">{p.employeeCode} · {p.department}</span></span>
          </label>
        ))}
      </div>
    </Modal>
  )
}

// ================================================================ festivals
function Festivals() {
  const { setPreview } = useBrand()
  const year0 = YEAR0
  const [year, setYear] = useState(year0)
  const q = useQuery({ queryKey: ['branding', 'festivals', year], queryFn: () => api.get<FestivalRow[]>(`/api/branding/festivals?year=${year}`) })
  const companies = useQuery({ queryKey: ['branding', 'companies'], queryFn: () => api.get<CompanyRow[]>('/api/branding/companies') })
  const [edit, setEdit] = useState<FestivalRow | 'new' | null>(null)
  const [del, setDel] = useState<FestivalRow | null>(null)
  const remove = useAction((id: number) => api.del(`/api/branding/festivals/${id}`), { success: 'Festival removed', invalidate: [['branding']] })
  const today = TODAY_ISO

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Select value={String(year)} onChange={(e) => setYear(Number(e.target.value))} className="w-28">
          {[year0 - 1, year0, year0 + 1].map((y) => <option key={y}>{y}</option>)}
        </Select>
        <p className="text-sm text-muted">Lunar festival dates move each year: check them here once a year.</p>
        <Button className="ml-auto" icon={<Plus className="size-4" />} onClick={() => setEdit('new')}>Add festival</Button>
      </div>
      {q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data ? <div className="space-y-2">{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-20 rounded-2xl" />)}</div>
        : q.data.length === 0 ? <EmptyState icon={<CalendarHeart />} title={`No festivals for ${year}`} description="Add festivals so the portal can dress up for them." action={<Button onClick={() => setEdit('new')}>Add festival</Button>} /> : (
          <div className="grid gap-3 lg:grid-cols-2">
            {q.data.map((f) => {
              const t = FESTIVALS[f.themeKey]
              const live = f.isActive && f.startDate <= today && f.endDate >= today
              const past = f.endDate < today
              return (
                <div key={f.id} className={cn('card flex items-stretch overflow-hidden', past && 'opacity-60')}>
                  <div className="relative grid w-24 shrink-0 place-items-center overflow-hidden text-3xl" style={{ backgroundImage: `linear-gradient(140deg, ${t.banner.join(', ')})` }}>
                    <FestiveLayer theme={t} density={0.25} />
                    <span className="relative drop-shadow">{t.emoji}</span>
                  </div>
                  <div className="min-w-0 flex-1 p-3.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-display font-bold">{f.name}</span>
                      {live && <Badge tone="green" dot>Live now</Badge>}
                      {!f.isActive && <Badge tone="gray">Off</Badge>}
                      <Badge tone="gray">{f.company ?? 'All companies'}</Badge>
                    </div>
                    <div className="mt-0.5 text-xs text-muted">{fmtDate(f.startDate, 'EEE, dd MMM')} – {fmtDate(f.endDate, 'EEE, dd MMM yyyy')} · {t.label} theme</div>
                    {f.greeting && <div className="mt-1 line-clamp-1 text-sm text-muted">{f.greeting}</div>}
                  </div>
                  <div className="flex flex-col justify-center gap-1 pr-2">
                    <Button size="icon" variant="ghost" title="Preview theme" aria-label="Preview theme" onClick={() => setPreview(f.themeKey)}><Eye className="size-4" /></Button>
                    <Button size="icon" variant="ghost" title="Edit" aria-label="Edit" onClick={() => setEdit(f)}><Pencil className="size-4" /></Button>
                    <Button size="icon" variant="ghost" title="Delete" aria-label="Delete" onClick={() => setDel(f)}><Trash2 className="size-4 text-rose-500" /></Button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      {edit && <FestivalEditor festival={edit === 'new' ? null : edit} companies={companies.data ?? []} onClose={() => setEdit(null)} />}
      <ConfirmDialog open={!!del} onClose={() => setDel(null)} tone="danger" title={`Remove ${del?.name}?`} loading={remove.isPending}
        description="The portal won't switch to this theme for these dates." confirmLabel="Remove" onConfirm={() => del && remove.mutate(del.id, { onSuccess: () => setDel(null) })} />
    </>
  )
}

function FestivalEditor({ festival, companies, onClose }: { festival: FestivalRow | null; companies: CompanyRow[]; onClose: () => void }) {
  const [f, setF] = useState(() => festival ?? { id: 0, name: '', themeKey: 'diwali' as FestivalKey, startDate: '', endDate: '', greeting: '', companyId: null, company: null, isActive: true })
  const [err, setErr] = useState<Record<string, string>>({})
  const save = useAction(() => festival ? api.put(`/api/branding/festivals/${festival.id}`, f) : api.post('/api/branding/festivals', f), {
    success: festival ? 'Festival updated' : 'Festival added', invalidate: [['branding']], onSuccess: onClose,
  })
  const submit = () => {
    const e: Record<string, string> = {}
    if (!f.name.trim()) e.name = 'Name is required.'
    if (!f.startDate) e.startDate = 'Pick a start date.'
    if (!f.endDate || f.endDate < f.startDate) e.endDate = 'End must be on or after the start.'
    setErr(e)
    if (!Object.keys(e).length) save.mutate()
  }
  return (
    <Modal open onClose={onClose} size="lg" title={festival ? `Edit ${festival.name}` : 'Add festival'} description="The portal switches to the chosen theme between these dates."
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={save.isPending} onClick={submit}>Save</Button></>}>
      <div className="space-y-4">
        <div>
          <div className="mb-2 text-xs font-medium text-muted">Theme</div>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {(Object.keys(FESTIVALS) as FestivalKey[]).map((k) => {
              const t = FESTIVALS[k]
              return (
                <button key={k} type="button" onClick={() => setF((x) => ({ ...x, themeKey: k, name: x.name || t.label }))}
                  className={cn('cursor-pointer overflow-hidden rounded-xl border text-left transition', f.themeKey === k ? 'border-brand-500 ring-2 ring-brand-500/30' : 'border-border hover:border-brand-300')}>
                  <span className="grid h-10 place-items-center text-lg" style={{ backgroundImage: `linear-gradient(120deg, ${t.banner.join(', ')})` }}>{t.emoji}</span>
                  <span className="block truncate px-2 py-1 text-[11px] font-semibold">{t.label}</span>
                </button>
              )
            })}
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Name" required error={err.name} className="sm:col-span-3"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="From" required error={err.startDate}><Input type="date" value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} /></Field>
          <Field label="To" required error={err.endDate}><Input type="date" value={f.endDate} onChange={(e) => setF({ ...f, endDate: e.target.value })} /></Field>
          <Field label="Company">
            <Select value={f.companyId ?? ''} onChange={(e) => setF({ ...f, companyId: e.target.value ? Number(e.target.value) : null })}>
              <option value="">All companies</option>{companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
        </div>
        <Field label="Greeting" hint="Shown on the dashboard banner and the login page"><Textarea rows={2} maxLength={200} value={f.greeting ?? ''} onChange={(e) => setF({ ...f, greeting: e.target.value })} /></Field>
        <Check2 checked={f.isActive} onChange={(v) => setF({ ...f, isActive: v })} label="Active" hint="Turn off to skip this festival without deleting it" />
      </div>
    </Modal>
  )
}

// ================================================================ gallery
function Gallery() {
  const { setPreview, preview } = useBrand()
  return (
    <>
      <p className="mb-4 text-sm text-muted">Click <b>Preview</b> to try a theme across the whole portal for this browser tab. End it from the dashboard banner or here.</p>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {(Object.keys(FESTIVALS) as FestivalKey[]).map((k) => {
          const t = FESTIVALS[k]
          return (
            <div key={k} className="card overflow-hidden">
              <div className="relative h-44 overflow-hidden text-white" style={{ backgroundImage: `linear-gradient(130deg, ${t.banner.join(', ')})` }}>
                <FestiveScene themeKey={k} className="absolute inset-0" compact />
                <TopDecor themeKey={k} />
                <FestiveLayer theme={t} density={0.5} />
                <FestivalArt themeKey={k} className="absolute right-3 bottom-2 h-28 w-40" />
                <div className="relative p-4 pt-7">
                  <div className="text-[11px] font-semibold tracking-wider text-white/75 uppercase">{t.tagline}</div>
                  <div className="mt-1 font-display text-xl font-extrabold">{t.emoji} {t.label}</div>
                </div>
              </div>
              <div className="flex items-center gap-2 p-3">
                {[t.palette.deep, t.palette.brand, t.palette.glow, t.palette.accent].map((c) => <span key={c} className="size-5 rounded-full ring-2 ring-surface" style={{ background: c }} />)}
                <Button size="sm" className="ml-auto" variant={preview === k ? 'primary' : 'secondary'} icon={preview === k ? <Check className="size-3.5" /> : <Sparkles className="size-3.5" />}
                  onClick={() => setPreview(preview === k ? null : k)}>{preview === k ? 'Previewing' : 'Preview'}</Button>
              </div>
            </div>
          )
        })}
      </div>
      <div className="mt-4 flex items-center gap-2 rounded-2xl border border-dashed border-border p-4 text-sm text-muted">
        <Building2 className="size-4" /> Outside festival days each company uses its own palette. The house default is burgundy with champagne gold.
      </div>
    </>
  )
}
