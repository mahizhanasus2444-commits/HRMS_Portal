/* Non-component helpers shared by the Work module pages: constants, labels, colours and data hooks. */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '../../lib/api'
import type { HdCatalog, HdStatus, RcaStatus, WorkTaskCategory, WorkTaskPriority, WorkTaskStatus } from '../../lib/types/work'
import { isoDate } from '../../lib/utils'

// ---------------- Charts ----------------
/** Categorical order validated for CVD separation (same as Reports). */
export const PALETTE = ['var(--color-brand-500)', '#14b8a6', '#f59e0b', '#8b5cf6', '#0ea5e9', '#ec4899']
export const OTHER = '#64748b'
export const axisTick = { fill: 'var(--color-muted)', fontSize: 11 }

// ---------------- Labels & colours ----------------
export const hdStatusLabel = (s: HdStatus) => (s === 'InProgress' ? 'In progress' : s === 'OnHold' ? 'On hold' : s)
export const taskStatusLabel = (s: WorkTaskStatus) =>
  ({ YetToStart: 'Yet to start', InProgress: 'In progress', HoldByClient: 'Hold · client', HoldInternal: 'Hold · internal', Completed: 'Completed', Closed: 'Closed' })[s]
export const rcaStatusLabel = (s: RcaStatus) => (s === 'YetToConclude' ? 'Yet to conclude' : s)

export const taskStatusColor: Record<WorkTaskStatus, string> = {
  YetToStart: '#94a3b8', InProgress: '#0ea5e9', HoldByClient: '#f59e0b', HoldInternal: '#fb923c', Completed: '#10b981', Closed: '#8b5cf6',
}
export const hdTeamColor: Record<string, string> = { Infra: PALETTE[0], Application: PALETTE[1], HR: PALETTE[2], Admin: PALETTE[3], Facilities: PALETTE[4] }

/** Hours formatter ("7.5h"). */
export const hrs = (n: number | null | undefined) => `${Number(n ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 1 })}h`

// ---------------- Task enums ----------------
export const TASK_STATUSES: WorkTaskStatus[] = ['YetToStart', 'InProgress', 'HoldByClient', 'HoldInternal', 'Completed', 'Closed']
export const TASK_PRIORITIES: WorkTaskPriority[] = ['Critical', 'Important', 'General']
export const TASK_CATEGORIES: WorkTaskCategory[] = [
  'Beta', 'BugFixing', 'ChangeRequirement', 'DailyJob', 'Demo', 'Design', 'FutureRequirement', 'Incident', 'Maintenance', 'Planning', 'Release', 'Support', 'Tuning', 'UrgentRequirement',
]

// ---------------- Hooks ----------------
export const useHdCatalog = () =>
  useQuery({ queryKey: ['work', 'helpdesk', 'catalog'], queryFn: () => api.get<HdCatalog>('/api/helpdesk/catalog'), staleTime: 30 * 60_000 })

/** Current moment and local date, captured once per mount so render stays pure. */
export function useNow() {
  const [now] = useState(() => new Date())
  return { now, today: isoDate(now) }
}
