import { useState, type FormEvent, type ReactNode } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router'
import { ArrowRight, Building2, CalendarCheck, Check, CheckCircle2, ChevronDown, Eye, EyeOff, Lock, Plane, ShieldCheck, Sparkles, Timer, UserRound } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { ApiError } from '../lib/api'
import { useBrand, type BrandCompany } from '../lib/theme'
import { Button, Field, Input, Menu, MenuItem } from '../components/ui'
import { FestivalArt, FestiveLayer } from '../components/Festive'
import { FestiveScene } from '../components/FestiveDecor'
import { cn } from '../lib/utils'
import { ROLE_HINT, ROLE_LABEL, ROLE_ORDER } from '../lib/rbac'
import type { Role } from '../lib/types'

const DEMO = ['admin', 'hr', 'manager', 'employee']
const YEAR = new Date().getFullYear()
const HOUR = new Date().getHours()
const GREETING = HOUR < 12 ? 'Good morning' : HOUR < 17 ? 'Good afternoon' : 'Good evening'

const monogram = (name: string) => name.replace(/[^A-Za-z0-9 ]/g, '').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || 'S'

export default function Login() {
  const { user, loading } = useAuth()
  const { company, festival } = useBrand()
  const location = useLocation()
  const from = (location.state as { from?: string } | null)?.from ?? '/'
  const previewing = new URLSearchParams(location.search).has('preview')
  if (!loading && user && !previewing) return <Navigate to={from} replace />

  const style = company?.loginStyle ?? 'Aurora'
  const Layout = style === 'Spotlight' ? SpotlightLogin : style === 'Editorial' ? EditorialLogin : AuroraLogin
  // key: re-mount (and animate) when the company changes
  return <Layout key={company?.code ?? 'default'} company={company} festive={!!festival} from={from} />
}

interface LayoutProps { company: BrandCompany | null; festive: boolean; from: string }

// ---------------------------------------------------------------- shared bits
function BrandMark({ company, size = 'md', light = true }: { company: BrandCompany | null; size?: 'md' | 'lg'; light?: boolean }) {
  const name = company?.shortName ?? 'STS'
  return (
    <div className="flex items-center gap-3">
      <div className={cn('grid shrink-0 place-items-center rounded-2xl bg-brand-gradient font-display font-extrabold text-white shadow-[0_10px_30px_-6px_var(--brand-glow)] ring-1 ring-[color-mix(in_oklab,var(--brand-accent)_60%,transparent)]',
        size === 'lg' ? 'size-13 text-lg' : 'size-11 text-[15px]')}>{monogram(name)}</div>
      <div className="leading-tight">
        <div className={cn('font-display font-bold', size === 'lg' ? 'text-xl' : 'text-lg')}>{name} <span className="text-gold">People</span></div>
        <div className={cn('text-xs', light ? 'text-white/55' : 'text-muted')}>{company?.name ?? 'HR workspace'}</div>
      </div>
    </div>
  )
}

function CompanySwitcher({ dark = false }: { dark?: boolean }) {
  const { branding, company, chooseCompany } = useBrand()
  const navigate = useNavigate()
  const list = branding?.companies ?? []
  if (list.length < 2) return null
  return (
    <Menu align="right" trigger={({ onClick }) => (
      <button type="button" onClick={onClick} className={cn('inline-flex cursor-pointer items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold transition',
        dark ? 'bg-white/10 text-white ring-1 ring-white/20 hover:bg-white/15' : 'bg-surface text-fg ring-1 ring-border hover:ring-brand-300')}>
        <Building2 className="size-3.5" />{company?.shortName ?? 'Company'}<ChevronDown className="size-3.5 opacity-60" />
      </button>
    )}>
      {(close) => (
        <>
          <div className="px-2.5 pt-1.5 pb-1 text-[11px] font-semibold tracking-wider text-muted uppercase">Sign in to</div>
          {list.map((c) => (
            <MenuItem key={c.code} onClick={() => { close(); chooseCompany(c.code); navigate(`/login/${c.code}`, { replace: true }) }}
              icon={<span className="grid size-5 place-items-center rounded-md text-[9px] font-bold text-white" style={{ backgroundImage: `linear-gradient(135deg, ${c.deepColor}, ${c.brandColor}, ${c.glowColor})` }}>{monogram(c.shortName)}</span>}>
              <span className="flex flex-1 items-center justify-between gap-6">{c.name}{c.code === company?.code && <Check className="size-3.5 text-brand-500" />}</span>
            </MenuItem>
          ))}
        </>
      )}
    </Menu>
  )
}

function FestivalPill({ dark = true }: { dark?: boolean }) {
  const { festival } = useBrand()
  if (!festival) return null
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold backdrop-blur', dark ? 'bg-white/12 text-white ring-1 ring-white/25' : 'bg-brand-50 text-brand-700 ring-1 ring-brand-100 dark:bg-brand-500/10 dark:text-brand-200 dark:ring-brand-500/20')}>
      {festival.theme.emoji} Happy {festival.name}
    </span>
  )
}

function LoginForm({ company, from, variant = 'card' }: { company: BrandCompany | null; from: string; variant?: 'card' | 'glass' | 'plain' }) {
  const { login, loginAsRole } = useAuth()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const glass = variant === 'glass'

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setBusy(true)
    try {
      await login(email, password, company?.code)
      navigate(from, { replace: true })
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to sign in. Check your connection.')
    } finally {
      setBusy(false)
    }
  }

  const inputCls = cn('h-12', glass && '!border-white/15 !bg-white/[0.07] !text-white placeholder:!text-white/40 [&+svg]:!text-white/50')
  return (
    <>
      <form onSubmit={submit} className="space-y-4">
        <Field label={<span className={glass ? 'text-white/80' : undefined}>Email or username</span>}>
          <Input icon={<UserRound />} type="text" inputMode="email" autoCapitalize="none" spellCheck={false} autoComplete="username" required autoFocus
            value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com or username" className={inputCls} />
        </Field>
        <Field label={<span className={glass ? 'text-white/80' : undefined}>Password</span>}>
          <div className="relative">
            <Input icon={<Lock />} type={show ? 'text' : 'password'} autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className={cn(inputCls, 'pr-10')} />
            <button type="button" onClick={() => setShow((s) => !s)} className={cn('absolute top-1/2 right-3 -translate-y-1/2 cursor-pointer', glass ? 'text-white/60 hover:text-white' : 'text-muted hover:text-fg')} aria-label={show ? 'Hide password' : 'Show password'}>
              {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
        </Field>
        {error && <div role="alert" className="animate-slide-up rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-700 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300">{error}</div>}
        <Button type="submit" size="lg" className="group h-12 w-full text-[15px]" loading={busy}>
          Sign in {!busy && <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />}
        </Button>
      </form>
      {import.meta.env.VITE_NO_BACKEND === 'true' && (
        <div className={cn('mt-6 rounded-2xl border p-4', glass ? 'border-white/15 bg-white/[0.04]' : 'border-border bg-surface-2/60')}>
          <div className={cn('text-xs font-semibold', glass ? 'text-white/80' : 'text-fg')}>Try a role (demo, view only)</div>
          <div className={cn('mt-0.5 text-[11px]', glass ? 'text-white/55' : 'text-muted')}>Each role sees its own menu and rights.</div>
          <div className="mt-2.5 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
            {ROLE_ORDER.map((r: Role) => (
              <button key={r} type="button" disabled={busy} title={ROLE_HINT[r]}
                onClick={async () => { setBusy(true); try { await loginAsRole(r); navigate(from, { replace: true }) } finally { setBusy(false) } }}
                className={cn('cursor-pointer rounded-lg border px-2.5 py-1.5 text-left text-xs font-semibold transition disabled:opacity-50',
                  glass ? 'border-white/15 bg-white/[0.06] text-white/85 hover:border-white/40' : 'border-border bg-surface hover:border-brand-400 hover:text-brand-600')}>
                {ROLE_LABEL[r]}
              </button>
            ))}
          </div>
        </div>
      )}
      {import.meta.env.DEV && import.meta.env.VITE_NO_BACKEND !== 'true' && (
        <div className={cn('mt-6 rounded-2xl border border-dashed p-4', glass ? 'border-white/15 bg-white/[0.04]' : 'border-border bg-surface-2/60')}>
          <div className={cn('text-xs font-medium', glass ? 'text-white/60' : 'text-muted')}>Demo accounts (development only). Password is in <code className="text-[11px]">server/appsettings.Development.json</code></div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {DEMO.map((d) => (
              <button key={d} type="button" onClick={() => setEmail(`${d}@sts-hrms.local`)}
                className={cn('cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-medium capitalize transition',
                  glass ? 'border-white/15 bg-white/[0.06] text-white/80 hover:border-white/40' : 'border-border bg-surface hover:border-brand-400 hover:text-brand-600')}>{d}</button>
            ))}
          </div>
        </div>
      )}
    </>
  )
}

function Orbs() {
  return (
    <>
      <div className="pointer-events-none absolute -top-32 -left-20 size-[28rem] animate-float rounded-full bg-brand-500/40 blur-3xl" />
      <div className="pointer-events-none absolute -right-24 bottom-0 size-[26rem] animate-float rounded-full bg-fuchsia-500/30 blur-3xl [animation-delay:-3s]" />
      <div className="pointer-events-none absolute top-1/3 right-1/4 size-64 animate-float rounded-full bg-gold-400/20 blur-3xl [animation-delay:-6s]" />
    </>
  )
}

function Footer({ company, light = true }: { company: BrandCompany | null; light?: boolean }) {
  return <div className={cn('text-xs', light ? 'text-white/45' : 'text-muted')}>© {YEAR} {company?.name ?? 'STS'} · People platform</div>
}

// ---------------------------------------------------------------- 1. Aurora: product showcase + form card
function AuroraLogin({ company, from }: LayoutProps) {
  const { festival } = useBrand()
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.15fr_1fr]">
      <section className="relative m-3 hidden overflow-hidden rounded-[2rem] bg-aurora p-12 text-white ring-gold lg:flex lg:flex-col">
        <div className="pointer-events-none absolute inset-0 bg-grid opacity-60 [mask-image:radial-gradient(ellipse_at_30%_20%,black,transparent_75%)]" />
        <Orbs />
        {festival && <FestiveScene themeKey={festival.themeKey} className="absolute inset-0" />}
        {festival && <FestiveLayer theme={festival.theme} />}
        <div className="relative flex items-center justify-between"><BrandMark company={company} /><FestivalPill /></div>

        <div className="relative my-auto flex justify-center py-10">
          {festival ? (
            <div className="relative w-full max-w-md text-center">
              <FestivalArt themeKey={festival.themeKey} className="mx-auto h-56 w-full max-w-sm drop-shadow-[0_20px_40px_rgb(0_0_0/0.35)]" />
              <p className="mx-auto mt-4 max-w-sm text-sm text-white/75">{festival.greeting}</p>
            </div>
          ) : (
            <div className="relative w-full max-w-md">
              <div className="rounded-3xl border border-white/15 bg-white/[0.08] p-5 shadow-2xl backdrop-blur-xl">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs text-white/60">Today · Shift 9:30 – 6:30</div>
                    <div className="mt-1 font-display text-3xl font-extrabold tracking-tight tabular">07:42:18</div>
                  </div>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-400/15 px-2.5 py-1 text-xs font-semibold text-emerald-200 ring-1 ring-emerald-300/30">
                    <span className="size-1.5 animate-pulse-ring rounded-full bg-emerald-400" />Clocked in
                  </span>
                </div>
                <div className="mt-5 grid grid-cols-3 gap-2">
                  {[{ l: 'Week', v: '32.5h' }, { l: 'Attendance', v: '98%' }, { l: 'Leave left', v: '14d' }].map((k) => (
                    <div key={k.l} className="rounded-2xl bg-white/[0.07] p-3 ring-1 ring-white/10">
                      <div className="text-[10px] tracking-wide text-white/55 uppercase">{k.l}</div>
                      <div className="mt-0.5 font-display text-lg font-bold">{k.v}</div>
                    </div>
                  ))}
                </div>
                <div className="mt-4 h-2 overflow-hidden rounded-full bg-white/10"><div className="h-full w-4/5 rounded-full bg-gradient-to-r from-gold-300 via-fuchsia-300 to-brand-300" /></div>
              </div>
              <div className="absolute -top-8 -right-10 flex animate-float items-center gap-3 rounded-2xl border border-white/15 bg-white/[0.1] p-3 pr-4 shadow-xl backdrop-blur-xl [animation-delay:-2s]">
                <span className="grid size-9 place-items-center rounded-xl bg-gradient-to-br from-emerald-400 to-teal-600"><CheckCircle2 className="size-4.5" /></span>
                <div className="leading-tight"><div className="text-sm font-semibold">Leave approved</div><div className="text-[11px] text-white/60">21 – 24 Dec · 4 days</div></div>
              </div>
              <div className="absolute -bottom-10 -left-12 flex animate-float items-center gap-3 rounded-2xl border border-white/15 bg-white/[0.1] p-3 pr-4 shadow-xl backdrop-blur-xl [animation-delay:-5s]">
                <span className="grid size-9 place-items-center rounded-xl bg-gradient-to-br from-gold-400 to-gold-600"><Plane className="size-4.5" /></span>
                <div className="leading-tight"><div className="text-sm font-semibold">3 people on leave</div><div className="text-[11px] text-white/60">Team calendar updated</div></div>
              </div>
            </div>
          )}
        </div>

        <div className="relative max-w-lg">
          <h1 className="text-[2.6rem] leading-[1.1] font-extrabold tracking-tight">
            {company?.tagline ?? 'Everything your team needs,'} {!company?.tagline && <span className="text-gold">in one calm place.</span>}
          </h1>
          <div className="mt-6 flex flex-wrap gap-2">
            {[{ i: <CalendarCheck />, t: 'One-tap attendance' }, { i: <Timer />, t: 'Weekly timesheets' }, { i: <ShieldCheck />, t: 'Role-based access' }].map((f) => (
              <span key={f.t} className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.08] px-3.5 py-1.5 text-xs font-medium backdrop-blur [&>svg]:size-3.5">{f.i}{f.t}</span>
            ))}
          </div>
          <div className="mt-8"><Footer company={company} /></div>
        </div>
      </section>

      <section className="relative flex items-center justify-center p-6 sm:p-12">
        <div className="pointer-events-none absolute inset-0 bg-dots [mask-image:radial-gradient(ellipse_at_center,black,transparent_70%)]" />
        <div className="absolute top-5 right-5"><CompanySwitcher /></div>
        <div className="relative w-full max-w-[410px] animate-page-in">
          <div className="mb-8 lg:hidden"><div className="text-fg"><BrandMark company={company} light={false} /></div></div>
          <div className="card !bg-surface/90 p-7 sm:p-8">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-2.5 py-1 text-[11px] font-semibold text-brand-700 ring-1 ring-brand-100 dark:bg-brand-500/10 dark:text-brand-200 dark:ring-brand-500/20">
              <Sparkles className="size-3" /> {GREETING}
            </div>
            <h2 className="mt-4 text-[28px] leading-tight font-extrabold tracking-tight">Welcome <span className="text-gradient">back</span></h2>
            <p className="mt-1 mb-7 text-sm text-muted">Sign in to {company?.name ?? 'your workspace'} with your work email or username.</p>
            <LoginForm company={company} from={from} />
          </div>
        </div>
      </section>
    </div>
  )
}

// ---------------------------------------------------------------- 2. Spotlight: immersive, centred glass card
function SpotlightLogin({ company, from }: LayoutProps) {
  const { festival } = useBrand()
  const name = company?.shortName ?? 'STS'
  return (
    <div className="dark relative grid min-h-dvh place-items-center overflow-hidden bg-aurora p-4 text-white">
      <div className="pointer-events-none absolute inset-0 bg-grid opacity-50 [mask-image:radial-gradient(ellipse_at_center,black,transparent_70%)]" />
      <Orbs />
      {festival && <FestiveScene themeKey={festival.themeKey} className="absolute inset-0" />}
      {festival && <FestiveLayer theme={festival.theme} density={1.2} />}
      {/* Giant monogram watermark */}
      <div aria-hidden className="pointer-events-none absolute inset-0 grid place-items-center">
        <span className="font-display text-[38vw] leading-none font-extrabold tracking-tighter text-white/[0.035] select-none lg:text-[26vw]">{monogram(name)}</span>
      </div>
      <div className="absolute top-5 right-5 left-5 flex items-center justify-between">
        <BrandMark company={company} />
        <div className="flex items-center gap-2"><span className="hidden sm:block"><FestivalPill /></span><CompanySwitcher dark /></div>
      </div>

      <div className="relative w-full max-w-[440px] animate-page-in py-24">
        {festival && <FestivalArt themeKey={festival.themeKey} className="mx-auto -mb-6 h-32 w-60" />}
        <div className="relative rounded-[2rem] p-px [background:linear-gradient(140deg,color-mix(in_oklab,var(--brand-accent)_70%,transparent),transparent_40%,color-mix(in_oklab,var(--brand-glow)_60%,transparent))]">
          <div className="rounded-[calc(2rem-1px)] bg-[color-mix(in_oklab,var(--brand-deep)_70%,#05040a)]/85 p-8 shadow-[0_40px_120px_-30px_var(--brand)] backdrop-blur-2xl sm:p-9">
            <div className="text-center">
              <div className="text-xs font-semibold tracking-[0.25em] text-gold uppercase">{GREETING}</div>
              <h1 className="mt-3 text-3xl font-extrabold tracking-tight">Sign in to <span className="text-gold">{name}</span></h1>
              <p className="mt-2 text-sm text-white/60">{company?.tagline ?? 'Your people, beautifully organised.'}</p>
            </div>
            <div className="mt-8"><LoginForm company={company} from={from} variant="glass" /></div>
          </div>
        </div>
        <div className="mt-6 text-center"><Footer company={company} /></div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- 3. Editorial: magazine-style typography + brand panel
function EditorialLogin({ company, from }: LayoutProps) {
  const { festival } = useBrand()
  const name = company?.name ?? 'STS'
  const words = name.split(' ')
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_1.05fr]">
      <section className="relative flex flex-col justify-between p-6 sm:p-12">
        <div className="flex items-center justify-between">
          <div className="text-fg"><BrandMark company={company} light={false} /></div>
          <CompanySwitcher />
        </div>
        <div className="mx-auto w-full max-w-[420px] animate-page-in py-10">
          <FestivalPill dark={false} />
          <h1 className="mt-4 font-display text-5xl leading-[0.95] font-extrabold tracking-tighter sm:text-6xl">
            {GREETING.split(' ')[0]}<br /><span className="text-gradient">{GREETING.split(' ')[1]}.</span>
          </h1>
          <p className="mt-4 mb-8 text-[15px] text-muted">Sign in to continue to {name}.</p>
          <LoginForm company={company} from={from} variant="plain" />
        </div>
        <Footer company={company} light={false} />
      </section>

      <section className="relative m-3 hidden overflow-hidden rounded-[2rem] bg-brand-gradient p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="pointer-events-none absolute inset-0 bg-grid opacity-30" />
        {festival && <FestiveScene themeKey={festival.themeKey} className="absolute inset-0" />}
        {festival && <FestiveLayer theme={festival.theme} />}
        <div aria-hidden className="pointer-events-none absolute -right-10 -bottom-16 font-display text-[22rem] leading-none font-extrabold tracking-tighter text-white/[0.07] select-none">{monogram(name)}</div>
        <div className="relative text-sm font-semibold tracking-[0.3em] text-white/70 uppercase">People platform</div>
        <div className="relative">
          {festival ? <FestivalArt themeKey={festival.themeKey} className="mb-8 h-44 w-72" /> : null}
          <h2 className="font-display text-6xl leading-[0.92] font-extrabold tracking-tighter xl:text-7xl">
            {words.map((w, i) => <span key={i} className={cn('block', i === words.length - 1 && 'text-white/60')}>{w}</span>)}
          </h2>
          <p className="mt-6 max-w-md text-lg text-white/80">{festival?.greeting ?? company?.tagline ?? 'Good work starts with good people.'}</p>
        </div>
        <div className="relative grid grid-cols-3 gap-3">
          {([['Attendance', <CalendarCheck key="a" />], ['Timesheets', <Timer key="t" />], ['Secure', <ShieldCheck key="s" />]] as [string, ReactNode][]).map(([t, i]) => (
            <div key={t} className="rounded-2xl bg-white/10 p-4 ring-1 ring-white/20 backdrop-blur [&>svg]:size-5">{i}<div className="mt-3 text-sm font-semibold">{t}</div></div>
          ))}
        </div>
      </section>
    </div>
  )
}
