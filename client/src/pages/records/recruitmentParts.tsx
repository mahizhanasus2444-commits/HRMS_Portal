/* Recruitment building blocks shared by /recruitment and /recruitment/interviews. */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { format } from 'date-fns'
import { toast } from 'sonner'
import {
  ArrowRight, Briefcase, CalendarClock, CalendarPlus, Eye, FileText, GraduationCap, Mail, MapPin, MessageSquareText, Pencil, Phone, Trash2, Video,
  UserRound, Users,
} from 'lucide-react'
import { api } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { useAction, useDepartments, useDesignations, useEmployeeLookup } from '../../lib/queries'
import { ago, cn, fmtDate, toDate } from '../../lib/utils'
import {
  Avatar, Badge, Button, ConfirmDialog, Drawer, EmptyState, ErrorState, Field, Input, Menu, MenuItem, Modal, Select, Skeleton, Textarea,
} from '../../components/ui'
import type { EmploymentType, Gender } from '../../lib/types'
import type {
  CandidateDetail, CandidateStage, InterviewMode, InterviewResult, InterviewStatus, JobOpening, JobOpeningStatus, UpsertCandidate,
  UpsertInterview, UpsertOpening, Interview,
} from '../../lib/types/records'
import { INTERVIEW_STATUSES, SOURCES, STAGES } from '../../lib/types/records'
import { Dropzone, FilePreviewDrawer, InterviewStatusBadge, KV, ResultBadge, StageBadge, Stars, type PreviewTarget } from './components'
import { fmtBytes, fromLocalInput, ivLabel, modeLabel, money, sourceLabel, stageColor, toLocalInput, useCandidates, useOpenings, validateFiles } from './lib'

const num = (v: string) => (v.trim() === '' ? null : Number(v))

const RC = [['records', 'recruitment']]

export function ModeIcon({ mode, className }: { mode: InterviewMode; className?: string }) {
  const c = cn('size-3.5', className)
  return mode === 'Video' ? <Video className={c} /> : mode === 'Phone' ? <Phone className={c} /> : <MapPin className={c} />
}

// ---------------------------------------------------------------- move stage
export function MoveStageModal({ candidate, stage, onClose }: { candidate: { id: number; name: string; stage: CandidateStage }; stage: CandidateStage; onClose: () => void }) {
  const [note, setNote] = useState('')
  const needsNote = stage === 'Rejected' || stage === 'Withdrawn'
  const move = useAction(() => api.post(`/api/recruitment/candidates/${candidate.id}/stage`, { stage, note: note.trim() || null }), {
    success: `${candidate.name} moved to ${stage}`, invalidate: RC, onSuccess: onClose,
  })
  return (
    <Modal open onClose={onClose} size="sm" title={`Move to ${stage}`}
      description={<span className="flex items-center gap-2"><StageBadge stage={candidate.stage} /><ArrowRight className="size-3.5" /><StageBadge stage={stage} /></span>}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button variant={needsNote ? 'danger' : 'primary'} loading={move.isPending} disabled={needsNote && !note.trim()} onClick={() => move.mutate()}>Move</Button></>}>
      <Field label={needsNote ? 'Reason' : 'Note'} required={needsNote} error={move.error?.field('note')}>
        <Textarea autoFocus value={note} onChange={(e) => setNote(e.target.value)} placeholder={needsNote ? 'Required' : 'Optional — shown in the timeline'} />
      </Field>
    </Modal>
  )
}

/** Move-to menu items for a candidate. */
export function StageMenuItems({ current, onPick }: { current: CandidateStage; onPick: (s: CandidateStage) => void }) {
  return <>{STAGES.filter((s) => s !== current).map((s) => (
    <MenuItem key={s} onClick={() => onPick(s)} danger={s === 'Rejected'}><span className="size-2 rounded-full" style={{ background: stageColor[s] }} />{s}</MenuItem>
  ))}</>
}

// ---------------------------------------------------------------- interview scheduling
function defaultSlot() { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(11, 0, 0, 0); return format(d, "yyyy-MM-dd'T'HH:mm") }
export function ScheduleInterviewModal({ candidateId, interview, onClose }: { candidateId?: number; interview?: Interview | (CandidateDetail['interviews'][number] & { candidateId: number }); onClose: () => void }) {
  const emps = useEmployeeLookup()
  const cands = useCandidates(!candidateId && !interview)
  const [f, setF] = useState(() => ({
    candidateId: String(interview?.candidateId ?? candidateId ?? ''), roundName: interview?.roundName ?? 'Technical round 1',
    scheduledAt: interview ? toLocalInput(interview.scheduledAt) : defaultSlot(), durationMinutes: String(interview?.durationMinutes ?? 45),
    interviewerId: String(interview?.interviewerId ?? ''), mode: (interview?.mode ?? 'Video') as InterviewMode, locationOrLink: interview?.locationOrLink ?? '',
    status: (interview?.status ?? 'Scheduled') as InterviewStatus,
  }))
  const save = useAction(() => {
    const body: UpsertInterview = {
      candidateId: Number(f.candidateId), roundName: f.roundName, scheduledAt: fromLocalInput(f.scheduledAt), durationMinutes: Number(f.durationMinutes),
      interviewerId: Number(f.interviewerId), mode: f.mode, locationOrLink: f.locationOrLink || null, status: interview ? f.status : null,
    }
    return interview ? api.put(`/api/recruitment/interviews/${interview.id}`, body) : api.post('/api/recruitment/interviews', body)
  }, { success: interview ? 'Interview updated' : 'Interview scheduled — the interviewer has been notified', invalidate: RC, onSuccess: onClose })
  const valid = f.candidateId && f.interviewerId && f.scheduledAt && f.roundName.trim()
  return (
    <Modal open onClose={onClose} title={interview ? 'Edit interview' : 'Schedule interview'} size="lg"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button icon={<CalendarPlus className="size-4" />} loading={save.isPending} disabled={!valid} onClick={() => save.mutate()}>{interview ? 'Save' : 'Schedule'}</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        {!candidateId && !interview && (
          <Field label="Candidate" required className="sm:col-span-2" error={save.error?.field('candidateId')}>
            <Select value={f.candidateId} onChange={(e) => setF({ ...f, candidateId: e.target.value })}>
              <option value="">Select candidate…</option>
              {cands.data?.filter((c) => !['Hired', 'Rejected', 'Withdrawn'].includes(c.stage)).map((c) => <option key={c.id} value={c.id}>{c.name} · {c.opening ?? 'No opening'} · {c.stage}</option>)}
            </Select>
          </Field>
        )}
        <Field label="Round" required error={save.error?.field('roundName')}>
          <Input list="iv-rounds" value={f.roundName} onChange={(e) => setF({ ...f, roundName: e.target.value })} />
          <datalist id="iv-rounds">{['Technical round 1', 'Technical round 2', 'Managerial round', 'HR round', 'Culture fit'].map((r) => <option key={r} value={r} />)}</datalist>
        </Field>
        <Field label="Interviewer" required error={save.error?.field('interviewerId')}>
          <Select value={f.interviewerId} onChange={(e) => setF({ ...f, interviewerId: e.target.value })}>
            <option value="">Select employee…</option>
            {emps.data?.map((e) => <option key={e.id} value={e.id}>{e.name} · {e.designation}</option>)}
          </Select>
        </Field>
        <Field label="Date & time" required error={save.error?.field('scheduledAt')}><Input type="datetime-local" value={f.scheduledAt} onChange={(e) => setF({ ...f, scheduledAt: e.target.value })} /></Field>
        <Field label="Duration" error={save.error?.field('durationMinutes')}>
          <Select value={f.durationMinutes} onChange={(e) => setF({ ...f, durationMinutes: e.target.value })}>
            {[30, 45, 60, 90, 120].map((m) => <option key={m} value={m}>{m} minutes</option>)}
          </Select>
        </Field>
        <Field label="Mode">
          <Select value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value as InterviewMode })}>
            {(Object.keys(modeLabel) as InterviewMode[]).map((m) => <option key={m} value={m}>{modeLabel[m]}</option>)}
          </Select>
        </Field>
        <Field label={f.mode === 'Video' ? 'Meeting link' : f.mode === 'Phone' ? 'Phone details' : 'Location'}>
          <Input value={f.locationOrLink} onChange={(e) => setF({ ...f, locationOrLink: e.target.value })} placeholder={f.mode === 'Video' ? 'https://…' : f.mode === 'InPerson' ? 'Meeting room' : ''} />
        </Field>
        {interview && (
          <Field label="Status">
            <Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as InterviewStatus })}>
              {INTERVIEW_STATUSES.map((s) => <option key={s} value={s}>{ivLabel[s]}</option>)}
            </Select>
          </Field>
        )}
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------- feedback
export function FeedbackModal({ interview, candidateName, onClose }: {
  interview: { id: number; roundName: string; status: InterviewStatus; feedback: string | null; rating: number | null; result: InterviewResult }; candidateName: string; onClose: () => void }) {
  const [f, setF] = useState({
    status: (interview.status === 'Scheduled' ? 'Attended' : interview.status) as InterviewStatus, feedback: interview.feedback ?? '',
    rating: interview.rating ?? 0, result: interview.result,
  })
  const save = useAction(() => api.post(`/api/recruitment/interviews/${interview.id}/feedback`, { status: f.status, feedback: f.feedback || null, rating: f.rating || null, result: f.result }), {
    success: 'Feedback submitted', invalidate: RC, onSuccess: onClose,
  })
  return (
    <Modal open onClose={onClose} title="Interview feedback" description={`${interview.roundName} · ${candidateName}`}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} onClick={() => save.mutate()}>Submit feedback</Button></>}>
      <div className="space-y-4">
        <Field label="Attendance">
          <Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as InterviewStatus })}>
            {INTERVIEW_STATUSES.map((s) => <option key={s} value={s}>{ivLabel[s]}</option>)}
          </Select>
        </Field>
        <div>
          <div className="mb-1.5 text-xs font-medium text-muted">Result</div>
          <div className="grid grid-cols-3 gap-2">
            {(['Pass', 'Pending', 'Fail'] as InterviewResult[]).map((r) => (
              <button key={r} type="button" onClick={() => setF({ ...f, result: r })}
                className={cn('cursor-pointer rounded-xl border px-3 py-2 text-sm font-semibold transition-all',
                  f.result === r ? (r === 'Pass' ? 'border-emerald-500 bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300' : r === 'Fail' ? 'border-rose-500 bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300' : 'border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-500/10 dark:text-brand-200') : 'border-border hover:border-brand-300')}>
                {r === 'Pending' ? 'Undecided' : r}
              </button>
            ))}
          </div>
        </div>
        <div>
          <div className="mb-1.5 text-xs font-medium text-muted">Rating</div>
          <Stars size="md" value={f.rating} onChange={(v) => setF({ ...f, rating: v })} />
        </div>
        <Field label="Feedback" error={save.error?.field('feedback')}>
          <Textarea rows={5} value={f.feedback} onChange={(e) => setF({ ...f, feedback: e.target.value })} placeholder="Strengths, gaps, recommendation…" />
        </Field>
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------- candidate drawer
export function CandidateDrawer({ id, onClose, onEdit }: { id: number; onClose: () => void; onEdit?: (c: CandidateDetail) => void }) {
  const q = useQuery({ queryKey: ['records', 'recruitment', 'candidate', id], queryFn: () => api.get<{ candidate: CandidateDetail; canManage: boolean }>(`/api/recruitment/candidates/${id}`) })
  const [move, setMove] = useState<CandidateStage | null>(null)
  const [schedule, setSchedule] = useState<null | { edit?: CandidateDetail['interviews'][number] }>(null)
  const [feedback, setFeedback] = useState<CandidateDetail['interviews'][number] | null>(null)
  const [preview, setPreview] = useState<PreviewTarget | null>(null)
  const [del, setDel] = useState(false)
  const upload = useAction((file: File) => { const fd = new FormData(); fd.append('file', file, file.name); return api.post(`/api/recruitment/candidates/${id}/resume`, fd) }, {
    success: 'Resume uploaded', invalidate: RC,
  })
  const remove = useAction(() => api.del(`/api/recruitment/candidates/${id}`), { success: 'Candidate deleted', invalidate: RC, onSuccess: onClose })
  const { user } = useAuth()
  const c = q.data?.candidate
  const manage = !!q.data?.canManage

  return (
    <Drawer open onClose={onClose} width="max-w-2xl"
      title={c ? <span className="flex items-center gap-3"><Avatar name={c.name} id={`c${c.id}`} size="md" /><span><span className="block">{c.name}</span><span className="block text-xs font-normal text-muted">{c.opening ?? 'No opening linked'}</span></span></span> : 'Loading…'}
      description={c && <span className="mt-1 flex flex-wrap items-center gap-2"><StageBadge stage={c.stage} /><Stars value={c.rating} /><span className="text-xs">· in stage {ago(c.stageChangedAt).replace(' ago', '')}</span></span>}
      footer={manage && c ? <>
        <Button variant="ghost" className="mr-auto text-rose-600" icon={<Trash2 className="size-4" />} onClick={() => setDel(true)}>Delete</Button>
        {onEdit && <Button variant="secondary" icon={<Pencil className="size-4" />} onClick={() => onEdit(c)}>Edit</Button>}
        <Button variant="secondary" icon={<CalendarPlus className="size-4" />} onClick={() => setSchedule({})}>Schedule</Button>
        <Menu align="right" className="bottom-full mb-2" trigger={(p) => <Button {...p} icon={<ArrowRight className="size-4" />}>Move stage</Button>}>
          {(close) => <StageMenuItems current={c.stage} onPick={(s) => { close(); setMove(s) }} />}
        </Menu>
      </> : undefined}>
      {q.isLoading ? <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-32" />)}</div>
        : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} />
        : c && (
          <div className="space-y-6">
            <section className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-2xl border border-border bg-surface-2/50 p-4 sm:grid-cols-3">
              <KV label={<span className="inline-flex items-center gap-1"><Mail className="size-3" />Email</span>}><a className="text-brand-600 hover:underline" href={`mailto:${c.email}`}>{c.email}</a></KV>
              <KV label="Phone">{c.phone}</KV>
              <KV label="Location">{c.location}</KV>
              <KV label="Experience">{c.experienceYears != null ? `${c.experienceYears} yrs` : null}</KV>
              <KV label="Current company">{c.currentCompany ?? 'Fresher'}</KV>
              <KV label="Notice period">{c.noticePeriodDays != null ? `${c.noticePeriodDays} days` : null}</KV>
              <KV label="Current CTC">{money(c.currentSalary)}</KV>
              <KV label="Expected CTC">{money(c.expectedSalary)}</KV>
              <KV label="Source">{sourceLabel[c.source]}</KV>
              <KV label={<span className="inline-flex items-center gap-1"><GraduationCap className="size-3" />Qualification</span>}>{c.highestQualification}</KV>
              <KV label="Institute">{c.institute}</KV>
              <KV label="Score">{c.scorePercent != null ? `${c.scorePercent}%` : null}</KV>
              <KV label="Date of birth">{c.dateOfBirth ? fmtDate(c.dateOfBirth) : null}</KV>
              <KV label="Gender">{c.gender}</KV>
              <KV label="Languages">{c.languages}</KV>
            </section>
            {c.skills && <div className="flex flex-wrap gap-1.5">{c.skills.split(',').map((s) => s.trim()).filter(Boolean).map((s) => <Badge key={s} tone="brand">{s}</Badge>)}</div>}
            {c.notes && <p className="rounded-2xl bg-amber-50/70 px-4 py-3 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">{c.notes}</p>}

            <section>
              <h4 className="mb-2 flex items-center gap-2 text-sm font-bold"><FileText className="size-4 text-brand-500" />Resume</h4>
              {c.hasResume ? (
                <div className="flex items-center gap-3 rounded-2xl border border-border p-3">
                  <span className="grid size-10 place-items-center rounded-xl bg-gradient-to-br from-rose-500 to-pink-600 text-white"><FileText className="size-4.5" /></span>
                  <div className="min-w-0 flex-1"><div className="truncate text-sm font-semibold">{c.resumeName}</div><div className="text-xs text-muted">{fmtBytes(c.resumeSize)}</div></div>
                  <Button size="sm" variant="secondary" icon={<Eye className="size-3.5" />} onClick={() => setPreview({ url: `/api/recruitment/candidates/${c.id}/resume`, name: c.resumeName ?? 'resume', contentType: c.resumeContentType ?? 'application/pdf', meta: c.name })}>Preview</Button>
                </div>
              ) : !manage && <p className="text-sm text-muted">No resume uploaded.</p>}
              {manage && <div className="mt-2"><Dropzone compact multiple={false} busy={upload.isPending} label={c.hasResume ? 'Replace resume' : 'Upload resume'}
                onFiles={(fs) => { const err = validateFiles(fs); if (err) { toast.error(err); return } upload.mutate(fs[0]) }} /></div>}
            </section>

            <section>
              <h4 className="mb-2 flex items-center gap-2 text-sm font-bold"><CalendarClock className="size-4 text-brand-500" />Interviews</h4>
              {c.interviews.length === 0 ? <p className="text-sm text-muted">No interviews yet.</p> : (
                <ul className="space-y-2">
                  {c.interviews.map((i) => (
                    <li key={i.id} className="rounded-2xl border border-border p-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold">{i.roundName}</span>
                        <InterviewStatusBadge status={i.status} />
                        {i.result !== 'Pending' && <ResultBadge result={i.result} />}
                        <span className="ml-auto flex gap-1">
                          {manage && <Button size="sm" variant="ghost" icon={<Pencil className="size-3.5" />} onClick={() => setSchedule({ edit: i })}>Edit</Button>}
                          {(manage || i.interviewerId === user?.employeeId) && <Button size="sm" variant="ghost" icon={<MessageSquareText className="size-3.5" />} onClick={() => setFeedback(i)}>Feedback</Button>}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                        <span>{fmtDate(i.scheduledAt, 'EEE, dd MMM yyyy · h:mm a')}</span>
                        <span className="inline-flex items-center gap-1"><ModeIcon mode={i.mode} />{modeLabel[i.mode]}</span>
                        <span className="inline-flex items-center gap-1"><UserRound className="size-3.5" />{i.interviewer}</span>
                        {i.rating ? <Stars value={i.rating} /> : null}
                      </div>
                      {i.feedback && <p className="mt-2 rounded-lg bg-surface-2 px-3 py-2 text-xs">{i.feedback}</p>}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section>
              <h4 className="mb-2 flex items-center gap-2 text-sm font-bold"><Briefcase className="size-4 text-brand-500" />Timeline</h4>
              <ol className="relative ml-1.5 space-y-3 border-l border-border pl-5">
                {c.timeline.map((e) => (
                  <li key={e.id} className="relative">
                    <span className="absolute top-1 -left-[25px] size-3 rounded-full ring-3 ring-surface" style={{ background: stageColor[e.toStage] }} />
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      {e.fromStage ? <><span className="text-muted">{e.fromStage}</span><ArrowRight className="size-3 text-muted" /></> : null}
                      <span className="font-semibold">{e.toStage}</span>
                    </div>
                    {e.note && <div className="text-xs text-muted">{e.note}</div>}
                    <div className="text-[11px] text-muted">{e.by ?? 'Candidate'} · {fmtDate(e.at, 'dd MMM yyyy, h:mm a')}</div>
                  </li>
                ))}
              </ol>
            </section>
          </div>
        )}

      {move && c && <MoveStageModal candidate={c} stage={move} onClose={() => setMove(null)} />}
      {schedule && c && <ScheduleInterviewModal candidateId={c.id} interview={schedule.edit ? { ...schedule.edit, candidateId: c.id } : undefined} onClose={() => setSchedule(null)} />}
      {feedback && c && <FeedbackModal interview={feedback} candidateName={c.name} onClose={() => setFeedback(null)} />}
      <FilePreviewDrawer target={preview} onClose={() => setPreview(null)} />
      <ConfirmDialog open={del} onClose={() => setDel(false)} title="Delete candidate?" tone="danger" confirmLabel="Delete" loading={remove.isPending}
        description="The profile, resume, interviews and history will be permanently removed." onConfirm={() => remove.mutate()} />
    </Drawer>
  )
}

// ---------------------------------------------------------------- candidate form
const blankCandidate: UpsertCandidate = {
  name: '', email: '', phone: null, dateOfBirth: null, gender: null, location: null, highestQualification: null, institute: null, scorePercent: null,
  experienceYears: null, currentCompany: null, currentSalary: null, expectedSalary: null, noticePeriodDays: null, skills: null, languages: null,
  source: 'Portal', openingId: null, stage: 'Applied', rating: null, notes: null,
}

export function CandidateFormModal({ candidate, defaultOpeningId, onClose, onCreated }: { candidate?: CandidateDetail; defaultOpeningId?: number; onClose: () => void; onCreated?: (id: number) => void }) {
  const openings = useOpenings()
  const [f, setF] = useState<UpsertCandidate>(() => candidate ? {
    name: candidate.name, email: candidate.email, phone: candidate.phone, dateOfBirth: candidate.dateOfBirth, gender: candidate.gender, location: candidate.location,
    highestQualification: candidate.highestQualification, institute: candidate.institute, scorePercent: candidate.scorePercent, experienceYears: candidate.experienceYears,
    currentCompany: candidate.currentCompany, currentSalary: candidate.currentSalary, expectedSalary: candidate.expectedSalary, noticePeriodDays: candidate.noticePeriodDays,
    skills: candidate.skills, languages: candidate.languages, source: candidate.source, openingId: candidate.openingId, rating: candidate.rating, notes: candidate.notes,
  } : { ...blankCandidate, openingId: defaultOpeningId ?? null })
  const [resume, setResume] = useState<File | null>(null)
  const set = (p: Partial<UpsertCandidate>) => setF((x) => ({ ...x, ...p }))
  const s = (v: string) => (v.trim() === '' ? null : v)
  const save = useAction(async () => {
    if (candidate) { await api.put(`/api/recruitment/candidates/${candidate.id}`, f); return candidate.id }
    const r = await api.post<{ id: number }>('/api/recruitment/candidates', f)
    if (resume) { const fd = new FormData(); fd.append('file', resume, resume.name); await api.post(`/api/recruitment/candidates/${r.id}/resume`, fd) }
    return r.id
  }, { success: candidate ? 'Candidate updated' : 'Candidate added', invalidate: RC, onSuccess: (id) => { onClose(); if (!candidate) onCreated?.(id) } })
  const err = (k: string) => save.error?.field(k)

  return (
    <Modal open onClose={onClose} size="xl" title={candidate ? 'Edit candidate' : 'Add candidate'}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} disabled={!f.name.trim() || !f.email.trim()} onClick={() => save.mutate()}>{candidate ? 'Save' : 'Add candidate'}</Button></>}>
      <div className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Full name" required error={err('name')}><Input autoFocus value={f.name} onChange={(e) => set({ name: e.target.value })} /></Field>
          <Field label="Email" required error={err('email')}><Input type="email" value={f.email} onChange={(e) => set({ email: e.target.value })} /></Field>
          <Field label="Phone"><Input value={f.phone ?? ''} onChange={(e) => set({ phone: s(e.target.value) })} /></Field>
          <Field label="Date of birth" error={err('dateOfBirth')}><Input type="date" value={f.dateOfBirth ?? ''} onChange={(e) => set({ dateOfBirth: s(e.target.value) })} /></Field>
          <Field label="Gender">
            <Select value={f.gender ?? ''} onChange={(e) => set({ gender: (e.target.value || null) as Gender | null })}>
              <option value="">—</option><option value="Male">Male</option><option value="Female">Female</option><option value="Other">Other</option>
            </Select>
          </Field>
          <Field label="Location"><Input value={f.location ?? ''} onChange={(e) => set({ location: s(e.target.value) })} /></Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Opening" error={err('openingId')}>
            <Select value={f.openingId ?? ''} onChange={(e) => set({ openingId: num(e.target.value) })}>
              <option value="">No opening</option>
              {openings.data?.map((o) => <option key={o.id} value={o.id}>{o.title}{o.status !== 'Open' ? ` (${o.status})` : ''}</option>)}
            </Select>
          </Field>
          <Field label="Source">
            <Select value={f.source} onChange={(e) => set({ source: e.target.value as UpsertCandidate['source'] })}>
              {SOURCES.map((x) => <option key={x} value={x}>{sourceLabel[x]}</option>)}
            </Select>
          </Field>
          <Field label="Rating"><div className="flex h-10 items-center"><Stars size="md" value={f.rating} onChange={(v) => set({ rating: v || null })} /></div></Field>
          <Field label="Highest qualification"><Input value={f.highestQualification ?? ''} onChange={(e) => set({ highestQualification: s(e.target.value) })} /></Field>
          <Field label="Institute"><Input value={f.institute ?? ''} onChange={(e) => set({ institute: s(e.target.value) })} /></Field>
          <Field label="Score %" error={err('scorePercent')}><Input type="number" step="0.1" min={0} max={100} value={f.scorePercent ?? ''} onChange={(e) => set({ scorePercent: num(e.target.value) })} /></Field>
          <Field label="Experience (years)" error={err('experienceYears')}><Input type="number" step="0.5" min={0} value={f.experienceYears ?? ''} onChange={(e) => set({ experienceYears: num(e.target.value) })} /></Field>
          <Field label="Current company"><Input value={f.currentCompany ?? ''} onChange={(e) => set({ currentCompany: s(e.target.value) })} /></Field>
          <Field label="Notice period (days)" error={err('noticePeriodDays')}><Input type="number" min={0} value={f.noticePeriodDays ?? ''} onChange={(e) => set({ noticePeriodDays: num(e.target.value) })} /></Field>
          <Field label="Current salary (₹/yr)" error={err('currentSalary')}><Input type="number" min={0} value={f.currentSalary ?? ''} onChange={(e) => set({ currentSalary: num(e.target.value) })} /></Field>
          <Field label="Expected salary (₹/yr)" error={err('expectedSalary')}><Input type="number" min={0} value={f.expectedSalary ?? ''} onChange={(e) => set({ expectedSalary: num(e.target.value) })} /></Field>
          <Field label="Languages"><Input value={f.languages ?? ''} onChange={(e) => set({ languages: s(e.target.value) })} placeholder="English, Tamil" /></Field>
        </div>
        <Field label="Skills" hint="Comma separated"><Input value={f.skills ?? ''} onChange={(e) => set({ skills: s(e.target.value) })} placeholder="React, TypeScript, SQL" /></Field>
        <Field label="Notes"><Textarea value={f.notes ?? ''} onChange={(e) => set({ notes: s(e.target.value) })} /></Field>
        {!candidate && (
          <Field label="Resume">
            {resume ? (
              <div className="flex items-center gap-3 rounded-xl border border-border p-3 text-sm">
                <FileText className="size-4 text-brand-500" /><span className="flex-1 truncate">{resume.name}</span><span className="text-xs text-muted">{fmtBytes(resume.size)}</span>
                <Button size="sm" variant="ghost" onClick={() => setResume(null)}>Remove</Button>
              </div>
            ) : <Dropzone compact multiple={false} label="Attach resume (PDF / DOC)" onFiles={(fs) => { const e = validateFiles(fs); if (e) { toast.error(e); return } setResume(fs[0]) }} />}
          </Field>
        )}
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------- opening form
export function OpeningFormModal({ opening, onClose }: { opening?: JobOpening; onClose: () => void }) {
  const depts = useDepartments()
  const desigs = useDesignations()
  const emps = useEmployeeLookup()
  const [f, setF] = useState<UpsertOpening>(() => opening ? {
    title: opening.title, departmentId: opening.departmentId, designationId: opening.designationId, positions: opening.positions, location: opening.location,
    employmentType: opening.employmentType, status: opening.status, hiringManagerId: opening.hiringManagerId, description: opening.description,
  } : { title: '', departmentId: 0, designationId: null, positions: 1, location: '', employmentType: 'FullTime', status: 'Open', hiringManagerId: null, description: '' })
  const set = (p: Partial<UpsertOpening>) => setF((x) => ({ ...x, ...p }))
  const save = useAction(() => opening ? api.put(`/api/recruitment/openings/${opening.id}`, f) : api.post('/api/recruitment/openings', f), {
    success: opening ? 'Opening updated' : 'Opening created', invalidate: RC, onSuccess: onClose,
  })
  const err = (k: string) => save.error?.field(k)
  return (
    <Modal open onClose={onClose} size="lg" title={opening ? 'Edit opening' : 'New job opening'}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} disabled={!f.title.trim() || !f.departmentId} onClick={() => save.mutate()}>{opening ? 'Save' : 'Create opening'}</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Job title" required className="sm:col-span-2" error={err('title')}><Input autoFocus value={f.title} onChange={(e) => set({ title: e.target.value })} /></Field>
        <Field label="Department" required error={err('departmentId')}>
          <Select value={f.departmentId || ''} onChange={(e) => set({ departmentId: Number(e.target.value) })}>
            <option value="">Select…</option>{depts.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </Select>
        </Field>
        <Field label="Designation" error={err('designationId')}>
          <Select value={f.designationId ?? ''} onChange={(e) => set({ designationId: num(e.target.value) })}>
            <option value="">—</option>{desigs.data?.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
          </Select>
        </Field>
        <Field label="Positions" error={err('positions')}><Input type="number" min={1} value={f.positions} onChange={(e) => set({ positions: Number(e.target.value) })} /></Field>
        <Field label="Location"><Input value={f.location ?? ''} onChange={(e) => set({ location: e.target.value })} /></Field>
        <Field label="Employment type">
          <Select value={f.employmentType} onChange={(e) => set({ employmentType: e.target.value as EmploymentType })}>
            <option value="FullTime">Full-time</option><option value="Contract">Contract</option><option value="Intern">Intern</option><option value="PartTime">Part-time</option>
          </Select>
        </Field>
        <Field label="Status">
          <Select value={f.status} onChange={(e) => set({ status: e.target.value as JobOpeningStatus })}>
            <option value="Open">Open</option><option value="OnHold">On hold</option><option value="Closed">Closed</option>
          </Select>
        </Field>
        <Field label="Hiring manager" className="sm:col-span-2" error={err('hiringManagerId')}>
          <Select value={f.hiringManagerId ?? ''} onChange={(e) => set({ hiringManagerId: num(e.target.value) })}>
            <option value="">—</option>{emps.data?.map((e) => <option key={e.id} value={e.id}>{e.name} · {e.designation}</option>)}
          </Select>
        </Field>
        <Field label="Description" className="sm:col-span-2"><Textarea rows={4} value={f.description ?? ''} onChange={(e) => set({ description: e.target.value })} /></Field>
      </div>
    </Modal>
  )
}

/** Compact interview row used in upcoming panels and "My interviews". */
export function InterviewCard({ i, onOpen, onFeedback, showInterviewer = true }: { i: Interview; onOpen?: () => void; onFeedback?: () => void; showInterviewer?: boolean }) {
  const d = toDate(i.scheduledAt)!
  return (
    <div className="flex items-start gap-3 rounded-2xl border border-border bg-surface/70 p-3 transition-colors hover:border-brand-200">
      <div className="grid w-12 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand-500 to-fuchsia-500 py-1.5 text-white shadow-md">
        <span className="text-[10px] font-semibold uppercase">{format(d, 'MMM')}</span>
        <span className="font-display text-lg leading-none font-extrabold">{format(d, 'dd')}</span>
      </div>
      <div className="min-w-0 flex-1">
        <button type="button" className="block max-w-full cursor-pointer truncate text-left font-semibold hover:text-brand-600" onClick={onOpen}>{i.candidate}</button>
        <div className="truncate text-xs text-muted">{i.roundName}{i.opening ? ` · ${i.opening}` : ''}</div>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
          <span className="font-medium text-fg">{format(d, 'h:mm a')}</span>
          <span className="inline-flex items-center gap-1"><ModeIcon mode={i.mode} />{modeLabel[i.mode]}</span>
          {showInterviewer && <span className="inline-flex items-center gap-1"><Users className="size-3.5" />{i.interviewer}</span>}
        </div>
      </div>
      <div className="flex flex-col items-end gap-1.5">
        <InterviewStatusBadge status={i.status} />
        {onFeedback && <Button size="sm" variant="ghost" icon={<MessageSquareText className="size-3.5" />} onClick={onFeedback}>Feedback</Button>}
      </div>
    </div>
  )
}

export function EmptyInterviews({ text = 'No interviews in this period.' }: { text?: string }) {
  return <EmptyState icon={<CalendarClock />} title={text} className="py-8" />
}
