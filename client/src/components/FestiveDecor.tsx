import type { CSSProperties, ReactNode } from 'react'
import { FESTIVALS, type FestivalKey } from '../lib/theme'
import { cn } from '../lib/utils'

/*
 * Festival-specific decorations, so each festival looks different and not only recoloured:
 *  - TopDecor: what hangs from the top bar (bulbs, thoranam, lanterns, bunting, paint drips…)
 *  - FestiveScene: a large background scene (fireworks, night sky, kites, snowdrift, pookalam…)
 * Everything is SVG/CSS, pointer-events-none and hidden for reduced-motion users (.fx-layer).
 */

const rnd = (i: number, salt = 1) => { const x = Math.sin(i * 9301 + salt * 49297) * 233280; return x - Math.floor(x) }
const HOLI = ['#ec4899', '#8b5cf6', '#22c55e', '#facc15', '#06b6d4', '#f97316']
const NAVA = ['#ef4444', '#f97316', '#facc15', '#22c55e', '#06b6d4', '#3b82f6', '#8b5cf6', '#ec4899', '#ffffff']
const TRI = ['#ff9933', '#ffffff', '#138808']

type V = CSSProperties & Record<`--${string}`, string | number>

// ================================================================ top-bar decorations
function Wire({ dark = true }: { dark?: boolean }) {
  return (
    <svg viewBox="0 0 1200 20" preserveAspectRatio="none" className="absolute inset-x-0 top-0 h-5 w-full">
      <path d="M0 2 Q40 16 80 2 T160 2 T240 2 T320 2 T400 2 T480 2 T560 2 T640 2 T720 2 T800 2 T880 2 T960 2 T1040 2 T1120 2 T1200 2"
        fill="none" stroke={dark ? 'rgb(20 30 20 / .55)' : 'rgb(160 110 20 / .6)'} strokeWidth="1.4" />
    </svg>
  )
}

/** Evenly spaced hanging items along the top edge. */
function Hang({ n, children }: { n: number; children: (i: number) => ReactNode }) {
  return (
    <div className="absolute inset-x-0 top-0 flex justify-around px-2">
      {Array.from({ length: n }, (_, i) => <div key={i} className="relative" style={{ marginTop: 2 + Math.abs(Math.sin((i + 0.5) * 1.15)) * 5 }}>{children(i)}</div>)}
    </div>
  )
}

/** Christmas: big glass bulbs (red, green, gold, blue) that glow in turn. */
function Bulbs() {
  const c = ['#ef4444', '#22c55e', '#fbbf24', '#60a5fa', '#f472b6']
  return (<><Wire /><Hang n={26}>{(i) => (
    <span className="block" style={{ animation: `fx-twinkle ${1.8 + (i % 4) * 0.4}s ease-in-out ${(i % 6) * 0.25}s infinite` }}>
      <span className="mx-auto block h-1.5 w-1.5 rounded-[1px] bg-zinc-600" />
      <span className="block h-3.5 w-2.5 rounded-[50%_50%_45%_45%/60%_60%_40%_40%]" style={{ background: `radial-gradient(circle at 35% 30%, #fff9, ${c[i % 5]} 55%)`, boxShadow: `0 0 10px 2px ${c[i % 5]}` }} />
    </span>)}</Hang></>)
}

/** New Year: gold star garland with stars hanging at different lengths. */
function Stars() {
  return (<><Wire dark={false} /><Hang n={18}>{(i) => (
    <span className="fx-sway flex flex-col items-center" style={{ animationDelay: `${i * 0.3}s`, animationDuration: '3.2s' }}>
      <span className="block w-px bg-amber-400/70" style={{ height: 4 + (i % 3) * 5 }} />
      <svg width={i % 2 ? 12 : 9} height={i % 2 ? 12 : 9} viewBox="0 0 24 24" style={{ filter: 'drop-shadow(0 0 5px #fcd34d)' }}>
        <path d="M12 1l3.1 6.9 7.4.7-5.6 5 1.7 7.4L12 17.2 5.4 21l1.7-7.4-5.6-5 7.4-.7Z" fill={i % 3 ? '#fcd34d' : '#e9d5ff'} />
      </svg>
    </span>)}</Hang></>)
}

/** Thoranam: mango leaves with marigolds (Pongal, Tamil New Year, Vinayagar). */
function Thoranam({ flowers = '#f59e0b' }: { flowers?: string }) {
  return (
    <svg viewBox="0 0 600 26" preserveAspectRatio="none" className="absolute inset-x-0 top-0 h-6 w-full">
      <path d="M0 3H600" stroke="#7c5a12" strokeWidth="1.5" />
      {Array.from({ length: 30 }, (_, i) => {
        const x = i * 20 + 10
        return (
          <g key={i}>
            <path d={`M${x} 3c-6 6-6 15 0 22 6-7 6-16 0-22Z`} fill={i % 2 ? '#15803d' : '#16a34a'} />
            <path d={`M${x} 5v18`} stroke="#14532d" strokeWidth=".6" />
            <circle cx={x + 10} cy="5" r="3.6" fill={i % 3 === 0 ? '#ea580c' : flowers} />
          </g>
        )
      })}
    </svg>
  )
}

/** Diwali / Navaratri: marigold strands and small sky lanterns (aakash kandil). */
function Kandil({ colors }: { colors: string[] }) {
  return (<>
    <svg viewBox="0 0 600 14" preserveAspectRatio="none" className="absolute inset-x-0 top-0 h-3.5 w-full">
      {Array.from({ length: 60 }, (_, i) => <circle key={i} cx={i * 10 + 5} cy={4 + Math.sin(i * 0.9) * 2} r="4" fill={i % 4 === 0 ? '#ea580c' : '#f59e0b'} />)}
    </svg>
    <Hang n={9}>{(i) => (
      <span className="fx-sway mt-2 flex flex-col items-center" style={{ animationDelay: `${i * 0.4}s` }}>
        <span className="block h-1.5 w-px bg-amber-300" />
        <span className="block h-3.5 w-3 rotate-45 rounded-[3px]" style={{ background: colors[i % colors.length], boxShadow: `0 0 12px 3px ${colors[i % colors.length]}aa` }} />
      </span>)}</Hang>
  </>)
}

/** Ramzan: hanging fanoos lanterns and stars. */
function Fanoos() {
  return (<><Wire dark={false} /><Hang n={12}>{(i) => (
    <span className="fx-sway flex flex-col items-center" style={{ animationDelay: `${i * 0.5}s`, animationDuration: '5s' }}>
      <span className="block w-px bg-amber-300/80" style={{ height: 2 + (i % 3) * 4 }} />
      {i % 3 === 1
        ? <svg width="10" height="10" viewBox="0 0 24 24" style={{ filter: 'drop-shadow(0 0 4px #fde68a)' }}><path d="M12 0c1 7 5 11 12 12-7 1-11 5-12 12-1-7-5-11-12-12 7-1 11-5 12-12Z" fill="#fde68a" /></svg>
        : <svg width="10" height="16" viewBox="0 0 10 16"><path d="M2 2h6l2 3-1 8H1L0 5Z" fill="#0f766e" stroke="#e5c07b" strokeWidth=".8" /><ellipse cx="5" cy="8" rx="2" ry="3.4" fill="#fde68a" style={{ filter: 'blur(.6px)' }} /><path d="M3 0h4v2H3zM3 13h4v2H3z" fill="#e5c07b" /></svg>}
    </span>)}</Hang></>)
}

/** Republic / Independence Day: tricolour bunting. */
function Bunting() {
  return (
    <svg viewBox="0 0 600 22" preserveAspectRatio="none" className="absolute inset-x-0 top-0 h-5 w-full">
      <path d="M0 2 Q150 8 300 2 T600 2" fill="none" stroke="#1e3a8a" strokeWidth="1" />
      {Array.from({ length: 40 }, (_, i) => {
        const x = i * 15; const y = 2 + Math.sin((i / 20) * Math.PI) * 3
        return <path key={i} d={`M${x + 1} ${y}h13l-6.5 ${13}Z`} fill={TRI[i % 3]} stroke="rgb(0 0 0 / .12)" strokeWidth=".5" />
      })}
    </svg>
  )
}

/** Holi: paint dripping from the top edge. */
function Drips() {
  return (
    <svg viewBox="0 0 600 24" preserveAspectRatio="none" className="absolute inset-x-0 top-0 h-6 w-full">
      {Array.from({ length: 24 }, (_, i) => {
        const x = i * 25; const len = 6 + rnd(i, 3) * 14; const c = HOLI[i % HOLI.length]
        return (
          <g key={i} style={{ transformOrigin: `${x}px 0`, transformBox: 'view-box', animation: `fx-drip ${3 + rnd(i, 4) * 3}s ease-in-out ${-rnd(i, 5) * 3}s infinite` }}>
            <path d={`M${x} 0h25v3c-6 0-6 ${len} -10 ${len}s-4-${len}-15-${len}Z`} fill={c} />
            <circle cx={x + 15} cy={len + 3} r="2.4" fill={c} />
          </g>
        )
      })}
    </svg>
  )
}

/** Onam: chain of flowers in pookalam colours. */
function FlowerChain() {
  const c = ['#facc15', '#f97316', '#dc2626', '#f8fafc', '#a855f7', '#16a34a']
  return (
    <svg viewBox="0 0 600 16" preserveAspectRatio="none" className="absolute inset-x-0 top-0 h-4 w-full">
      {Array.from({ length: 50 }, (_, i) => (
        <g key={i} transform={`translate(${i * 12 + 6} ${5 + Math.sin(i * 0.7) * 2})`}>
          {[0, 72, 144, 216, 288].map((a) => <ellipse key={a} rx="2" ry="4" transform={`rotate(${a}) translate(0 -3)`} fill={c[i % c.length]} />)}
          <circle r="1.6" fill="#78350f" />
        </g>
      ))}
    </svg>
  )
}

export function TopDecor({ themeKey }: { themeKey: FestivalKey }) {
  const t = FESTIVALS[themeKey]
  const map: Record<FestivalKey, ReactNode> = {
    christmas: <Bulbs />,
    newyear: <Stars />,
    diwali: <Kandil colors={['#f59e0b', '#ef4444', '#fbbf24', '#f97316']} />,
    navaratri: <Kandil colors={NAVA.slice(0, 8)} />,
    pongal: <Thoranam />,
    tamilnewyear: <Thoranam flowers="#facc15" />,
    ganesh: <Thoranam flowers={t.palette.accent} />,
    eid: <Fanoos />,
    republic: <Bunting />,
    independence: <Bunting />,
    holi: <Drips />,
    onam: <FlowerChain />,
  }
  return <div aria-hidden className="fx-layer pointer-events-none absolute inset-x-0 top-0 h-7 overflow-hidden">{map[themeKey]}</div>
}

// ================================================================ background scenes
function Fireworks() {
  const spots = [[12, 18], [82, 14], [64, 32], [28, 42], [90, 50], [45, 12]]
  const cols = ['#fcd34d', '#f472b6', '#a78bfa', '#60a5fa', '#34d399', '#fb923c']
  return (<>{spots.map(([x, y], k) => (
    <svg key={k} viewBox="-60 -60 120 120" className="absolute size-40" style={{ left: `${x}%`, top: `${y}%`, translate: '-50% -50%', animation: `fx-burst 3.6s ease-out ${k * 0.75}s infinite`, opacity: 0 }}>
      {Array.from({ length: 18 }, (_, i) => {
        const a = (i / 18) * Math.PI * 2
        return <g key={i}><line x1={Math.cos(a) * 12} y1={Math.sin(a) * 12} x2={Math.cos(a) * 50} y2={Math.sin(a) * 50} stroke={cols[(i + k) % cols.length]} strokeWidth="2" strokeLinecap="round" /><circle cx={Math.cos(a) * 54} cy={Math.sin(a) * 54} r="2" fill="#fff" /></g>
      })}
    </svg>
  ))}</>)
}

function NightSky({ accent }: { accent: string }) {
  return (<>
    <svg viewBox="0 0 100 100" className="absolute top-[6%] right-[5%] size-36" style={{ filter: `drop-shadow(0 0 28px ${accent})` }}>
      <path d="M62 8a42 42 0 1 0 30 70A48 48 0 1 1 62 8Z" fill={accent} />
    </svg>
    {Array.from({ length: 40 }, (_, i) => (
      <span key={i} className="absolute block rounded-full bg-amber-100" style={{ left: `${rnd(i, 2) * 100}%`, top: `${rnd(i, 3) * 70}%`, width: 1.5 + rnd(i, 4) * 2.5, height: 1.5 + rnd(i, 4) * 2.5, boxShadow: '0 0 6px #fde68a', animation: `fx-twinkle ${2 + rnd(i, 5) * 3}s ease-in-out ${-rnd(i, 6) * 4}s infinite` }} />
    ))}
    {[0, 1].map((k) => (
      <span key={k} className="absolute block h-px w-40 rounded-full" style={{ top: `${10 + k * 22}%`, right: `${20 + k * 25}%`, background: 'linear-gradient(90deg, #fff, transparent)', animation: `fx-shoot 9s ease-in ${k * 4.5}s infinite`, opacity: 0 }} />
    ))}
  </>)
}

function Kites() {
  const kites = [[8, 22, '#ff9933'], [78, 16, '#138808'], [58, 40, '#1e3a8a'], [22, 58, '#ff9933'], [90, 62, '#138808']] as const
  return (<>
    {kites.map(([x, y, c], i) => (
      <svg key={i} viewBox="0 0 40 90" className="absolute h-28 w-12" style={{ left: `${x}%`, top: `${y}%`, animation: `fx-kite ${7 + i}s ease-in-out ${-i * 1.3}s infinite` }}>
        <path d="M20 2 36 22 20 44 4 22Z" fill={c} stroke="rgb(0 0 0 / .2)" />
        <path d="M20 2v42M4 22h32" stroke="rgb(255 255 255 / .6)" strokeWidth=".8" />
        <path d="M20 44c-6 10 6 18 0 28s6 14 0 18" stroke="rgb(0 0 0 / .25)" fill="none" strokeWidth=".8" />
        <path d="M17 50l3 4 3-4Z M17 62l3 4 3-4Z" fill={c} />
      </svg>
    ))}
    <svg viewBox="0 0 1200 60" preserveAspectRatio="none" className="absolute inset-x-0 bottom-0 h-14 w-full opacity-70">
      {TRI.map((c, i) => <path key={c} d={`M0 ${10 + i * 14} C300 ${-6 + i * 14} 600 ${30 + i * 14} 1200 ${8 + i * 14} V${24 + i * 14} C600 ${44 + i * 14} 300 ${8 + i * 14} 0 ${24 + i * 14}Z`} fill={c} />)}
    </svg>
    <svg viewBox="-12 -12 24 24" className="absolute top-1/2 left-1/2 size-[22rem] -translate-1/2 opacity-[.06]" style={{ animation: 'fx-spin 80s linear infinite' }}>
      <circle r="11" fill="none" stroke="#1e3a8a" strokeWidth=".8" />
      {Array.from({ length: 24 }, (_, i) => <line key={i} x2={Math.cos((i / 24) * Math.PI * 2) * 11} y2={Math.sin((i / 24) * Math.PI * 2) * 11} stroke="#1e3a8a" strokeWidth=".3" />)}
    </svg>
  </>)
}

function Splats() {
  return (<>{Array.from({ length: 10 }, (_, i) => {
    const c = HOLI[i % HOLI.length]; const s = 90 + rnd(i, 2) * 160
    return (
      <svg key={i} viewBox="-50 -50 100 100" className="absolute" style={{ width: s, height: s, left: `${rnd(i, 3) * 92}%`, top: `${rnd(i, 4) * 85}%`, translate: '-50% -50%', animation: `fx-pop ${5 + rnd(i, 5) * 4}s ease-out ${-rnd(i, 6) * 8}s infinite`, opacity: 0 }}>
        <circle r="26" fill={c} opacity=".55" style={{ filter: 'blur(4px)' }} />
        {Array.from({ length: 9 }, (_, k) => { const a = (k / 9) * Math.PI * 2 + i; const d = 28 + rnd(k + i, 7) * 18; return <circle key={k} cx={Math.cos(a) * d} cy={Math.sin(a) * d} r={2 + rnd(k, i) * 5} fill={c} opacity=".7" /> })}
      </svg>
    )
  })}</>)
}

function Snowdrift() {
  return (<>
    {Array.from({ length: 14 }, (_, i) => (
      <span key={i} className="absolute block rounded-full bg-white/70" style={{ left: `${rnd(i, 2) * 100}%`, top: 0, width: 10 + rnd(i, 3) * 18, height: 10 + rnd(i, 3) * 18, filter: 'blur(3px)', '--dx': `${(rnd(i, 4) - 0.5) * 120}px`, animation: `fx-fall ${16 + rnd(i, 5) * 12}s linear ${-rnd(i, 6) * 20}s infinite` } as V} />
    ))}
    <svg viewBox="0 0 1200 80" preserveAspectRatio="none" className="absolute inset-x-0 bottom-0 h-16 w-full" style={{ filter: 'drop-shadow(0 -6px 12px rgb(255 255 255 / .5))' }}>
      <path d="M0 50 C120 20 220 60 360 38 S620 18 760 44 S1020 26 1200 40 V80 H0Z" fill="#f8fafc" opacity=".9" />
      <path d="M0 64 C160 44 300 72 480 56 S820 48 1000 62 S1140 54 1200 58 V80 H0Z" fill="#e2e8f0" />
    </svg>
  </>)
}

function DiyaRow({ glow }: { glow: string }) {
  return (<>
    {Array.from({ length: 8 }, (_, i) => (
      <span key={i} className="absolute block rounded-full" style={{ left: `${rnd(i, 2) * 100}%`, top: `${20 + rnd(i, 3) * 60}%`, width: 120 + rnd(i, 4) * 120, height: 120 + rnd(i, 4) * 120, translate: '-50% -50%', background: `radial-gradient(circle, ${glow}55, transparent 70%)`, animation: `fx-twinkle ${5 + rnd(i, 5) * 4}s ease-in-out ${-rnd(i, 6) * 5}s infinite` }} />
    ))}
    <div className="absolute inset-x-0 bottom-0 flex justify-around px-6 pb-1">
      {Array.from({ length: 11 }, (_, i) => (
        <svg key={i} viewBox="-24 0 48 44" className="h-10 w-11">
          <circle cy="16" r="14" fill="#fcd34d" opacity=".25" style={{ filter: 'blur(5px)' }} />
          <g className="fx-flame" style={{ animationDelay: `${i * 0.21}s` }}><path d="M0 4c5 7 6 12 0 18-6-6-5-11 0-18Z" fill="#fbbf24" /><path d="M0 11c2 3 2 6 0 9-2-3-2-6 0-9Z" fill="#fff7c2" /></g>
          <path d="M-20 24h40c-3 12-11 18-20 18s-17-6-20-18Z" fill="#b45309" /><path d="M-20 24h40" stroke="#fcd34d" strokeWidth="2" />
        </svg>
      ))}
    </div>
  </>)
}

function Garba() {
  return (<>
    <svg viewBox="-60 -60 120 120" className="absolute top-[8%] right-[4%] size-52 opacity-80" style={{ animation: 'fx-spin 24s linear infinite' }}>
      {NAVA.map((c, i) => { const a = (i / 9) * Math.PI * 2; return <circle key={i} cx={Math.cos(a) * 46} cy={Math.sin(a) * 46} r="7" fill={c} style={{ filter: `drop-shadow(0 0 6px ${c})`, animation: `fx-twinkle 2.4s ease-in-out ${i * 0.27}s infinite`, transformBox: 'fill-box', transformOrigin: 'center' }} /> })}
      <circle r="30" fill="none" stroke="#fbbf24" strokeDasharray="2 5" strokeWidth="1.5" />
    </svg>
    {[[10, 70, 25], [86, 74, -25]].map(([x, y, r], i) => (
      <svg key={i} viewBox="0 0 60 60" className="absolute size-24" style={{ left: `${x}%`, top: `${y}%`, rotate: `${r}deg`, animation: `fx-sway 1.6s ease-in-out ${i * 0.8}s infinite` }}>
        <path d="M8 52 52 8" stroke="#fbbf24" strokeWidth="5" strokeLinecap="round" /><path d="M8 8l44 44" stroke="#be123c" strokeWidth="5" strokeLinecap="round" />
      </svg>
    ))}
    <span className="absolute inset-0 block" style={{ animation: 'fx-nine 18s linear infinite', mixBlendMode: 'soft-light' }} />
  </>)
}

function Sunrise({ kolam }: { kolam: string }) {
  return (<>
    <svg viewBox="-100 -100 200 200" className="absolute -top-24 -right-24 size-[26rem] opacity-70" style={{ animation: 'fx-spin 50s linear infinite' }}>
      {Array.from({ length: 24 }, (_, i) => <path key={i} transform={`rotate(${i * 15})`} d="M-4 -40 0 -98 4 -40Z" fill="#fbbf24" opacity={i % 2 ? 0.35 : 0.6} />)}
      <circle r="36" fill="#fbbf24" style={{ filter: 'drop-shadow(0 0 30px #f59e0b)' }} />
    </svg>
    <svg viewBox="0 0 120 120" className="absolute bottom-[3%] left-[2%] size-56 opacity-50">
      {Array.from({ length: 7 }, (_, r) => Array.from({ length: 7 }, (_, c) => <circle key={`${r}-${c}`} cx={12 + c * 16} cy={12 + r * 16} r="1.8" fill={kolam} />))}
      {[0, 1, 2, 3].map((k) => <path key={k} transform={`rotate(${k * 90} 60 60)`} d="M60 12c22 0 22 24 0 24s-22 24 0 24" fill="none" stroke={kolam} strokeWidth="1.4" />)}
      <circle cx="60" cy="60" r="20" fill="none" stroke={kolam} strokeWidth="1.4" />
    </svg>
  </>)
}

function BigPookalam() {
  const rings = ['#facc15', '#f97316', '#dc2626', '#fde047', '#16a34a', '#f8fafc', '#a855f7']
  return (
    <svg viewBox="0 0 140 140" className="absolute -right-24 -bottom-24 size-[30rem] opacity-60" style={{ animation: 'fx-spin 90s linear infinite' }}>
      {rings.map((c, i) => <circle key={i} cx="70" cy="70" r={66 - i * 9} fill={c} />)}
      {Array.from({ length: 16 }, (_, i) => <path key={i} transform={`rotate(${i * 22.5} 70 70)`} d="M70 6c8 10 8 20 0 30-8-10-8-20 0-30Z" fill="#7c2d12" opacity=".45" />)}
      <circle cx="70" cy="70" r="7" fill="#fff" />
    </svg>
  )
}

function Mandala({ color }: { color: string }) {
  return (
    <svg viewBox="-100 -100 200 200" className="absolute top-1/2 left-1/2 size-[34rem] -translate-1/2 opacity-[.12]" style={{ animation: 'fx-spin 120s linear infinite' }}>
      {[90, 70, 50, 30].map((r, k) => <g key={r}>{Array.from({ length: 12 + k * 4 }, (_, i) => <path key={i} transform={`rotate(${(i * 360) / (12 + k * 4)})`} d={`M0 ${-r}c${r / 6} ${r / 5} ${r / 6} ${r / 2.5} 0 ${r / 2}c${-r / 6} ${-r / 10} ${-r / 6} ${-r / 3} 0 ${-r / 2}Z`} fill={color} />)}</g>)}
      <circle r="12" fill={color} />
    </svg>
  )
}

/** Large background scene for the active festival. Position it with className (fixed for the app, absolute for cards). */
export function FestiveScene({ themeKey, className, compact }: { themeKey: FestivalKey; className?: string; compact?: boolean }) {
  const t = FESTIVALS[themeKey]
  const map: Record<FestivalKey, ReactNode> = {
    christmas: <Snowdrift />,
    newyear: <Fireworks />,
    diwali: <DiyaRow glow={t.palette.glow} />,
    navaratri: <Garba />,
    holi: <Splats />,
    eid: <NightSky accent={t.palette.accent} />,
    republic: <Kites />,
    independence: <Kites />,
    pongal: <Sunrise kolam="#b45309" />,
    tamilnewyear: <Sunrise kolam="#15803d" />,
    onam: <BigPookalam />,
    ganesh: <Mandala color={t.palette.accent} />,
  }
  // compact: half-size scene for small surfaces (cards, banners)
  return (
    <div aria-hidden className={cn('fx-layer pointer-events-none overflow-hidden', className)}>
      {compact ? <div className="absolute top-0 left-0 h-[200%] w-[200%] origin-top-left scale-50">{map[themeKey]}</div> : map[themeKey]}
    </div>
  )
}
