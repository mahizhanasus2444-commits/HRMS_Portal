import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { isSameDay } from 'date-fns'
import { BriefcaseBusiness, CalendarCheck, CalendarClock, ClipboardCheck, MessageSquareWarning } from 'lucide-react'
import { api } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { fmtDate, toDate } from '../../lib/utils'
import { Button, Card, ErrorState, PageHeader, Segmented, Skeleton, Stat } from '../../components/ui'
import type { Interview } from '../../lib/types/records'
import { CandidateDrawer, EmptyInterviews, FeedbackModal, InterviewCard } from './recruitmentParts'

type View = 'upcoming' | 'feedback' | 'past'

/** /recruitment/interviews — interviews assigned to the signed-in employee, with feedback submission. */
export default function MyInterviews() {
  const { isHr } = useAuth()
  const q = useQuery({ queryKey: ['records', 'recruitment', 'interviews', 'mine'], queryFn: () => api.get<Interview[]>('/api/recruitment/interviews/mine') })
  const [view, setView] = useState<View>('upcoming')
  const [open, setOpen] = useState<number | null>(null)
  const [fb, setFb] = useState<Interview | null>(null)
  const [now] = useState(() => Date.now())

  const groups = useMemo(() => {
    const all = q.data ?? []
    const live = (i: Interview) => i.status === 'Scheduled' || i.status === 'Postponed' || i.status === 'Hold'
    const upcoming = all.filter((i) => live(i) && toDate(i.scheduledAt)!.getTime() + i.durationMinutes * 60_000 >= now)
      .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))
    const feedback = all.filter((i) => toDate(i.scheduledAt)!.getTime() < now && i.status !== 'Cancelled' && (live(i) || (i.status === 'Attended' && !i.feedback)))
    const past = all.filter((i) => !upcoming.includes(i) && !feedback.includes(i))
    return { upcoming, feedback, past }
  }, [q.data, now])

  const list = groups[view]
  const today = groups.upcoming.filter((i) => isSameDay(toDate(i.scheduledAt)!, new Date())).length
  return (
    <div className="space-y-6">
      <PageHeader icon={<CalendarCheck />} title="My interviews" subtitle="Interviews you are on the panel for — review profiles and share feedback."
        actions={isHr && <Link to="/recruitment"><Button variant="secondary" icon={<BriefcaseBusiness className="size-4" />}>Recruitment</Button></Link>} />

      <div className="grid gap-4 sm:grid-cols-3">
        {q.isLoading ? [0, 1, 2].map((i) => <Skeleton key={i} className="h-[86px]" />) : <>
          <Stat label="Upcoming" value={groups.upcoming.length} icon={<CalendarClock />} tone="brand" hint={today ? `${today} today` : 'none today'} onClick={() => setView('upcoming')} />
          <Stat label="Awaiting your feedback" value={groups.feedback.length} icon={<MessageSquareWarning />} tone="amber" onClick={() => setView('feedback')} />
          <Stat label="Completed" value={groups.past.length} icon={<ClipboardCheck />} tone="green" onClick={() => setView('past')} />
        </>}
      </div>

      <Card className="p-4 sm:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <Segmented value={view} onChange={setView} options={[
            { value: 'upcoming', label: `Upcoming (${groups.upcoming.length})` },
            { value: 'feedback', label: `Needs feedback (${groups.feedback.length})` },
            { value: 'past', label: 'Past' },
          ]} />
        </div>
        {q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.isLoading ? (
          <div className="space-y-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-20" />)}</div>
        ) : list.length === 0 ? (
          <EmptyInterviews text={view === 'upcoming' ? 'No upcoming interviews' : view === 'feedback' ? "You're all caught up on feedback" : 'No past interviews yet'} />
        ) : (
          <div className="grid gap-2 lg:grid-cols-2">
            {list.map((i) => (
              <div key={i.id}>
                <InterviewCard i={i} showInterviewer={false} onOpen={() => setOpen(i.candidateId)} onFeedback={() => setFb(i)} />
                {view === 'past' && i.feedback && <p className="mx-3 -mt-1 rounded-b-xl border border-t-0 border-border bg-surface-2/60 px-3 py-2 text-xs text-muted">“{i.feedback}” · {i.result} · {fmtDate(i.feedbackAt)}</p>}
              </div>
            ))}
          </div>
        )}
      </Card>

      {open && <CandidateDrawer id={open} onClose={() => setOpen(null)} />}
      {fb && <FeedbackModal interview={fb} candidateName={fb.candidate} onClose={() => setFb(null)} />}
    </div>
  )
}
