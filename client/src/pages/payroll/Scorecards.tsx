import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { Award, ClipboardList, Lock, Save, Search, ShieldCheck, SlidersHorizontal, Sparkles, Undo2, UserCheck, Users, Wand2 } from 'lucide-react'
import { api } from '../../lib/api'
import { useAction } from '../../lib/queries'
import { useAuth } from '../../lib/auth'
import type { ScorecardInput, ScorecardPage, ScorecardRow, VariableStatus } from '../../lib/types/payroll'
import { cn } from '../../lib/utils'
import {
  Avatar, Button, Card, Drawer, EmptyState, ErrorState, Field, Input, PageHeader, Select, Skeleton, Stat, Table, Td, Textarea, Th,
} from '../../components/ui'
import { MonthNav, VerifyBadge } from './components'
import { fmtNum, inr0, monthLabel, verifyLabel } from './format'

type Scores = Pick<ScorecardInput, 'attendance' | 'performance' | 'technical' | 'discipline' | 'addAttendance' | 'addPerformance' | 'addTechnical'> & { remarks: string }
const CAPS = { attendance: 20, performance: 40, technical: 30, discipline: 10 } as const
const MAIN = ['attendance', 'performance', 'technical', 'discipline'] as const
const EXTRA = ['addAttendance', 'addPerformance', 'addTechnical'] as const
const clamp = (v: number, max: number) => Math.min(max, Math.max(0, Math.round(v * 2) / 2))
const total = (s: Scores) => s.attendance + s.performance + s.technical + s.discipline
const final = (s: Scores) => Math.min(120, total(s) + s.addAttendance + s.addPerformance + s.addTechnical)
const statusOf = (r: ScorecardRow): VariableStatus => (!r.hasVariable ? 'NotApplicable' : r.card ? r.card.status : 'NotScored')

function fromRow(r: ScorecardRow): Scores {
  const c = r.card
  return c ? { attendance: c.attendance, performance: c.performance, technical: c.technical, discipline: c.discipline, addAttendance: c.addAttendance,
    addPerformance: c.addPerformance, addTechnical: c.addTechnical, remarks: c.remarks ?? '' }
    : { attendance: r.suggestedAttendance, performance: 0, technical: 0, discipline: 0, addAttendance: 0, addPerformance: 0, addTechnical: 0, remarks: '' }
}

export default function Scorecards() {
  const { isHr } = useAuth()
  const [params, setParams] = useSearchParams()
  const [now] = useState(() => new Date())
  const year = Number(params.get('year')) || now.getFullYear()
  const month = Number(params.get('month')) || now.getMonth() + 1
  const setMonth = (v: { year: number; month: number }) => setParams({ year: String(v.year), month: String(v.month) }, { replace: true })
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<'' | VariableStatus>('')
  const [variableOnly, setVariableOnly] = useState(true)
  const [edits, setEdits] = useState<Record<number, Scores>>({})
  const [sel, setSel] = useState<Set<number>>(new Set())
  const [detail, setDetail] = useState<ScorecardRow | null>(null)

  const key = ['payroll', 'scorecards', year, month]
  const q = useQuery({ queryKey: key, queryFn: () => api.get<ScorecardPage>(`/api/payroll/scorecards?year=${year}&month=${month}`) })
  const locked = q.data?.locked ?? false

  const saveMany = useAction(async (items: ScorecardInput[]) => { for (const it of items) await api.put('/api/payroll/scorecards', it); return items.length }, {
    success: (n) => `${n} scorecard(s) saved`, invalidate: [['payroll']], onSuccess: (_, items) => setEdits((e) => { const n = { ...e }; items.forEach((i) => delete n[i.employeeId]); return n }),
  })
  const verify = useAction((v: { ids: number[]; level: 'tl' | 'hr' }) => api.post<{ verified: number }>('/api/payroll/scorecards/verify', { year, month, employeeIds: v.ids, level: v.level }), {
    success: (r) => `${r.verified} scorecard(s) verified`, invalidate: [['payroll']], onSuccess: () => setSel(new Set()),
  })
  const reopen = useAction((ids: number[]) => api.post<{ reopened: number }>('/api/payroll/scorecards/reopen', { year, month, employeeIds: ids, level: 'hr' }), {
    success: (r) => `${r.reopened} scorecard(s) reopened`, invalidate: [['payroll']], onSuccess: () => setSel(new Set()),
  })

  const items = useMemo(() => q.data?.items ?? [], [q.data])
  const rows = useMemo(() => items.filter((r) => (!variableOnly || r.hasVariable) && (!status || statusOf(r) === status)
    && (!search.trim() || [r.name, r.employeeCode, r.department, r.manager].some((f) => f?.toLowerCase().includes(search.trim().toLowerCase())))), [items, variableOnly, status, search])
  const scoresOf = (r: ScorecardRow) => edits[r.employeeId] ?? fromRow(r)
  const editable = (r: ScorecardRow) => !locked && r.hasVariable && r.card?.status !== 'HrVerified'
  const setScore = (r: ScorecardRow, patch: Partial<Scores>) => setEdits((e) => ({ ...e, [r.employeeId]: { ...scoresOf(r), ...patch } }))
  const dirty = Object.keys(edits).length
  const toInput = (id: number, s: Scores): ScorecardInput => ({ employeeId: id, year, month, ...s, remarks: s.remarks.trim() || null })

  const stats = useMemo(() => {
    const v = items.filter((r) => r.hasVariable)
    const scored = v.filter((r) => r.card)
    return {
      team: v.length, scored: scored.length, tl: v.filter((r) => r.card && r.card.status !== 'Pending').length,
      hr: v.filter((r) => r.card?.status === 'HrVerified').length,
      avg: scored.length ? scored.reduce((a, r) => a + (r.card?.final ?? 0), 0) / scored.length : 0,
    }
  }, [items])
  const selectable = rows.filter((r) => r.card && r.card.status !== 'HrVerified')
  const allSel = selectable.length > 0 && selectable.every((r) => sel.has(r.employeeId))
  const toggle = (id: number) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })

  return (
    <div>
      <PageHeader title="Variable pay scorecards" icon={<Award />}
        subtitle={isHr ? 'Score, TL-verify and HR-verify monthly performance incentive scorecards' : 'Score your team every month — HR verifies before payroll'}
        actions={<MonthNav year={year} month={month} onChange={setMonth} max={{ year: now.getFullYear(), month: now.getMonth() + 1 }} />} />

      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label={isHr ? 'Employees with variable pay' : 'Team with variable pay'} value={stats.team} icon={<Users />} tone="brand" />
        <Stat label="Scored" value={stats.scored} icon={<ClipboardList />} tone="amber" hint={`${stats.team - stats.scored} to go`} />
        <Stat label="TL / HR verified" value={`${stats.tl} / ${stats.hr}`} icon={<ShieldCheck />} tone="green" />
        <Stat label="Average final score" value={stats.avg ? `${stats.avg.toFixed(1)}%` : '—'} icon={<Sparkles />} tone="violet" />
      </div>

      <Card>
        <div className="flex flex-wrap items-center gap-2 p-5 pb-4">
          <div className="min-w-48 flex-1"><Input icon={<Search />} placeholder="Search name, code, department, manager…" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
          <Select className="w-44" value={status} onChange={(e) => setStatus(e.target.value as VariableStatus | '')}>
            <option value="">All statuses</option>
            {(['NotScored', 'Pending', 'TlVerified', 'HrVerified'] as VariableStatus[]).map((s) => <option key={s} value={s}>{verifyLabel[s]}</option>)}
          </Select>
          <label className="flex h-10 items-center gap-2 rounded-xl border border-border px-3 text-sm">
            <input type="checkbox" className="size-4 accent-[var(--color-brand-600)]" checked={variableOnly} onChange={(e) => setVariableOnly(e.target.checked)} /> With variable pay only
          </label>
          {!locked && (
            <Button variant="outline" icon={<Wand2 className="size-4" />} onClick={() => setEdits((e) => {
              const n = { ...e }
              rows.filter((r) => editable(r)).forEach((r) => { n[r.employeeId] = { ...scoresOf(r), attendance: r.suggestedAttendance } })
              return n
            })}>Apply suggested attendance</Button>
          )}
          {dirty > 0 && (
            <Button icon={<Save className="size-4" />} loading={saveMany.isPending}
              onClick={() => saveMany.mutate(Object.entries(edits).map(([id, s]) => toInput(Number(id), s)))}>Save {dirty} change{dirty > 1 ? 's' : ''}</Button>
          )}
        </div>
        {locked && <p className="mx-5 mb-3 flex items-center gap-2 text-sm text-muted"><Lock className="size-4" /> Payroll for {monthLabel(year, month)} is published — scorecards are read-only.</p>}
        {sel.size > 0 && (
          <div className="mx-5 mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-brand-200 bg-brand-50/70 px-3 py-2 text-sm dark:border-brand-500/30 dark:bg-brand-500/10">
            <b>{sel.size} selected</b><span className="flex-1" />
            <Button size="sm" variant="secondary" icon={<UserCheck className="size-3.5" />} loading={verify.isPending} onClick={() => verify.mutate({ ids: [...sel], level: 'tl' })}>TL verify</Button>
            {isHr && <Button size="sm" icon={<ShieldCheck className="size-3.5" />} loading={verify.isPending} onClick={() => verify.mutate({ ids: [...sel], level: 'hr' })}>HR verify</Button>}
            <Button size="sm" variant="ghost" onClick={() => setSel(new Set())}>Clear</Button>
          </div>
        )}

        {q.isLoading ? <div className="space-y-2 px-5 pb-5">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-14" />)}</div>
          : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} />
          : rows.length === 0 ? (
            <EmptyState icon={<Award />} title={items.length ? 'No scorecards match your filters' : 'Nobody to score'}
              description={items.length ? 'Try clearing the filters.' : 'Scorecards appear for people who report to you (directly or indirectly).'} />
          ) : (
            <Table>
              <thead><tr>
                {!locked && <Th className="w-10"><input type="checkbox" aria-label="Select all" className="size-4 accent-[var(--color-brand-600)]" checked={allSel} disabled={!selectable.length}
                  onChange={() => setSel(allSel ? new Set() : new Set(selectable.map((r) => r.employeeId)))} /></Th>}
                <Th>Employee</Th><Th className="text-center">Attendance /20</Th><Th className="text-center">Performance /40</Th><Th className="text-center">Technical /30</Th>
                <Th className="text-center">Discipline /10</Th><Th className="text-center">Extra</Th><Th>Final</Th><Th>Status</Th><Th />
              </tr></thead>
              <tbody>
                {rows.map((r) => {
                  const s = scoresOf(r)
                  const can = editable(r)
                  const isDirty = !!edits[r.employeeId]
                  const extra = s.addAttendance + s.addPerformance + s.addTechnical
                  return (
                    <tr key={r.employeeId} className={cn(isDirty && 'bg-amber-50/50 dark:bg-amber-500/5', !r.hasVariable && 'opacity-60')}>
                      {!locked && <Td><input type="checkbox" aria-label={`Select ${r.name}`} className="size-4 accent-[var(--color-brand-600)]" disabled={!r.card || r.card.status === 'HrVerified'}
                        checked={sel.has(r.employeeId)} onChange={() => toggle(r.employeeId)} /></Td>}
                      <Td>
                        <div className="flex items-center gap-2.5">
                          <Avatar name={r.name} id={r.employeeId} size="sm" />
                          <div className="min-w-0">
                            <div className="truncate font-medium">{r.name}</div>
                            <div className="truncate text-xs text-muted">{r.designation} · {r.hasVariable ? `PI ${inr0(r.piMonthly)}` : 'No variable pay'}</div>
                          </div>
                        </div>
                      </Td>
                      {MAIN.map((k) => (
                        <Td key={k} className="text-center">
                          {can ? (
                            <Input type="number" min={0} max={CAPS[k]} step={0.5} aria-label={`${k} score`} className="mx-auto h-9 w-18 text-center tabular"
                              value={s[k]} onChange={(e) => setScore(r, { [k]: clamp(Number(e.target.value) || 0, CAPS[k]) })} />
                          ) : <span className="tabular">{r.hasVariable ? fmtNum(s[k]) : '—'}</span>}
                          {k === 'attendance' && r.hasVariable && <div className="mt-0.5 text-[10px] text-muted" title="Present days ÷ working days × 20">suggest {fmtNum(r.suggestedAttendance)}</div>}
                        </Td>
                      ))}
                      <Td className="text-center tabular">{extra ? <span className="font-semibold text-emerald-600 dark:text-emerald-400">+{fmtNum(extra)}</span> : '—'}</Td>
                      <Td>
                        {r.hasVariable ? (
                          <div className="w-28">
                            <div className="flex justify-between text-xs"><b className="tabular">{fmtNum(final(s))}%</b><span className="text-muted tabular">{fmtNum(total(s))}+{fmtNum(extra)}</span></div>
                            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-200/70 dark:bg-white/10">
                              <div className={cn('h-full rounded-full', final(s) >= 80 ? 'bg-emerald-500' : final(s) >= 60 ? 'bg-amber-500' : 'bg-rose-500')} style={{ width: `${(final(s) / 120) * 100}%` }} />
                            </div>
                          </div>
                        ) : '—'}
                      </Td>
                      <Td><VerifyBadge status={statusOf(r)} /></Td>
                      <Td className="text-right whitespace-nowrap">
                        {r.hasVariable && <Button size="icon" variant="ghost" aria-label="Details" onClick={() => setDetail(r)}><SlidersHorizontal className="size-4" /></Button>}
                        {isHr && !locked && r.card?.status === 'HrVerified' && <Button size="icon" variant="ghost" aria-label="Reopen" onClick={() => reopen.mutate([r.employeeId])}><Undo2 className="size-4" /></Button>}
                      </Td>
                    </tr>
                  )
                })}
              </tbody>
            </Table>
          )}
      </Card>

      {detail && (
        <ScoreDrawer row={detail} initial={scoresOf(detail)} readOnly={!editable(detail)} loading={saveMany.isPending} onClose={() => setDetail(null)}
          onSave={(s) => saveMany.mutate([toInput(detail.employeeId, s)], { onSuccess: () => setDetail(null) })} />
      )}
    </div>
  )
}

function Slider({ label, value, max, onChange, disabled }: { label: string; value: number; max: number; onChange: (v: number) => void; disabled?: boolean }) {
  return (
    <div>
      <div className="mb-1 flex justify-between text-sm"><span className="font-medium">{label}</span><span className="tabular"><b>{fmtNum(value)}</b><span className="text-muted"> / {max}</span></span></div>
      <input type="range" min={0} max={max} step={0.5} value={value} disabled={disabled} onChange={(e) => onChange(Number(e.target.value))}
        className="w-full cursor-pointer accent-[var(--color-brand-600)] disabled:cursor-not-allowed" aria-label={label} />
    </div>
  )
}

function ScoreDrawer({ row, initial, readOnly, loading, onClose, onSave }: { row: ScorecardRow; initial: Scores; readOnly: boolean; loading: boolean; onClose: () => void; onSave: (s: Scores) => void }) {
  const [s, setS] = useState(initial)
  const extra = s.addAttendance + s.addPerformance + s.addTechnical
  const needRemarks = extra > 0 && !s.remarks.trim()
  return (
    <Drawer open onClose={onClose} title={`Scorecard · ${row.name}`} description={`${row.employeeCode} · ${row.department}${row.manager ? ` · reports to ${row.manager}` : ''}`}
      footer={readOnly ? <Button variant="secondary" onClick={onClose}>Close</Button> : <>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button loading={loading} disabled={needRemarks} onClick={() => onSave(s)}>Save scorecard</Button>
      </>}>
      <div className="mb-5 flex items-center justify-between rounded-2xl bg-aurora p-4">
        <div>
          <div className="text-xs text-muted">Final score</div>
          <div className="font-display text-3xl font-extrabold tabular">{fmtNum(final(s))}%</div>
          <div className="text-xs text-muted">PI payable {inr0((row.piMonthly * final(s)) / 100)} of {inr0(row.piMonthly)}</div>
        </div>
        <div className="text-right text-xs text-muted">
          <div>Present {fmtNum(row.presentDays)} of {fmtNum(row.workingDays)} days</div>
          <div>Suggested attendance <b className="text-fg">{fmtNum(row.suggestedAttendance)}</b></div>
          {row.card && <div className="mt-1"><VerifyBadge status={row.card.status} /></div>}
        </div>
      </div>
      <div className="space-y-4">
        <Slider label="Attendance" value={s.attendance} max={20} disabled={readOnly} onChange={(v) => setS({ ...s, attendance: v })} />
        <Slider label="Performance" value={s.performance} max={40} disabled={readOnly} onChange={(v) => setS({ ...s, performance: v })} />
        <Slider label="Technical" value={s.technical} max={30} disabled={readOnly} onChange={(v) => setS({ ...s, technical: v })} />
        <Slider label="Discipline" value={s.discipline} max={10} disabled={readOnly} onChange={(v) => setS({ ...s, discipline: v })} />
        <div className="border-t border-border pt-4 text-xs font-semibold tracking-wider text-muted uppercase">Additional points (final capped at 120)</div>
        {EXTRA.map((k) => (
          <Slider key={k} label={k === 'addAttendance' ? 'Extra · attendance' : k === 'addPerformance' ? 'Extra · performance' : 'Extra · technical'} value={s[k]} max={20}
            disabled={readOnly} onChange={(v) => setS({ ...s, [k]: v })} />
        ))}
        <Field label="Remarks" required={extra > 0} error={needRemarks ? 'Explain why additional points were given.' : undefined}>
          <Textarea value={s.remarks} disabled={readOnly} onChange={(e) => setS({ ...s, remarks: e.target.value })} placeholder="Highlights, concerns, context for HR…" />
        </Field>
      </div>
    </Drawer>
  )
}
