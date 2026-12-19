import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from './api'
import { useAuth } from './auth'

// ---------------------------------------------------------------- palettes
export interface Palette { brand: string; deep: string; glow: string; accent: string }

/** Company palette presets offered in Branding & themes. Royal blue on white is the house default. */
export const PRESETS: Record<string, Palette & { label: string }> = {
  blue: { label: 'Royal blue', brand: '#2563eb', deep: '#0b1d4a', glow: '#60a5fa', accent: '#0ea5e9' },
  burgundy: { label: 'Burgundy', brand: '#9b2348', deep: '#3b0a1b', glow: '#d9577f', accent: '#d8a75e' },
  merlot: { label: 'Merlot', brand: '#7a1f3d', deep: '#2a0712', glow: '#b8476b', accent: '#e2b878' },
  emerald: { label: 'Emerald', brand: '#0f8a6a', deep: '#052e26', glow: '#34d3a6', accent: '#e3c27a' },
  saffron: { label: 'Saffron', brand: '#d9661f', deep: '#4a1a06', glow: '#f5a524', accent: '#7a2e12' },
  plum: { label: 'Royal plum', brand: '#6d2a8c', deep: '#220a30', glow: '#b05ad6', accent: '#e4b863' },
  teal: { label: 'Deep teal', brand: '#0e7490', deep: '#062a33', glow: '#2dd4bf', accent: '#f0c27b' },
  graphite: { label: 'Graphite gold', brand: '#3f3f46', deep: '#0d0d10', glow: '#8b8b95', accent: '#d4af37' },
  rose: { label: 'Rose gold', brand: '#b4536a', deep: '#3a1520', glow: '#e88ba0', accent: '#e8b98e' },
  forest: { label: 'Forest', brand: '#2f6b3a', deep: '#0d2412', glow: '#6fbf73', accent: '#d9b25f' },
}

// ---------------------------------------------------------------- festivals
export type FestivalKey = 'newyear' | 'pongal' | 'republic' | 'holi' | 'eid' | 'tamilnewyear' | 'independence' | 'onam' | 'ganesh' | 'navaratri' | 'diwali' | 'christmas'

export interface FestivalTheme {
  label: string
  emoji: string
  palette: Palette
  /** Decorative particles drifting over the page */
  particles: { kind: 'fall' | 'rise' | 'twinkle'; shapes: string[]; count: number }
  /** Banner background: three gradient stops */
  banner: [string, string, string]
  tagline: string
}

export const FESTIVALS: Record<FestivalKey, FestivalTheme> = {
  diwali: {
    label: 'Diwali', emoji: '🪔', tagline: 'Festival of lights',
    palette: { brand: '#b4311f', deep: '#2b0a2e', glow: '#f59e0b', accent: '#fcd34d' },
    particles: { kind: 'rise', shapes: ['spark', 'spark', 'star'], count: 26 },
    banner: ['#2b0a2e', '#7c1d2f', '#d97706'],
  },
  christmas: {
    label: 'Christmas', emoji: '🎄', tagline: 'Season of joy',
    palette: { brand: '#b3172e', deep: '#0f2e22', glow: '#e04a5f', accent: '#e8c169' },
    particles: { kind: 'fall', shapes: ['snow', 'snow', 'snow', 'star'], count: 34 },
    banner: ['#0f2e22', '#7f1123', '#b3172e'],
  },
  newyear: {
    label: 'New Year', emoji: '🎆', tagline: 'Cheers to new beginnings',
    palette: { brand: '#5b3fd1', deep: '#0d0a2b', glow: '#e05ad6', accent: '#f2c94c' },
    particles: { kind: 'fall', shapes: ['confetti', 'confetti', 'star'], count: 36 },
    banner: ['#0d0a2b', '#3b1d8f', '#b8327a'],
  },
  pongal: {
    label: 'Pongal', emoji: '🌾', tagline: 'Harvest of happiness',
    palette: { brand: '#c2410c', deep: '#3a1d04', glow: '#eab308', accent: '#16a34a' },
    particles: { kind: 'fall', shapes: ['petal', 'grain', 'petal'], count: 22 },
    banner: ['#3a1d04', '#b45309', '#eab308'],
  },
  republic: {
    label: 'Republic Day', emoji: '🇮🇳', tagline: 'Unity in diversity',
    palette: { brand: '#1e3a8a', deep: '#0b1533', glow: '#ff9933', accent: '#138808' },
    particles: { kind: 'fall', shapes: ['saffron', 'white', 'green'], count: 30 },
    banner: ['#ff9933', '#1e3a8a', '#138808'],
  },
  independence: {
    label: 'Independence Day', emoji: '🇮🇳', tagline: 'Freedom in every heart',
    palette: { brand: '#e2721b', deep: '#0b1533', glow: '#ff9933', accent: '#138808' },
    particles: { kind: 'fall', shapes: ['saffron', 'white', 'green'], count: 30 },
    banner: ['#ff9933', '#0b1533', '#138808'],
  },
  holi: {
    label: 'Holi', emoji: '🎨', tagline: 'Colours of joy',
    palette: { brand: '#d6246e', deep: '#2a0b3d', glow: '#8b5cf6', accent: '#facc15' },
    particles: { kind: 'twinkle', shapes: ['powder'], count: 18 },
    banner: ['#7c3aed', '#db2777', '#f59e0b'],
  },
  eid: {
    label: 'Ramzan', emoji: '🌙', tagline: 'Peace and blessings',
    palette: { brand: '#0f766e', deep: '#04201d', glow: '#14b8a6', accent: '#e5c07b' },
    particles: { kind: 'twinkle', shapes: ['star', 'star', 'spark'], count: 28 },
    banner: ['#04201d', '#0f4f4a', '#0f766e'],
  },
  tamilnewyear: {
    label: 'Tamil New Year', emoji: '🥭', tagline: 'Puthandu vazhthukkal',
    palette: { brand: '#15803d', deep: '#0c2a14', glow: '#eab308', accent: '#f97316' },
    particles: { kind: 'fall', shapes: ['leaf', 'petal'], count: 20 },
    banner: ['#0c2a14', '#15803d', '#eab308'],
  },
  onam: {
    label: 'Onam', emoji: '🌼', tagline: 'Bloom together',
    palette: { brand: '#d97706', deep: '#2e1a05', glow: '#facc15', accent: '#16a34a' },
    particles: { kind: 'fall', shapes: ['petal', 'petal', 'leaf'], count: 26 },
    banner: ['#2e1a05', '#c2410c', '#facc15'],
  },
  ganesh: {
    label: 'Vinayagar Chathurthi', emoji: '🪷', tagline: 'Remover of obstacles',
    palette: { brand: '#ea580c', deep: '#3b0d0a', glow: '#f43f5e', accent: '#fbbf24' },
    particles: { kind: 'fall', shapes: ['petal', 'spark'], count: 22 },
    banner: ['#3b0d0a', '#c2410c', '#f59e0b'],
  },
  navaratri: {
    label: 'Navaratri', emoji: '🪔', tagline: 'Nine nights of devotion',
    palette: { brand: '#be123c', deep: '#2b0718', glow: '#f97316', accent: '#fbbf24' },
    particles: { kind: 'rise', shapes: ['spark', 'petal'], count: 22 },
    banner: ['#2b0718', '#9f1239', '#ea580c'],
  },
}

// ---------------------------------------------------------------- server shapes
export interface BrandCompany {
  id: number; code: string; name: string; shortName: string; tagline: string | null; website: string | null; palette: string
  brandColor: string; deepColor: string; glowColor: string; accentColor: string
  loginStyle: 'Aurora' | 'Spotlight' | 'Editorial'; defaultMode: 'Light' | 'Dark' | 'System'; festivalThemes: boolean; isDefault: boolean
}
export interface BrandFestival { id: number; name: string; themeKey: FestivalKey; startDate: string; endDate: string; greeting: string | null }
export interface Branding {
  company: BrandCompany | null
  companies: { code: string; name: string; shortName: string; brandColor: string; deepColor: string; glowColor: string }[]
  festival: BrandFestival | null
  upcoming: BrandFestival | null
}

// ---------------------------------------------------------------- applying
const VARS = ['--brand', '--brand-deep', '--brand-glow', '--brand-accent'] as const
export function applyPalette(p: Palette) {
  const root = document.documentElement
  const values = [p.brand, p.deep, p.glow, p.accent]
  VARS.forEach((v, i) => root.style.setProperty(v, values[i]))
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', p.brand)
  try { localStorage.setItem('brand.vars', JSON.stringify(values)) } catch { /* private mode */ }
}

export const companyPalette = (c: BrandCompany | null): Palette =>
  c ? { brand: c.brandColor, deep: c.deepColor, glow: c.glowColor, accent: c.accentColor } : PRESETS.blue

// ---------------------------------------------------------------- context
interface BrandState {
  branding: Branding | undefined
  company: BrandCompany | null
  /** The festival currently themed (real or previewed), if any */
  festival: (BrandFestival & { theme: FestivalTheme }) | null
  festiveOn: boolean
  setFestiveOn: (on: boolean) => void
  preview: FestivalKey | null
  setPreview: (k: FestivalKey | null) => void
  /** Pick the company whose login page is shown (before sign-in) */
  chooseCompany: (code: string) => void
  palette: Palette
}

const Ctx = createContext<BrandState | null>(null)

const readLs = (k: string) => { try { return localStorage.getItem(k) } catch { return null } }
const writeLs = (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v) } catch { /* ignore */ } }

function initialCompany(): string | null {
  // /login/<code> or ?company=<code> picks a company's login page; otherwise the last one used on this device.
  const m = location.pathname.match(/^\/login\/([a-z0-9-]+)/i)
  return m?.[1] ?? new URLSearchParams(location.search).get('company') ?? readLs('brand.company')
}

export function BrandingProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const [chosen, setChosen] = useState<string | null>(initialCompany)
  const [festiveOn, setFestiveOnState] = useState(() => readLs('brand.festive') !== 'off')
  const [preview, setPreviewState] = useState<FestivalKey | null>(() => (sessionStorage.getItem('brand.preview') as FestivalKey | null))
  // ?preview=1 on a company login link shows that company even to someone signed in elsewhere.
  const [forced] = useState(() => new URLSearchParams(location.search).has('preview') ? initialCompany() : null)
  const code = forced ?? user?.companyCode ?? chosen

  const q = useQuery({
    queryKey: ['branding', code ?? ''],
    queryFn: () => api.get<Branding>(`/api/public/branding${code ? `?company=${encodeURIComponent(code)}` : ''}`),
    staleTime: 5 * 60_000,
  })
  const branding = q.data
  const company = branding?.company ?? null

  const festival = useMemo(() => {
    if (preview) {
      const t = FESTIVALS[preview]
      return { id: 0, name: t.label, themeKey: preview, startDate: '', endDate: '', greeting: `Preview of the ${t.label} theme.`, theme: t }
    }
    const f = branding?.festival
    if (!f || !festiveOn || !FESTIVALS[f.themeKey]) return null
    return { ...f, theme: FESTIVALS[f.themeKey] }
  }, [branding, festiveOn, preview])

  const palette = festival?.theme.palette ?? companyPalette(company)

  useLayoutEffect(() => { if (branding || preview) applyPalette(palette) }, [palette, branding, preview])

  // A company's default light/dark mode applies until the person picks their own.
  useLayoutEffect(() => {
    if (!company || readLs('theme')) return
    const dark = company.defaultMode === 'Dark' || (company.defaultMode === 'System' && matchMedia('(prefers-color-scheme: dark)').matches)
    document.documentElement.classList.toggle('dark', dark)
  }, [company])

  useLayoutEffect(() => {
    document.documentElement.dataset.festival = festival?.themeKey ?? ''
    if (company) document.title = `${company.shortName} People — HRMS`
  }, [festival, company])

  const chooseCompany = useCallback((c: string) => { setChosen(c); writeLs('brand.company', c) }, [])
  const setFestiveOn = useCallback((on: boolean) => { setFestiveOnState(on); writeLs('brand.festive', on ? null : 'off') }, [])
  const setPreview = useCallback((k: FestivalKey | null) => {
    setPreviewState(k)
    if (k) sessionStorage.setItem('brand.preview', k); else sessionStorage.removeItem('brand.preview')
  }, [])

  const value = useMemo<BrandState>(() => ({ branding, company, festival, festiveOn, setFestiveOn, preview, setPreview, chooseCompany, palette }),
    [branding, company, festival, festiveOn, setFestiveOn, preview, setPreview, chooseCompany, palette])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useBrand() {
  const v = useContext(Ctx)
  if (!v) throw new Error('useBrand must be used inside BrandingProvider')
  return v
}
