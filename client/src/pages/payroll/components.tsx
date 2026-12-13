// Shared building blocks for the payroll screens.
import { useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronLeft, ChevronRight, Eye, EyeOff, Lock, Printer, Search, ShieldCheck, X } from 'lucide-react'
import { api, type ApiError } from '../../lib/api'
import { useEmployeeLookup } from '../../lib/queries'
import type { PayrollRunStatus, PayslipDoc, VariableStatus } from '../../lib/types/payroll'
import { cn, fmtDate } from '../../lib/utils'
import { Avatar, Badge, Button, Field, Input } from '../../components/ui'
import { fmtNum, inr, monthLabel, RUN_STEPS, runLabel, runStepIndex, runTone, rupeesInWords, shiftMonth, unlockStore, verifyLabel, verifyTone } from './format'

// ---------------------------------------------------------------- badges
export function RunStatusBadge({ status }: { status: PayrollRunStatus }) {
  return <Badge tone={runTone[status]} dot>{runLabel[status]}</Badge>
}
export function VerifyBadge({ status }: { status: VariableStatus }) {
  return <Badge tone={verifyTone[status]} dot>{verifyLabel[status]}</Badge>
}

// ---------------------------------------------------------------- month navigator
export function MonthNav({ year, month, onChange, max }: { year: number; month: number; onChange: (v: { year: number; month: number }) => void; max?: { year: number; month: number } }) {
  const next = shiftMonth(year, month, 1)
  const atMax = !!max && (next.year > max.year || (next.year === max.year && next.month > max.month))
  return (
    <div className="inline-flex items-center gap-1 rounded-xl border border-border bg-surface/80 p-1">
      <Button variant="ghost" size="icon" className="size-8" aria-label="Previous month" onClick={() => onChange(shiftMonth(year, month, -1))}><ChevronLeft className="size-4" /></Button>
      <span className="min-w-32 text-center text-sm font-semibold tabular">{monthLabel(year, month)}</span>
      <Button variant="ghost" size="icon" className="size-8" aria-label="Next month" disabled={atMax} onClick={() => onChange(next)}><ChevronRight className="size-4" /></Button>
    </div>
  )
}

// ---------------------------------------------------------------- run stepper
export function RunStepper({ status, active, onSelect }: { status: PayrollRunStatus; active: number; onSelect: (i: number) => void }) {
  const done = runStepIndex(status)
  const steps = RUN_STEPS.slice(0, 4)
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {steps.map((s, i) => {
        const complete = i < done || status === 'Published'
        const current = i === done && status !== 'Published'
        return (
          <button key={s.status} type="button" onClick={() => onSelect(i)}
            className={cn('card relative flex cursor-pointer items-center gap-3 p-3 text-left transition-all',
              active === i ? 'ring-2 ring-brand-500/60' : 'hover:ring-1 hover:ring-brand-300/50')}>
            <span className={cn('grid size-9 shrink-0 place-items-center rounded-xl text-sm font-bold ring-1 ring-inset',
              complete ? 'bg-gradient-to-br from-emerald-400 to-teal-600 text-white ring-white/25'
                : current ? 'bg-brand-gradient text-white ring-white/25' : 'bg-surface-2 text-muted ring-border')}>
              {complete ? <Check className="size-4" /> : i + 1}
            </span>
            <span className="min-w-0">
              <span className="block text-[11px] font-semibold tracking-wider text-muted uppercase">Step {i + 1}</span>
              <span className="block truncate text-sm font-semibold">{s.label}</span>
            </span>
          </button>
        )
      })}
    </div>
  )
}

// ---------------------------------------------------------------- employee picker (searchable)
export function EmployeePicker({ value, onChange, placeholder = 'Search employee by name or code…' }: { value: number | null; onChange: (id: number | null) => void; placeholder?: string }) {
  const { data = [] } = useEmployeeLookup()
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const selected = data.find((e) => e.id === value)
  const list = useMemo(() => {
    const s = q.trim().toLowerCase()
    return (s ? data.filter((e) => e.name.toLowerCase().includes(s) || e.employeeCode.toLowerCase().includes(s)) : data).slice(0, 30)
  }, [data, q])
  const box = useRef<HTMLDivElement>(null)
  if (selected && !open)
    return (
      <div className="flex h-10 items-center gap-2 rounded-xl border border-border bg-surface/90 px-2">
        <Avatar name={selected.name} id={selected.id} size="xs" />
        <span className="min-w-0 flex-1 truncate text-sm"><b>{selected.name}</b> <span className="text-muted">· {selected.employeeCode} · {selected.designation}</span></span>
        <Button variant="ghost" size="icon" className="size-7" aria-label="Clear" onClick={() => { onChange(null); setOpen(true) }}><X className="size-3.5" /></Button>
      </div>
    )
  return (
    <div ref={box} className="relative" onBlur={(e) => { if (!box.current?.contains(e.relatedTarget as Node)) setOpen(false) }}>
      <Input icon={<Search />} value={q} placeholder={placeholder} onFocus={() => setOpen(true)} onChange={(e) => { setQ(e.target.value); setOpen(true) }} />
      {open && (
        <div className="card absolute z-30 mt-1 max-h-72 w-full overflow-y-auto !bg-surface p-1 shadow-xl">
          {list.length === 0 && <div className="px-3 py-4 text-center text-sm text-muted">No matches</div>}
          {list.map((e) => (
            <button key={e.id} type="button" onMouseDown={(ev) => ev.preventDefault()} onClick={() => { onChange(e.id); setQ(''); setOpen(false) }}
              className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-brand-50/70 dark:hover:bg-white/5">
              <Avatar name={e.name} id={e.id} size="xs" />
              <span className="min-w-0 flex-1 truncate"><b>{e.name}</b> <span className="text-muted">· {e.employeeCode}</span></span>
              <span className="truncate text-xs text-muted">{e.department}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- money input
export function MoneyInput({ value, onChange, className, disabled, max }: { value: number; onChange: (v: number) => void; className?: string; disabled?: boolean; max?: number }) {
  return (
    <div className="relative">
      <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-muted">₹</span>
      <Input type="number" min={0} max={max} step="0.01" inputMode="decimal" disabled={disabled} className={cn('pl-7 text-right tabular', className)}
        value={Number.isFinite(value) ? value : 0} onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0))} />
    </div>
  )
}

/** Label/value row used in salary breakdowns. */
export function Line({ label, value, strong, muted, className }: { label: ReactNode; value: ReactNode; strong?: boolean; muted?: boolean; className?: string }) {
  return (
    <div className={cn('flex items-center justify-between gap-3 py-1.5 text-sm', strong && 'font-bold', muted && 'text-muted', className)}>
      <span>{label}</span><span className="tabular">{value}</span>
    </div>
  )
}

// ---------------------------------------------------------------- unlock gate
export function UnlockPanel({ title = 'Salary details are locked', description = 'Confirm your password to view amounts. They lock again after 10 minutes or when you leave.' }: { title?: string; description?: string }) {
  const [pw, setPw] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!pw) return setError('Enter your password.')
    setBusy(true); setError(undefined)
    try {
      const r = await api.post<{ token: string; expiresAt: string }>('/api/payroll/unlock', { password: pw })
      unlockStore.set(r.token, r.expiresAt)
      setPw('')
    } catch (err) {
      setError((err as ApiError).field?.('password') ?? (err as Error).message)
    } finally { setBusy(false) }
  }
  return (
    <div className="relative overflow-hidden rounded-3xl border border-border bg-aurora p-6 sm:p-8">
      <div className="pointer-events-none absolute -top-16 -right-12 size-56 rounded-full bg-brand-400/20 blur-3xl" />
      <form onSubmit={submit} className="relative mx-auto flex max-w-md flex-col items-center text-center">
        <div className="mb-4 grid size-14 place-items-center rounded-2xl bg-brand-gradient text-white shadow-[0_12px_28px_-10px_rgb(106_61_245/0.8)] ring-1 ring-white/30 ring-inset"><Lock className="size-6" /></div>
        <h2 className="font-display text-xl font-extrabold">{title}</h2>
        <p className="mt-1 text-sm text-muted">{description}</p>
        <div className="mt-5 w-full text-left">
          <Field label="Your password" error={error}>
            <div className="relative">
              <Input type={show ? 'text' : 'password'} autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} aria-invalid={!!error} autoFocus />
              <button type="button" onClick={() => setShow((s) => !s)} className="absolute top-1/2 right-3 -translate-y-1/2 cursor-pointer text-muted hover:text-fg" aria-label={show ? 'Hide password' : 'Show password'}>
                {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
          </Field>
        </div>
        <Button type="submit" className="mt-4 w-full" loading={busy} icon={<ShieldCheck className="size-4" />}>Unlock salary</Button>
      </form>
    </div>
  )
}

// ---------------------------------------------------------------- payslip document (paper style, prints cleanly)
const PRINT_CSS = `
@media screen { .payslip-print-portal { display: none !important; } }
@media print {
  body > *:not(.payslip-print-portal) { display: none !important; }
  .payslip-print-portal { display: block !important; }
  .payslip-print-portal * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  @page { size: A4; margin: 10mm; }
}`

export function PayslipDocument({ doc, className }: { doc: PayslipDoc; className?: string }) {
  const e = doc.employee
  const rows = Math.max(doc.earnings.length, doc.deductions.length)
  const info: [string, ReactNode][] = [
    ['Employee code', e.code], ['Name', e.name], ['Designation', e.designation ?? '—'], ['Department', e.department ?? '—'],
    ['Date of joining', fmtDate(e.dateOfJoining)], ['Bank', e.bankName ?? '—'], ['Account no.', e.account || '—'], ['PAN', e.pan ?? '—'],
    ['UAN', e.uan ?? '—'], ['Working days', fmtNum(doc.workingDays)], ['LOP days', fmtNum(doc.lopDays)], ['Paid days', fmtNum(doc.paidDays)],
  ]
  return (
    <article className={cn('payslip mx-auto w-full max-w-[820px] overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-[0_24px_60px_-30px_rgb(40_20_120/0.45)]', className)}>
      <header className="relative overflow-hidden bg-gradient-to-br from-indigo-600 via-violet-600 to-fuchsia-600 px-7 py-6 text-white">
        <div className="pointer-events-none absolute -top-16 -right-10 size-56 rounded-full bg-white/15 blur-2xl" />
        <div className="relative flex flex-wrap items-end justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="grid size-12 place-items-center rounded-2xl bg-white/20 text-lg font-black ring-1 ring-white/40 ring-inset">{doc.company.slice(0, 3).toUpperCase()}</div>
            <div>
              <div className="text-xl font-extrabold tracking-tight">{doc.company}</div>
              <div className="text-xs text-white/80">Payslip — strictly confidential</div>
            </div>
          </div>
          <div className="text-right">
            <div className="text-[11px] font-semibold tracking-[0.18em] text-white/75 uppercase">Pay period</div>
            <div className="text-2xl font-extrabold">{doc.monthName}</div>
          </div>
        </div>
      </header>

      <section className="grid grid-cols-2 gap-x-6 gap-y-2.5 border-b border-slate-200 px-7 py-5 text-sm sm:grid-cols-3">
        {info.map(([k, v]) => (
          <div key={k} className="min-w-0">
            <div className="text-[10.5px] font-semibold tracking-wider text-slate-500 uppercase">{k}</div>
            <div className="truncate font-semibold">{v}</div>
          </div>
        ))}
      </section>

      <section className="px-7 py-5">
        <div className="grid grid-cols-1 overflow-hidden rounded-xl border border-slate-200 sm:grid-cols-2">
          {(['Earnings', 'Deductions'] as const).map((side, si) => {
            const lines = si === 0 ? doc.earnings : doc.deductions
            const total = si === 0 ? doc.gross : doc.totalDeductions
            return (
              <div key={side} className={cn('flex flex-col', si === 1 && 'border-t border-slate-200 sm:border-t-0 sm:border-l')}>
                <div className={cn('flex justify-between px-4 py-2.5 text-[11px] font-bold tracking-wider uppercase', si === 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700')}>
                  <span>{side}</span><span>Amount</span>
                </div>
                {Array.from({ length: rows }).map((_, i) => (
                  <div key={i} className="flex min-h-9 items-center justify-between border-t border-slate-100 px-4 py-2 text-sm">
                    <span className="text-slate-700">{lines[i]?.label ?? ''}</span>
                    <span className="font-medium tabular-nums">{lines[i] ? inr(lines[i].amount) : ''}</span>
                  </div>
                ))}
                <div className="mt-auto flex items-center justify-between border-t border-slate-200 bg-slate-50 px-4 py-2.5 text-sm font-bold">
                  <span>{si === 0 ? 'Gross earnings' : 'Total deductions'}</span><span className="tabular-nums">{inr(total)}</span>
                </div>
              </div>
            )
          })}
        </div>
        {doc.roundOff !== 0 && (
          <div className="mt-2 text-right text-xs text-slate-500">Rounded off: {doc.roundOff > 0 ? '+' : ''}{inr(doc.roundOff)}</div>
        )}
      </section>

      <section className="mx-7 mb-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-gradient-to-br from-indigo-50 via-violet-50 to-fuchsia-50 px-6 py-5 ring-1 ring-violet-100 ring-inset">
        <div>
          <div className="text-[11px] font-bold tracking-[0.16em] text-violet-700 uppercase">Net pay</div>
          <div className="text-4xl font-black tracking-tight text-slate-900 tabular-nums">{inr(doc.net)}</div>
          <div className="mt-1 text-sm text-slate-600 italic">{rupeesInWords(doc.net)}</div>
        </div>
        <div className="text-right text-xs text-slate-500">
          <div>Employer PF: <b className="text-slate-700">{inr(doc.employerPf)}</b></div>
          {doc.employerEsi > 0 && <div>Employer ESI: <b className="text-slate-700">{inr(doc.employerEsi)}</b></div>}
          {doc.variablePercent !== null && <div>Variable score: <b className="text-slate-700">{fmtNum(doc.variablePercent)}%</b></div>}
        </div>
      </section>
      <footer className="border-t border-slate-200 px-7 py-3 text-center text-[11px] text-slate-500">
        This is a system-generated payslip and does not require a signature.{doc.publishedAt ? ` Published ${fmtDate(doc.publishedAt)}.` : ''}
      </footer>
    </article>
  )
}

/** Renders the payslip on screen plus a print-only copy at the body root, so window.print() prints just the payslip. */
export function PrintablePayslip({ doc, actions }: { doc: PayslipDoc; actions?: ReactNode }) {
  return (
    <div className="space-y-4">
      <style>{PRINT_CSS}</style>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {actions}
        <Button variant="secondary" icon={<Printer className="size-4" />} onClick={() => window.print()}>Print / save PDF</Button>
      </div>
      <PayslipDocument doc={doc} />
      {createPortal(<div className="payslip-print-portal"><PayslipDocument doc={doc} className="max-w-none rounded-none border-0 shadow-none" /></div>, document.body)}
    </div>
  )
}
