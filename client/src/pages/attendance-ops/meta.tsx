/* Non-component exports for the AttendanceOps pages (kept apart from components.tsx for fast refresh). */
import type { ReactNode } from 'react'
import { Briefcase, Fingerprint, MoonStar, Sunrise } from 'lucide-react'
import type { AttendanceRequest, AttendanceRequestType } from '../../lib/types/attendance-ops'
import { fmtClock } from '../../lib/utils'

// ---------------- request type metadata ----------------
export const REQUEST_TYPES: { value: AttendanceRequestType; label: string; short: string; hint: string; icon: ReactNode; tile: string; color: string }[] = [
  { value: 'OnDuty', label: 'On duty', short: 'OD', hint: 'Working away from office — client / vendor / bank visit', icon: <Briefcase />, tile: 'from-sky-400 to-blue-600', color: '#0ea5e9' },
  { value: 'LateComing', label: 'Late coming', short: 'Late', hint: 'Inform a late arrival — approval waives the late mark', icon: <Sunrise />, tile: 'from-amber-400 to-orange-500', color: '#f59e0b' },
  { value: 'LateSitting', label: 'Late sitting', short: 'Late sit', hint: 'Worked well beyond shift end (overtime)', icon: <MoonStar />, tile: 'from-fuchsia-500 to-purple-600', color: '#a855f7' },
  { value: 'MissedPunch', label: 'Missed punch', short: 'Punch', hint: 'Forgot to clock in or out', icon: <Fingerprint />, tile: 'from-emerald-400 to-teal-600', color: '#10b981' },
]
export const typeMeta = (t: AttendanceRequestType) => REQUEST_TYPES.find((x) => x.value === t) ?? REQUEST_TYPES[0]

/** One-line description of the type-specific details of a request. */
export function requestDetail(r: AttendanceRequest): string {
  switch (r.type) {
    case 'OnDuty': return `${fmtClock(r.fromTime)} – ${fmtClock(r.toTime)} · ${r.place ?? ''}`
    case 'LateComing': return `Expected ${fmtClock(r.expectedArrival)} · informed at ${fmtClock(r.informedAt)}`
    case 'LateSitting': return `Worked till ${fmtClock(r.workedTill)} · next day by ${fmtClock(r.nextDayReporting)} · ${r.reasonCategory ?? ''}`
    case 'MissedPunch': return `Missing ${r.missingPunch === 'In' ? 'in' : 'out'}-punch · actual ${fmtClock(r.actualTime)}`
  }
}

// ---------------- helpers ----------------
/** "HH:mm" → "HH:mm:00" for TimeOnly API fields. */
export const t5 = (t: string) => (t ? (t.length === 5 ? `${t}:00` : t) : null)
export const hm = (t: string | null | undefined) => (t ? t.slice(0, 5) : '')
export const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m }
export function fmtMins(m: number | null | undefined) {
  const v = Math.max(0, Math.round(m ?? 0))
  const h = Math.floor(v / 60)
  return h ? `${h}h ${String(v % 60).padStart(2, '0')}m` : `${v}m`
}
export const fmtNum = (n: number | null | undefined) => (n == null ? '–' : Number.isInteger(n) ? String(n) : n.toFixed(1))

