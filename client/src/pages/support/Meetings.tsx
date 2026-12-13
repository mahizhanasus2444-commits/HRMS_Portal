import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router'
import { keepPreviousData, useQuery, type UseQueryResult } from '@tanstack/react-query'
import { addDays, addWeeks, format, isSameDay, isToday, startOfWeek } from 'date-fns'
import { CalendarDays, ChevronLeft, ChevronRight, Clock, ExternalLink, List, Plus, Search, Trash2, Users, Video } from 'lucide-react'
import { api, qs } from '../../lib/api'
import { useAction } from '../../lib/queries'
import { MEETING_STATUSES, type ClientMeeting, type ClientMeetingStatus } from '../../lib/types/support'
import { cn, fmtClock, fmtDate, isoDate, toDate } from '../../lib/utils'
import {
  AvatarStack, Badge, Button, Card, CardHeader, ConfirmDialog, EmptyState, ErrorState, Field, Input, Modal, PageHeader, Segmented, Select, Skeleton,
  Table, Td, Textarea, Th, useDebounced,
} from '../../components/ui'
import { EmployeePicker, ProductSelect, ProductTag } from './components'
import { hm, meetingTone, toMinutes } from './helpers'

const START_H = 8, END_H = 20, HOUR_PX = 52

export default function Meetings() {
  const [params, setParams] = useSearchParams()
  const [mode, setMode] = useState<'week' | 'list'>('week')
  const [edit, setEdit] = useState<ClientMeeting | 'new' | null>(null)
  const [newAt, setNewAt] = useState<{ date: string; start: string } | null>(null)
  const wantsNew = params.get('new') === '1'
  if (wantsNew && edit === null) setEdit('new')
  useEffect(() => {
    if (wantsNew) setParams((p) => { const n = new URLSearchParams(p); n.delete('new'); return n }, { replace: true })
  }, [wantsNew, setParams])

  const todayQ = useQuery({
    queryKey: ['support', 'meetings', 'today'],
    queryFn: () => api.get<ClientMeeting[]>(`/api/support/meetings${qs({ from: isoDate(new Date()), to: isoDate(new Date()) })}`),
    refetchInterval: 60_000,
  })
  const openNew = (date?: string, start?: string) => { setNewAt(date ? { date, start: start ?? '10:00' } : null); setEdit('new') }

  return (
    <div className="space-y-6">
      <PageHeader title="Client meetings" icon={<CalendarDays />} subtitle="Schedule calls with clients and suppliers, and keep the minutes in one place."
        actions={<>
          <Segmented value={mode} onChange={setMode} options={[{ value: 'week', label: <span className="flex items-center gap-1.5"><CalendarDays className="size-4" />Week</span> }, { value: 'list', label: <span className="flex items-center gap-1.5"><List className="size-4" />List</span> }]} />
          <Button icon={<Plus className="size-4" />} onClick={() => openNew()}>Schedule</Button>
        </>} />

      <div className="grid gap-6 xl:grid-cols-[1fr_320px]">
        <div className="min-w-0">{mode === 'week' ? <WeekView onOpen={setEdit} onSlot={openNew} /> : <ListView onOpen={setEdit} />}</div>
        <TodayPanel q={todayQ} onOpen={setEdit} />
      </div>
      {edit && <MeetingModal meeting={edit === 'new' ? null : edit} preset={newAt} onClose={() => { setEdit(null); setNewAt(null) }} />}
    </div>
  )
}

function TodayPanel({ q, onOpen }: { q: UseQueryResult<ClientMeeting[]>; onOpen: (m: ClientMeeting) => void }) {
  const [now] = useState(() => new Date())
  const nowMin = now.getHours() * 60 + now.getMinutes()
  return (
    <Card className="h-fit xl:sticky xl:top-20">
      <CardHeader title="Today" subtitle={format(now, 'EEEE, dd MMM')} icon={<Clock className="size-4" />} />
      <div className="space-y-2 px-5 pb-5">
        {q.isPending ? <Skeleton className="h-24" /> : q.isError ? <ErrorState error={q.error} /> : q.data!.length === 0 ? (
          <EmptyState icon={<CalendarDays />} title="No meetings today" className="py-6" />
        ) : q.data!.map((m) => {
          const live = m.status === 'Scheduled' && toMinutes(hm(m.startTime)) <= nowMin && toMinutes(hm(m.endTime)) > nowMin
          const past = toMinutes(hm(m.endTime)) <= nowMin
          return (
            <button key={m.id} type="button" onClick={() => onOpen(m)}
              className={cn('block w-full cursor-pointer rounded-2xl border p-3 text-left transition-all hover:shadow-md', live ? 'border-emerald-300 bg-emerald-50/60 dark:border-emerald-500/40 dark:bg-emerald-500/10' : 'border-border', past && !live && 'opacity-60')}>
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold tabular">{fmtClock(m.startTime)} – {fmtClock(m.endTime)}</span>
                {live ? <Badge tone="green" dot>Live now</Badge> : <Badge tone={meetingTone[m.status]}>{m.status}</Badge>}
              </div>
              <div className="mt-1 truncate text-sm font-semibold">{m.topic}</div>
              <div className="mt-1 flex items-center justify-between gap-2">
                {m.product ? <ProductTag name={m.product} color={m.productColor} /> : <span />}
                <AvatarStack people={m.team.map((t) => ({ id: t.employeeId, name: t.name }))} max={3} />
              </div>
              {m.joinLink && m.status === 'Scheduled' && !past && (
                <a href={m.joinLink} target="_blank" rel="noreferrer noopener" onClick={(e) => e.stopPropagation()}
                  className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-brand-gradient px-2.5 py-1 text-xs font-semibold text-white"><Video className="size-3.5" />Join</a>
              )}
            </button>
          )
        })}
      </div>
    </Card>
  )
}

function WeekView({ onOpen, onSlot }: { onOpen: (m: ClientMeeting) => void; onSlot: (date: string, start: string) => void }) {
  const [week, setWeek] = useState(() => startOfWeek(new Date(), { weekStartsOn: 1 }))
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i))
  const q = useQuery({
    queryKey: ['support', 'meetings', 'week', isoDate(week)],
    queryFn: () => api.get<ClientMeeting[]>(`/api/support/meetings${qs({ from: isoDate(week), to: isoDate(addDays(week, 6)) })}`),
    placeholderData: keepPreviousData,
  })
  const hours = Array.from({ length: END_H - START_H }, (_, i) => START_H + i)
  const [now] = useState(() => new Date())
  const nowTop = ((now.getHours() * 60 + now.getMinutes()) - START_H * 60) / 60 * HOUR_PX
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
        <div className="flex items-center gap-1">
          <Button size="icon" variant="ghost" aria-label="Previous week" onClick={() => setWeek(addWeeks(week, -1))}><ChevronLeft className="size-4" /></Button>
          <Button size="sm" variant="secondary" onClick={() => setWeek(startOfWeek(new Date(), { weekStartsOn: 1 }))}>This week</Button>
          <Button size="icon" variant="ghost" aria-label="Next week" onClick={() => setWeek(addWeeks(week, 1))}><ChevronRight className="size-4" /></Button>
        </div>
        <div className="font-display text-sm font-bold">{format(week, 'dd MMM')} – {format(addDays(week, 6), 'dd MMM yyyy')}</div>
        <div className="text-xs text-muted">{q.data?.length ?? 0} meetings · click a slot to schedule</div>
      </div>
      {q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : (
        <div className="overflow-x-auto">
          <div className="grid min-w-[760px]" style={{ gridTemplateColumns: '52px repeat(7, minmax(0, 1fr))' }}>
            <div />
            {days.map((d) => (
              <div key={d.toISOString()} className={cn('border-b border-l border-border px-2 py-2 text-center', isToday(d) && 'bg-brand-50/60 dark:bg-brand-500/10')}>
                <div className="text-[11px] font-semibold text-muted uppercase">{format(d, 'EEE')}</div>
                <div className={cn('mx-auto mt-0.5 grid size-7 place-items-center rounded-full text-sm font-bold', isToday(d) && 'bg-brand-gradient text-white')}>{format(d, 'd')}</div>
              </div>
            ))}
            <div className="relative">
              {hours.map((h) => <div key={h} className="pr-2 text-right text-[10px] text-muted" style={{ height: HOUR_PX }}>{format(new Date(2000, 0, 1, h), 'h a')}</div>)}
            </div>
            {days.map((d) => {
              const dayMeetings = (q.data ?? []).filter((m) => isSameDay(toDate(m.date)!, d))
              return (
                <div key={d.toISOString()} className={cn('relative border-l border-border', isToday(d) && 'bg-brand-50/30 dark:bg-brand-500/5', q.isFetching && 'opacity-70')}>
                  {hours.map((h) => (
                    <button key={h} type="button" aria-label={`Schedule ${format(d, 'EEE')} ${h}:00`} onClick={() => onSlot(isoDate(d), `${String(h).padStart(2, '0')}:00`)}
                      className="block w-full cursor-pointer border-b border-border/60 hover:bg-brand-50/50 dark:hover:bg-white/[0.03]" style={{ height: HOUR_PX }} />
                  ))}
                  {isToday(d) && nowTop > 0 && nowTop < hours.length * HOUR_PX && (
                    <div className="pointer-events-none absolute inset-x-0 z-10 h-0.5 bg-rose-500" style={{ top: nowTop }}><span className="absolute -top-1 -left-1 size-2.5 rounded-full bg-rose-500" /></div>
                  )}
                  {dayMeetings.map((m) => {
                    const s = toMinutes(hm(m.startTime)), e = toMinutes(hm(m.endTime))
                    const top = Math.max(0, (s - START_H * 60) / 60 * HOUR_PX)
                    const height = Math.max(22, (Math.min(e, END_H * 60) - Math.max(s, START_H * 60)) / 60 * HOUR_PX - 2)
                    const c = m.productColor ?? '#6366f1'
                    return (
                      <button key={m.id} type="button" onClick={() => onOpen(m)}
                        className={cn('absolute inset-x-1 z-20 cursor-pointer overflow-hidden rounded-lg border-l-[3px] px-1.5 py-1 text-left text-[11px] shadow-sm transition-transform hover:scale-[1.02]',
                          m.status === 'Cancelled' && 'line-through opacity-50')}
                        style={{ top, height, borderColor: c, background: `color-mix(in srgb, ${c} 16%, var(--color-surface))` }}>
                        <div className="truncate font-semibold">{m.topic}</div>
                        <div className="truncate text-muted">{fmtClock(m.startTime)}{m.product ? ` · ${m.product}` : ''}</div>
                      </button>
                    )
                  })}
                </div>
              )
            })}
          </div>
        </div>
      )}
    </Card>
  )
}

function ListView({ onOpen }: { onOpen: (m: ClientMeeting) => void }) {
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<ClientMeetingStatus | ''>('')
  const [product, setProduct] = useState<number | ''>('')
  const [mine, setMine] = useState(false)
  const s = useDebounced(search)
  const q = useQuery({
    queryKey: ['support', 'meetings', 'list', s, status, product, mine],
    queryFn: () => api.get<ClientMeeting[]>(`/api/support/meetings${qs({ search: s || undefined, status: status || undefined, projectId: product || undefined, mine: mine || undefined, from: isoDate(addDays(new Date(), -120)), to: isoDate(addDays(new Date(), 90)) })}`),
    placeholderData: keepPreviousData,
  })
  const rows = useMemo(() => [...(q.data ?? [])].sort((a, b) => (b.date + b.startTime).localeCompare(a.date + a.startTime)), [q.data])
  return (
    <Card>
      <div className="grid gap-2 border-b border-border p-4 sm:grid-cols-2 lg:grid-cols-[1.5fr_1fr_1fr_auto]">
        <Input icon={<Search />} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search topic, participants, minutes…" />
        <Select value={status} onChange={(e) => setStatus(e.target.value as ClientMeetingStatus | '')}><option value="">Any status</option>{MEETING_STATUSES.map((x) => <option key={x}>{x}</option>)}</Select>
        <ProductSelect value={product} onChange={setProduct} allLabel="All products" />
        <label className="flex cursor-pointer items-center gap-2 text-sm"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} className="size-4 accent-brand-600" />Mine</label>
      </div>
      {q.isPending ? <div className="space-y-2 p-4">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-12" />)}</div> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : rows.length === 0 ? (
        <EmptyState icon={<CalendarDays />} title="No meetings found" />
      ) : (
        <Table>
          <thead><tr><Th>When</Th><Th>Topic</Th><Th>Product</Th><Th>Client</Th><Th>Team</Th><Th>Status</Th></tr></thead>
          <tbody>
            {rows.map((m) => (
              <tr key={m.id} onClick={() => onOpen(m)} className="cursor-pointer hover:bg-brand-50/40 dark:hover:bg-white/[0.03]">
                <Td className="whitespace-nowrap"><div className="text-sm font-medium">{fmtDate(m.date, 'EEE, dd MMM')}</div><div className="text-xs text-muted">{fmtClock(m.startTime)} – {fmtClock(m.endTime)}</div></Td>
                <Td className="max-w-72"><div className="truncate font-medium">{m.topic}</div>{m.minutes && <div className="truncate text-xs text-muted">{m.minutes}</div>}</Td>
                <Td>{m.product ? <ProductTag name={m.product} color={m.productColor} /> : '—'}</Td>
                <Td className="max-w-48 truncate text-xs">{m.clientParticipants ?? '—'}</Td>
                <Td><AvatarStack people={m.team.map((t) => ({ id: t.employeeId, name: t.name }))} max={4} /></Td>
                <Td><Badge tone={meetingTone[m.status]} dot>{m.status}</Badge></Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Card>
  )
}

function MeetingModal({ meeting, preset, onClose }: { meeting: ClientMeeting | null; preset: { date: string; start: string } | null; onClose: () => void }) {
  const editable = !meeting || meeting.canEdit
  const [f, setF] = useState(() => {
    const start = preset?.start ?? '10:00'
    const end = `${String(Math.min(23, Number(start.slice(0, 2)) + 1)).padStart(2, '0')}:${start.slice(3, 5)}`
    return meeting ? {
      projectId: (meeting.projectId ?? '') as number | '', date: meeting.date, startTime: hm(meeting.startTime), endTime: hm(meeting.endTime), topic: meeting.topic,
      clientParticipants: meeting.clientParticipants ?? '', supplierParticipants: meeting.supplierParticipants ?? '', joinLink: meeting.joinLink ?? '',
      status: meeting.status, minutes: meeting.minutes ?? '', teamIds: meeting.team.map((t) => t.employeeId),
    } : {
      projectId: '' as number | '', date: preset?.date ?? isoDate(new Date()), startTime: start, endTime: end, topic: '', clientParticipants: '', supplierParticipants: '',
      joinLink: '', status: 'Scheduled' as ClientMeetingStatus, minutes: '', teamIds: [] as number[],
    }
  })
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }))
  const [confirmDel, setConfirmDel] = useState(false)
  const save = useAction(() => {
    const body = { ...f, projectId: f.projectId || null, startTime: `${f.startTime}:00`, endTime: `${f.endTime}:00`, clientParticipants: f.clientParticipants || null,
      supplierParticipants: f.supplierParticipants || null, joinLink: f.joinLink || null, minutes: f.minutes || null }
    return meeting ? api.put(`/api/support/meetings/${meeting.id}`, body) : api.post('/api/support/meetings', body)
  }, { success: meeting ? 'Meeting updated' : 'Meeting scheduled', invalidate: [['support', 'meetings']], onSuccess: onClose })
  const del = useAction(() => api.del(`/api/support/meetings/${meeting!.id}`), { success: 'Meeting deleted', invalidate: [['support', 'meetings']], onSuccess: onClose })
  const err = (k: string) => save.error?.field(k)
  const submit = (e: FormEvent) => { e.preventDefault(); save.mutate() }
  return (
    <Modal open onClose={onClose} size="lg" title={meeting ? meeting.topic : 'Schedule client meeting'}
      description={meeting ? `${fmtDate(meeting.date, 'EEEE, dd MMM yyyy')} · organised by ${meeting.createdBy}` : undefined}
      footer={<>
        {meeting && editable && <Button variant="ghost" className="mr-auto text-rose-600" icon={<Trash2 className="size-4" />} onClick={() => setConfirmDel(true)}>Delete</Button>}
        {meeting?.joinLink && <a href={meeting.joinLink} target="_blank" rel="noreferrer noopener"><Button variant="secondary" icon={<ExternalLink className="size-4" />}>Join link</Button></a>}
        <Button variant="secondary" onClick={onClose}>Close</Button>
        {editable && <Button type="submit" form="meeting-form" loading={save.isPending} disabled={f.topic.trim().length < 3}>Save</Button>}
      </>}>
      <form id="meeting-form" onSubmit={submit}>
        <fieldset disabled={!editable} className="space-y-4">
          <Field label="Topic" required error={err('topic')}><Input value={f.topic} maxLength={300} onChange={(e) => set('topic', e.target.value)} placeholder="Weekly support review" /></Field>
          <div className="grid gap-4 sm:grid-cols-4">
            <Field label="Date" required className="sm:col-span-2"><Input type="date" value={f.date} onChange={(e) => set('date', e.target.value)} /></Field>
            <Field label="Start" required><Input type="time" value={f.startTime} onChange={(e) => set('startTime', e.target.value)} /></Field>
            <Field label="End" required error={err('endTime')}><Input type="time" value={f.endTime} onChange={(e) => set('endTime', e.target.value)} /></Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Product"><ProductSelect value={f.projectId} onChange={(v) => set('projectId', v)} allLabel="General / multiple" /></Field>
            <Field label="Status"><Select value={f.status} onChange={(e) => set('status', e.target.value as ClientMeetingStatus)}>{MEETING_STATUSES.map((x) => <option key={x}>{x}</option>)}</Select></Field>
          </div>
          <Field label="Client participants"><Input value={f.clientParticipants} maxLength={1000} placeholder="Names / roles at the client" onChange={(e) => set('clientParticipants', e.target.value)} /></Field>
          <Field label={<span className="flex items-center gap-1.5"><Users className="size-3.5" />Team participants</span>}><EmployeePicker value={f.teamIds} onChange={(v) => set('teamIds', v)} /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Supplier participants"><Input value={f.supplierParticipants} maxLength={1000} onChange={(e) => set('supplierParticipants', e.target.value)} /></Field>
            <Field label="Joining link" error={err('joinLink')}><Input type="url" value={f.joinLink} maxLength={500} placeholder="https://…" onChange={(e) => set('joinLink', e.target.value)} /></Field>
          </div>
          <Field label="Minutes / remarks"><Textarea rows={4} value={f.minutes} maxLength={4000} onChange={(e) => set('minutes', e.target.value)} placeholder="Decisions, action items, owners…" /></Field>
        </fieldset>
      </form>
      <ConfirmDialog open={confirmDel} onClose={() => setConfirmDel(false)} onConfirm={() => del.mutate()} loading={del.isPending} tone="danger" confirmLabel="Delete" title="Delete this meeting?" />
    </Modal>
  )
}
