import { useQuery } from '@tanstack/react-query'
import { format } from 'date-fns'
import { api } from '../../lib/api'
import type { Tone } from '../../components/ui'
import type {
  ClientMeetingStatus, DemoStage, HealthCheckStatus, ReleaseStage, SupportMeta, SupportPriority, SupportStatus, SupportTrackStatus,
} from '../../lib/types/support'
import { humanize, toDate } from '../../lib/utils'

export const useSupportMeta = () =>
  useQuery({ queryKey: ['support', 'meta'], queryFn: () => api.get<SupportMeta>('/api/support/meta'), staleTime: 60_000 })

export const statusTone: Record<SupportStatus, Tone> = {
  YetToStart: 'gray', Pending: 'amber', InProcess: 'blue', OnTesting: 'violet', Hold: 'gray', NeedClarity: 'amber', ClientPending: 'amber',
  SupplierPending: 'amber', UnderObservation: 'brand', Invalid: 'gray', Completed: 'green', Closed: 'green',
}
export const statusColor: Record<SupportStatus, string> = {
  YetToStart: '#94a3b8', Pending: '#f59e0b', InProcess: '#0ea5e9', OnTesting: '#8b5cf6', Hold: '#64748b', NeedClarity: '#f97316',
  ClientPending: '#eab308', SupplierPending: '#d97706', UnderObservation: '#6366f1', Invalid: '#cbd5e1', Completed: '#10b981', Closed: '#059669',
}
export const priorityTone: Record<SupportPriority, Tone> = { Critical: 'red', Important: 'amber', General: 'gray' }
export const trackTone: Record<SupportTrackStatus, Tone> = { NotStarted: 'gray', InProgress: 'blue', OnHold: 'amber', Done: 'green' }
export const stageTone: Record<ReleaseStage, Tone> = { Requested: 'amber', Approved: 'blue', Released: 'green', Rejected: 'red', Cancelled: 'gray' }
export const meetingTone: Record<ClientMeetingStatus, Tone> = { Scheduled: 'blue', Completed: 'green', Cancelled: 'gray', Postponed: 'amber' }
export const demoTone: Record<DemoStage, Tone> = { Scheduled: 'blue', Done: 'violet', FollowUp: 'amber', Won: 'green', Lost: 'red' }
export const healthTone: Record<HealthCheckStatus, Tone> = { OK: 'green', Issue: 'red', Skipped: 'gray' }
export const LEVEL_COLORS = { L1: '#0ea5e9', L2: '#8b5cf6', L3: '#f59e0b', L4: '#ef4444' } as const

export const label = (s: string | null | undefined) => {
  if (!s) return ''
  const map: Record<string, string> = {
    YetToStart: 'Yet to start', InProcess: 'In process', OnTesting: 'On testing', NeedClarity: 'Need clarity', ClientPending: 'Client pending',
    SupplierPending: 'Supplier pending', UnderObservation: 'Under observation', LiveIssue: 'Live issue', VideoCall: 'Video call', WhatsApp: 'WhatsApp',
    ReRelease: 'Re-release', BackOffice: 'Back office', FollowUp: 'Follow-up', NotStarted: 'Not started', InProgress: 'In progress', OnHold: 'On hold',
    DB: 'DB', API: 'API', QA: 'QA', BA: 'BA', B2B: 'B2B', B2C: 'B2C', OK: 'OK',
  }
  return map[s] ?? humanize(s)
}

export const hours = (mins: number | null | undefined) => {
  if (mins == null) return '—'
  const h = mins / 60
  if (h < 1) return `${Math.round(mins)}m`
  if (h < 48) return `${h.toFixed(h < 10 ? 1 : 0)}h`
  return `${(h / 24).toFixed(1)}d`
}

/** UTC ISO → value for <input type="datetime-local"> in the browser's local time. */
export const toLocalInput = (v: string | null | undefined) => {
  const d = toDate(v)
  return d ? format(d, "yyyy-MM-dd'T'HH:mm") : ''
}
export const nowLocalInput = () => format(new Date(), "yyyy-MM-dd'T'HH:mm")
/** "HH:mm:ss" → "HH:mm" for <input type="time">. */
export const hm = (t: string | null | undefined) => (t ? t.slice(0, 5) : '')
export const toMinutes = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m }

export const inr = (n: number | null | undefined) =>
  n == null ? '—' : n >= 1e7 ? `₹${(n / 1e7).toFixed(2)} Cr` : n >= 1e5 ? `₹${(n / 1e5).toFixed(1)} L` : `₹${n.toLocaleString('en-IN')}`

export const axisTick = { fill: 'var(--color-muted)', fontSize: 11 }
export const BRAND = 'var(--color-brand-500)'
