/* Non-component helpers for the Records module (kept separate so component files stay fast-refresh friendly). */
import { useQuery } from '@tanstack/react-query'
import { format } from 'date-fns'
import { Briefcase, Camera, FileSignature, FileText, Fingerprint, GraduationCap, Home, IdCard, Landmark, Mail } from 'lucide-react'
import { api, ApiError, refreshSession, tokenStore } from '../../lib/api'
import { toDate } from '../../lib/utils'
import type { Tone } from '../../components/ui'
import type { BgvStatus, CandidateListItem, CandidateStage, DocumentChecklist, InterviewStatus, JobOpening } from '../../lib/types/records'

// ---------------------------------------------------------------- files & auth
export const MAX_FILE_BYTES = 10 * 1024 * 1024
export const ALLOWED_EXT = ['pdf', 'jpg', 'jpeg', 'png', 'webp', 'doc', 'docx']
export const ACCEPT = ALLOWED_EXT.map((e) => '.' + e).join(',')

export function fmtBytes(n: number | null | undefined) {
  const b = n ?? 0
  if (b < 1024) return `${b} B`
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(b < 10 * 1024 ? 1 : 0)} KB`
  return `${(b / 1024 / 1024).toFixed(1)} MB`
}

/** Client-side pre-check (the server validates again, including file signatures). */
export function validateFiles(files: File[]): string | null {
  for (const f of files) {
    const ext = f.name.split('.').pop()?.toLowerCase() ?? ''
    if (!ALLOWED_EXT.includes(ext)) return `${f.name}: only PDF, JPG, PNG, WEBP, DOC or DOCX files are allowed.`
    if (f.size > MAX_FILE_BYTES) return `${f.name}: files must be 10 MB or smaller.`
    if (f.size === 0) return `${f.name}: the file is empty.`
  }
  return null
}

/** Authorised binary fetch (same token + refresh-on-401 behaviour as lib/api.ts). */
export async function fetchBlob(url: string): Promise<Blob> {
  const go = () => {
    const t = tokenStore.get()
    return fetch(url, { headers: t ? { Authorization: `Bearer ${t}` } : {}, credentials: 'same-origin' })
  }
  let res = await go()
  if (res.status === 401 && (await refreshSession())) res = await go()
  if (!res.ok) {
    let msg = res.statusText || 'Could not load the file'
    try { const p = await res.json(); msg = p.detail ?? p.title ?? msg } catch { /* not JSON */ }
    throw new ApiError(res.status, msg)
  }
  return res.blob()
}

export const bgvTone: Record<BgvStatus, Tone> = { Initiated: 'blue', InProgress: 'violet', Clear: 'green', Discrepancy: 'amber', Failed: 'red' }
export const bgvLabel: Record<BgvStatus, string> = { Initiated: 'Initiated', InProgress: 'In progress', Clear: 'Clear', Discrepancy: 'Discrepancy', Failed: 'Failed' }

export const stageTone: Record<CandidateStage, Tone> = {
  Applied: 'gray', Screening: 'blue', Interview: 'violet', Offered: 'amber', Hired: 'green', Rejected: 'red', Withdrawn: 'gray',
}
export const stageColor: Record<CandidateStage, string> = {
  Applied: '#64748b', Screening: '#0ea5e9', Interview: '#8b5cf6', Offered: '#f59e0b', Hired: '#10b981', Rejected: '#f43f5e', Withdrawn: '#94a3b8',
}

export const ivLabel: Record<InterviewStatus, string> = { Scheduled: 'Scheduled', Attended: 'Attended', NotAttended: 'No-show', Hold: 'On hold', Postponed: 'Postponed', Cancelled: 'Cancelled' }

export const modeLabel = { InPerson: 'In-person', Video: 'Video', Phone: 'Phone' } as const
export const sourceLabel = { Referral: 'Referral', Portal: 'Job portal', Campus: 'Campus', WalkIn: 'Walk-in', Website: 'Website' } as const

export function docTypeIcon(name: string) {
  const n = name.toLowerCase()
  if (n.includes('aadhaar')) return <Fingerprint />
  if (n.includes('pan')) return <IdCard />
  if (n.includes('photo')) return <Camera />
  if (n.includes('education')) return <GraduationCap />
  if (n.includes('experience') || n.includes('relieving')) return <Briefcase />
  if (n.includes('offer') || n.includes('appointment')) return <Mail />
  if (n.includes('bank')) return <Landmark />
  if (n.includes('nda')) return <FileSignature />
  if (n.includes('address')) return <Home />
  return <FileText />
}

// ---------------------------------------------------------------- document checklist (self or HR view)
export const useChecklist = (employeeId?: number) => useQuery({
  queryKey: ['records', 'documents', employeeId ?? 'me'],
  queryFn: () => api.get<DocumentChecklist>(`/api/documents${employeeId ? `?employeeId=${employeeId}` : ''}`),
})

export function uploadDocuments(args: { employeeId?: number; documentTypeId: number; files: File[] }) {
  const fd = new FormData()
  if (args.employeeId) fd.append('employeeId', String(args.employeeId))
  fd.append('documentTypeId', String(args.documentTypeId))
  args.files.forEach((f) => fd.append('files', f, f.name))
  return api.post<{ ids: number[] }>('/api/documents/upload', fd)
}

export const money = (n: number | null | undefined) =>
  n == null ? '—' : n >= 100000 ? `₹${(n / 100000).toFixed(n % 100000 === 0 ? 0 : 1)}L` : `₹${n.toLocaleString('en-IN')}`

export const chartTick = { fill: 'var(--color-muted)', fontSize: 11 }

export const toLocalInput = (iso: string | null | undefined) => { const d = toDate(iso); return d ? format(d, "yyyy-MM-dd'T'HH:mm") : '' }
export const fromLocalInput = (v: string) => new Date(v).toISOString()

export const useOpenings = (enabled = true) =>
  useQuery({ queryKey: ['records', 'recruitment', 'openings'], queryFn: () => api.get<JobOpening[]>('/api/recruitment/openings'), enabled, staleTime: 30_000 })
export const useCandidates = (enabled = true) =>
  useQuery({ queryKey: ['records', 'recruitment', 'candidates'], queryFn: () => api.get<CandidateListItem[]>('/api/recruitment/candidates'), enabled })
