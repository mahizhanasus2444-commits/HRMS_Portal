import { useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { Sparkles, X } from 'lucide-react'
import { FESTIVALS, useBrand, type FestivalKey, type FestivalTheme } from '../lib/theme'
import { cn } from '../lib/utils'
import { FestiveScene, TopDecor } from './FestiveDecor'

// Deterministic pseudo-random numbers so particles don't jump between renders.
const rnd = (i: number, salt = 1) => { const x = Math.sin(i * 9301 + salt * 49297) * 233280; return x - Math.floor(x) }

// ---------------------------------------------------------------- particles
function Shape({ kind, color, size }: { kind: string; color: string; size: number }) {
  switch (kind) {
    case 'snow':
      return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" style={{ filter: 'drop-shadow(0 0 3px rgb(255 255 255 / .7))' }}>
        <path d="M12 2v20M3.3 7l17.4 10M3.3 17 20.7 7M9 4l3 2 3-2M9 20l3-2 3 2" /></svg>
    case 'star':
      return <svg width={size} height={size} viewBox="0 0 24 24" style={{ filter: `drop-shadow(0 0 4px ${color})` }}><path d="M12 0c1 7 5 11 12 12-7 1-11 5-12 12-1-7-5-11-12-12 7-1 11-5 12-12Z" fill={color} /></svg>
    case 'spark':
      return <span style={{ display: 'block', width: size / 2.6, height: size / 2.6, borderRadius: 99, background: color, boxShadow: `0 0 ${size / 2}px ${size / 6}px ${color}` }} />
    case 'confetti':
      return <span style={{ display: 'block', width: size / 2.2, height: size, borderRadius: 2, background: color }} />
    case 'petal':
      return <svg width={size} height={size} viewBox="0 0 24 24"><path d="M12 2c5 4 6 12 0 20C6 14 7 6 12 2Z" fill={color} opacity=".92" /><path d="M12 5v14" stroke="rgb(0 0 0 / .15)" /></svg>
    case 'leaf':
      return <svg width={size} height={size} viewBox="0 0 24 24"><path d="M4 20C4 9 11 3 21 3c0 10-6 17-17 17Z" fill={color} /><path d="M4 20 15 9" stroke="rgb(0 0 0 / .2)" /></svg>
    case 'grain':
      return <span style={{ display: 'block', width: size / 3, height: size / 1.6, borderRadius: 99, background: '#fff7df', boxShadow: '0 0 2px rgb(0 0 0 / .2)' }} />
    case 'saffron': case 'white': case 'green':
      return <span style={{ display: 'block', width: size / 1.8, height: size / 1.2, borderRadius: 3, background: kind === 'saffron' ? '#ff9933' : kind === 'green' ? '#138808' : '#ffffff', boxShadow: '0 1px 2px rgb(0 0 0 / .15)' }} />
    case 'powder':
      return <span style={{ display: 'block', width: size * 7, height: size * 7, borderRadius: 999, background: `radial-gradient(circle, ${color} 0%, transparent 70%)`, filter: 'blur(6px)', opacity: 0.35 }} />
    default:
      return null
  }
}

const TODAY = new Date().toDateString()
const HOLI = ['#ec4899', '#8b5cf6', '#22c55e', '#facc15', '#06b6d4', '#f97316']

/** Light, GPU-friendly particles for the active festival. Hidden for reduced-motion users. */
export function FestiveLayer({ theme, className, density = 1 }: { theme: FestivalTheme; className?: string; density?: number }) {
  const { kind, shapes, count } = theme.particles
  const items = useMemo(() => { const colors = theme.label === 'Holi' ? HOLI : [theme.palette.accent, theme.palette.glow, '#ffffff', theme.palette.brand]; return Array.from({ length: Math.round(count * density) }, (_, i) => {
    const shape = shapes[i % shapes.length]
    const size = 8 + rnd(i, 2) * (shape === 'snow' ? 12 : 10)
    const style: CSSProperties & Record<string, string | number> = {
      left: `${rnd(i, 3) * 100}%`,
      '--dx': `${(rnd(i, 4) - 0.5) * 140}px`,
      '--rot': `${(rnd(i, 5) - 0.5) * 720}deg`,
      animationDelay: `${-rnd(i, 6) * 18}s`,
    }
    if (kind === 'fall') Object.assign(style, { top: 0, animation: `fx-fall ${9 + rnd(i, 7) * 10}s linear infinite`, animationDelay: style.animationDelay })
    if (kind === 'rise') Object.assign(style, { bottom: 0, animation: `fx-rise ${7 + rnd(i, 7) * 8}s ease-out infinite`, animationDelay: style.animationDelay })
    if (kind === 'twinkle') Object.assign(style, { top: `${rnd(i, 8) * 100}%`, animation: `fx-twinkle ${2.5 + rnd(i, 7) * 3}s ease-in-out infinite`, animationDelay: style.animationDelay })
    return { shape, size, style, color: colors[i % colors.length], opacity: 0.55 + rnd(i, 9) * 0.45 }
  }) }, [kind, shapes, count, density, theme])
  return (
    <div aria-hidden className={cn('fx-layer pointer-events-none absolute inset-0 overflow-hidden', className)}>
      {items.map((p, i) => (
        <span key={i} className="absolute will-change-transform" style={{ ...p.style, opacity: p.opacity }}>
          <Shape kind={p.shape} color={p.color} size={p.size} />
        </span>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------- festival art (SVG)
function Diyas({ n = 5, palette }: { n?: number; palette: FestivalTheme['palette'] }) {
  return (
    <svg viewBox={`0 0 ${n * 60} 70`} className="h-full w-full" preserveAspectRatio="xMidYMax meet">
      <defs>
        <radialGradient id="flame" cx="50%" cy="70%" r="60%"><stop offset="0%" stopColor="#fff7c2" /><stop offset="45%" stopColor="#fcd34d" /><stop offset="100%" stopColor="#f97316" /></radialGradient>
        <linearGradient id="clay" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#d97706" /><stop offset="100%" stopColor="#7c2d12" /></linearGradient>
      </defs>
      {Array.from({ length: n }, (_, i) => (
        <g key={i} transform={`translate(${i * 60 + 30} 0)`}>
          <circle cx="0" cy="34" r="16" fill={palette.accent} opacity=".22" style={{ filter: 'blur(6px)' }} />
          <g className="fx-flame" style={{ animationDelay: `${i * 0.23}s` }}><path d="M0 20c5 7 6 12 0 18-6-6-5-11 0-18Z" fill="url(#flame)" /></g>
          <path d="M-22 40h44c-3 13-12 20-22 20s-19-7-22-20Z" fill="url(#clay)" />
          <path d="M-22 40h44" stroke="#fcd34d" strokeWidth="2" />
          <path d="M-12 50h24" stroke="#fcd34d" strokeWidth="1.2" strokeDasharray="2 3" opacity=".8" />
        </g>
      ))}
    </svg>
  )
}

function Fireworks({ colors }: { colors: string[] }) {
  return (
    <svg viewBox="0 0 300 160" className="h-full w-full">
      {[[70, 60, 38], [190, 45, 46], [255, 95, 28], [125, 110, 24]].map(([x, y, r], k) => (
        <g key={k} transform={`translate(${x} ${y})`} style={{ transformOrigin: `${x}px ${y}px`, animation: `fx-burst 2.8s ease-out ${k * 0.65}s infinite`, transformBox: 'fill-box' }}>
          {Array.from({ length: 14 }, (_, i) => {
            const a = (i / 14) * Math.PI * 2
            return <line key={i} x1={Math.cos(a) * r * 0.3} y1={Math.sin(a) * r * 0.3} x2={Math.cos(a) * r} y2={Math.sin(a) * r} stroke={colors[(i + k) % colors.length]} strokeWidth="2.2" strokeLinecap="round" />
          })}
          <circle r="3" fill="#fff" />
        </g>
      ))}
    </svg>
  )
}

function Tree() {
  return (
    <svg viewBox="0 0 120 150" className="h-full w-full">
      <path d="M60 8 98 70H80l26 40H14l26-40H22Z" fill="#14532d" />
      <path d="M60 8 98 70H80l26 40H14l26-40H22Z" fill="url(#tree-shade)" />
      <defs><linearGradient id="tree-shade" x1="0" x2="1"><stop offset="0" stopColor="#22c55e" stopOpacity=".35" /><stop offset="1" stopColor="#000" stopOpacity=".25" /></linearGradient></defs>
      <rect x="52" y="110" width="16" height="22" rx="2" fill="#78350f" />
      <path d="M60 0l3.5 7.5 8 .8-6 5.4 1.8 8-7.3-4.2-7.3 4.2 1.8-8-6-5.4 8-.8Z" fill="#fcd34d" style={{ filter: 'drop-shadow(0 0 6px #fcd34d)' }} />
      {[[46, 52, '#ef4444'], [70, 60, '#fcd34d'], [38, 88, '#fcd34d'], [62, 84, '#ef4444'], [84, 96, '#60a5fa'], [52, 100, '#f472b6']].map(([x, y, c], i) => (
        <circle key={i} cx={x as number} cy={y as number} r="4.2" fill={c as string} style={{ animation: `fx-twinkle 2.4s ease-in-out ${i * 0.3}s infinite`, transformBox: 'fill-box', transformOrigin: 'center', filter: `drop-shadow(0 0 4px ${c})` }} />
      ))}
      <rect x="20" y="132" width="26" height="16" rx="2" fill="#b91c1c" /><rect x="31" y="132" width="4" height="16" fill="#fcd34d" />
      <rect x="74" y="136" width="22" height="12" rx="2" fill="#e8c169" /><rect x="83" y="136" width="4" height="12" fill="#b91c1c" />
    </svg>
  )
}

function PongalPot() {
  return (
    <svg viewBox="0 0 160 140" className="h-full w-full">
      <circle cx="122" cy="30" r="20" fill="#fbbf24" style={{ filter: 'drop-shadow(0 0 14px #f59e0b)' }} />
      {[20, 36].map((x) => <path key={x} d={`M${x} 135 C${x + 4} 90 ${x - 6} 50 ${x + 6} 8`} stroke="#4d7c0f" strokeWidth="6" fill="none" strokeLinecap="round" />)}
      {[20, 36].map((x) => [40, 70, 100].map((y) => <path key={`${x}-${y}`} d={`M${x - 4} ${y}h10`} stroke="#365314" strokeWidth="2" />))}
      <path d="M58 70c-8 10-10 30 0 45 8 12 50 12 58 0 10-15 8-35 0-45Z" fill="#b45309" />
      <path d="M60 76h56" stroke="#fcd34d" strokeWidth="3" />
      <path d="M62 86c8 4 44 4 52 0" stroke="#dc2626" strokeWidth="3" fill="none" />
      <ellipse cx="87" cy="68" rx="30" ry="7" fill="#fff7df" />
      {[0, 1, 2, 3, 4].map((i) => <circle key={i} cx={66 + i * 10} cy={60 - (i % 2) * 6} r="6" fill="#fffbeb" style={{ animation: `fx-drift 3s ease-in-out ${i * 0.4}s infinite` }} />)}
      {Array.from({ length: 9 }, (_, i) => <circle key={i} cx={48 + i * 10} cy="132" r="2" fill="#fff" />)}
    </svg>
  )
}

function Tricolour() {
  return (
    <svg viewBox="0 0 200 120" className="h-full w-full">
      {['#ff9933', '#ffffff', '#138808'].map((c, i) => (
        <path key={c} d={`M10 ${20 + i * 28} C60 ${5 + i * 28} 110 ${40 + i * 28} 190 ${18 + i * 28} V${46 + i * 28} C110 ${68 + i * 28} 60 ${33 + i * 28} 10 ${48 + i * 28}Z`} fill={c} opacity={c === '#ffffff' ? 0.95 : 1} />
      ))}
      <g transform="translate(100 60)" style={{ animation: 'fx-sway 6s ease-in-out infinite' }}>
        <circle r="11" fill="none" stroke="#1e3a8a" strokeWidth="2" />
        {Array.from({ length: 24 }, (_, i) => <line key={i} x1="0" y1="0" x2={Math.cos((i / 24) * Math.PI * 2) * 11} y2={Math.sin((i / 24) * Math.PI * 2) * 11} stroke="#1e3a8a" strokeWidth=".8" />)}
      </g>
    </svg>
  )
}

function Lanterns({ palette }: { palette: FestivalTheme['palette'] }) {
  return (
    <svg viewBox="0 0 200 150" className="h-full w-full">
      <path d="M150 20a30 30 0 1 0 22 52 36 36 0 1 1-22-52Z" fill={palette.accent} style={{ filter: `drop-shadow(0 0 10px ${palette.accent})` }} />
      <path d="M178 30l2.4 5 5.6.6-4.2 3.8 1.2 5.5-5-2.9-5 2.9 1.2-5.5-4.2-3.8 5.6-.6Z" fill="#fff" />
      {[[40, 50], [80, 80], [118, 40]].map(([x, len], i) => (
        <g key={i} className="fx-sway" style={{ transformOrigin: `${x}px 0px`, animationDelay: `${i * 0.6}s` }}>
          <line x1={x} y1="0" x2={x} y2={len} stroke={palette.accent} strokeWidth="1.2" />
          <path d={`M${x - 12} ${len + 8}h24l-4 30h-16Z`} fill={palette.brand} stroke={palette.accent} strokeWidth="1.5" />
          <path d={`M${x - 8} ${len}h16l4 8h-24Z M${x - 6} ${len + 38}h12v5h-12Z`} fill={palette.accent} />
          <ellipse cx={x} cy={len + 22} rx="5" ry="9" fill="#fde68a" opacity=".9" style={{ filter: 'blur(1.5px)' }} />
        </g>
      ))}
    </svg>
  )
}

function Pookalam() {
  const rings = ['#facc15', '#f97316', '#dc2626', '#fde047', '#16a34a', '#f8fafc', '#a855f7']
  return (
    <svg viewBox="0 0 140 140" className="h-full w-full" style={{ animation: 'fx-spin 60s linear infinite' }}>
      {rings.map((c, i) => <circle key={i} cx="70" cy="70" r={66 - i * 9} fill={c} />)}
      {Array.from({ length: 12 }, (_, i) => <path key={i} transform={`rotate(${i * 30} 70 70)`} d="M70 8c7 10 7 18 0 26-7-8-7-16 0-26Z" fill="#7c2d12" opacity=".5" />)}
      <circle cx="70" cy="70" r="7" fill="#fff" />
    </svg>
  )
}

function Garland({ palette }: { palette: FestivalTheme['palette'] }) {
  // Marigold thoranam with mango leaves, used for Tamil New Year, Pongal, Ganesh, Navaratri
  return (
    <svg viewBox="0 0 400 60" preserveAspectRatio="none" className="h-full w-full">
      <path d="M0 6 Q50 40 100 6 T200 6 T300 6 T400 6" fill="none" stroke="#a16207" strokeWidth="1" />
      {Array.from({ length: 40 }, (_, i) => {
        const x = i * 10 + 5; const t = (x % 100) / 100; const y = 6 + Math.sin(t * Math.PI) * 17
        return <circle key={i} cx={x} cy={y} r="4.6" fill={i % 3 === 0 ? '#ea580c' : palette.accent === '#16a34a' ? '#facc15' : '#f59e0b'} />
      })}
      {[50, 150, 250, 350].map((x) => <path key={x} d={`M${x} 23 q-6 14 0 30 q6-16 0-30Z`} fill="#15803d" />)}
    </svg>
  )
}

function HoliSplash() {
  return (
    <svg viewBox="0 0 200 140" className="h-full w-full">
      {[[50, 60, '#ec4899', 34], [110, 45, '#8b5cf6', 30], [150, 90, '#facc15', 32], [80, 100, '#22c55e', 26], [165, 40, '#06b6d4', 20]].map(([x, y, c, r], i) => (
        <g key={i} style={{ animation: `fx-drift 5s ease-in-out ${i * 0.5}s infinite` }}>
          <circle cx={x as number} cy={y as number} r={r as number} fill={c as string} opacity=".8" style={{ filter: 'blur(2px)' }} />
          {Array.from({ length: 6 }, (_, k) => <circle key={k} cx={(x as number) + Math.cos(k) * (r as number) * 1.25} cy={(y as number) + Math.sin(k * 1.7) * (r as number) * 1.2} r={3 + (k % 3)} fill={c as string} />)}
        </g>
      ))}
    </svg>
  )
}

function Lotus() {
  return (
    <svg viewBox="0 0 160 120" className="h-full w-full">
      <circle cx="80" cy="60" r="44" fill="#fbbf24" opacity=".25" style={{ filter: 'blur(10px)' }} />
      {[-60, -30, 0, 30, 60].map((a, i) => <path key={a} transform={`rotate(${a} 80 96)`} d="M80 96C66 74 68 44 80 24c12 20 14 50 0 72Z" fill={i % 2 ? '#f472b6' : '#fb7185'} stroke="#be123c" strokeWidth=".8" />)}
      <path d="M30 100c30 10 70 10 100 0" stroke="#15803d" strokeWidth="6" fill="none" strokeLinecap="round" />
    </svg>
  )
}

export function FestivalArt({ themeKey, className }: { themeKey: FestivalKey; className?: string }) {
  const t = FESTIVALS[themeKey]
  const art: Record<FestivalKey, ReactNode> = {
    diwali: <Diyas palette={t.palette} />,
    navaratri: <Diyas n={4} palette={t.palette} />,
    christmas: <Tree />,
    newyear: <Fireworks colors={[t.palette.accent, t.palette.glow, '#fff', '#60a5fa']} />,
    pongal: <PongalPot />,
    republic: <Tricolour />,
    independence: <Tricolour />,
    holi: <HoliSplash />,
    eid: <Lanterns palette={t.palette} />,
    tamilnewyear: <Garland palette={t.palette} />,
    onam: <Pookalam />,
    ganesh: <Lotus />,
  }
  return <div aria-hidden className={className}>{art[themeKey]}</div>
}

/** Hanging string lights across the top of the app shell during a festival. */
export function StringLights({ theme }: { theme: FestivalTheme }) {
  const colors = theme.label === 'Holi' ? HOLI : [theme.palette.accent, theme.palette.glow, '#fff7c2', theme.palette.brand]
  return (
    <div aria-hidden className="fx-layer pointer-events-none absolute inset-x-0 top-0 h-6 overflow-hidden">
      <svg viewBox="0 0 1200 24" preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
        <path d="M0 2 Q30 14 60 2 T120 2 T180 2 T240 2 T300 2 T360 2 T420 2 T480 2 T540 2 T600 2 T660 2 T720 2 T780 2 T840 2 T900 2 T960 2 T1020 2 T1080 2 T1140 2 T1200 2" fill="none" stroke="rgb(0 0 0 / .25)" strokeWidth="1" />
      </svg>
      <div className="absolute inset-x-0 top-0 flex justify-around">
        {Array.from({ length: 40 }, (_, i) => (
          <span key={i} className="mt-[7px] block size-1.5 rounded-full" style={{
            background: colors[i % colors.length], boxShadow: `0 0 8px 2px ${colors[i % colors.length]}`,
            animation: `fx-twinkle ${1.6 + (i % 5) * 0.35}s ease-in-out ${(i % 7) * 0.2}s infinite`,
          }} />
        ))}
      </div>
    </div>
  )
}

/** Greeting banner shown at the top of every page during a festival (dismissible per festival per day). */
export function FestiveBanner({ name }: { name?: string }) {
  const { festival, setFestiveOn, preview, setPreview } = useBrand()
  const key = festival ? `brand.banner.${festival.themeKey}.${TODAY}` : ''
  const [hidden, setHidden] = useState(() => !!key && localStorage.getItem(key) === '1')
  if (!festival || (hidden && !preview)) return null
  const t = festival.theme
  const close = () => { localStorage.setItem(key, '1'); setHidden(true) }
  return (
    <div className="relative mb-6 overflow-hidden rounded-3xl text-white shadow-[0_24px_60px_-28px_var(--brand)] ring-1 ring-white/15 animate-page-in"
      style={{ backgroundImage: `linear-gradient(120deg, ${t.banner[0]} 0%, ${t.banner[1]} 55%, ${t.banner[2]} 110%)` }}>
      <FestiveScene themeKey={festival.themeKey} className="absolute inset-0 opacity-80" compact />
      <TopDecor themeKey={festival.themeKey} />
      <FestiveLayer theme={t} density={0.5} />
      <div className="absolute inset-0 bg-grid opacity-40 [mask-image:linear-gradient(90deg,black,transparent_70%)]" />
      <div className="relative flex items-center gap-4 p-5 sm:p-6">
        <div className="min-w-0 flex-1">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-semibold tracking-wider uppercase ring-1 ring-white/25 backdrop-blur">
            <Sparkles className="size-3" /> {preview ? 'Theme preview' : t.tagline}
          </div>
          <h2 className="mt-2 font-display text-xl font-extrabold sm:text-2xl">
            {t.emoji} Happy {festival.name}{name ? `, ${name.split(' ')[0]}` : ''}!
          </h2>
          {festival.greeting && <p className="mt-1 max-w-xl text-sm text-white/85">{festival.greeting}</p>}
          <div className="mt-3 flex flex-wrap gap-2 text-xs">
            {preview
              ? <button onClick={() => setPreview(null)} className="rounded-full bg-white px-3 py-1.5 font-semibold text-black/80 hover:bg-white/90">End preview</button>
              : <button onClick={() => setFestiveOn(false)} className="rounded-full bg-white/15 px-3 py-1.5 font-medium ring-1 ring-white/25 hover:bg-white/25">Use normal theme</button>}
          </div>
        </div>
        <FestivalArt themeKey={festival.themeKey} className="hidden h-28 w-44 shrink-0 sm:block lg:h-32 lg:w-56" />
        {!preview && (
          <button onClick={close} aria-label="Hide greeting" className="absolute top-3 right-3 grid size-7 place-items-center rounded-full bg-white/10 text-white/80 hover:bg-white/20">
            <X className="size-4" />
          </button>
        )}
      </div>
    </div>
  )
}
