import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Banknote, CalendarDays, FileText, Lock, ReceiptIndianRupee, ShieldCheck, Sparkles } from 'lucide-react'
import { api, ApiError } from '../../lib/api'
import type { MyPayslipRow, PayProfile, PayslipDoc, SalaryRevision } from '../../lib/types/payroll'
import { cn, fmtDate } from '../../lib/utils'
import { Button, Card, CardHeader, EmptyState, ErrorState, PageHeader, Skeleton } from '../../components/ui'
import { Line, PrintablePayslip, UnlockPanel } from './components'
import { fmtNum, inr, inr0, monthLabel, unlockStore, useUnlockToken } from './format'

export default function MyPayslips() {
  const token = useUnlockToken()
  const list = useQuery({ queryKey: ['payroll', 'my', 'payslips'], queryFn: () => api.get<MyPayslipRow[]>('/api/payroll/my/payslips') })
  const profile = useQuery({ queryKey: ['payroll', 'my', 'profile'], queryFn: () => api.get<PayProfile>('/api/payroll/my/profile') })
  const [picked, setPicked] = useState<number | null>(null)
  const selected = picked ?? list.data?.[0]?.id ?? null

  return (
    <div>
      <PageHeader title="My payslips" subtitle="Monthly payslips, salary and bank details" icon={<ReceiptIndianRupee />}
        actions={token && <Button variant="secondary" icon={<Lock className="size-4" />} onClick={() => unlockStore.clear()}>Lock salary</Button>} />
      <div className="grid gap-6 xl:grid-cols-[300px_1fr]">
        <div className="space-y-6">
          <Card>
            <CardHeader title="Payslips" subtitle="Published months" icon={<CalendarDays className="size-4.5" />} />
            <div className="px-3 pb-3">
              {list.isLoading ? <div className="space-y-2 p-2">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-12" />)}</div>
                : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} />
                : !list.data?.length ? <EmptyState icon={<FileText />} title="No payslips yet" description="You'll get a notification when your first payslip is published." />
                : list.data.map((p) => (
                  <button key={p.id} type="button" onClick={() => setPicked(p.id)}
                    className={cn('flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors',
                      selected === p.id ? 'bg-brand-50 ring-1 ring-brand-200 dark:bg-brand-500/10 dark:ring-brand-500/30' : 'hover:bg-surface-2')}>
                    <span className="grid size-9 place-items-center rounded-xl bg-gradient-to-br from-brand-500 to-violet-600 text-white ring-1 ring-white/25 ring-inset"><FileText className="size-4" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold">{monthLabel(p.year, p.month)}</span>
                      <span className="block text-xs text-muted">{fmtNum(p.workingDays - p.lopDays)}/{fmtNum(p.workingDays)} paid days{p.publishedAt ? ` · ${fmtDate(p.publishedAt, 'dd MMM')}` : ''}</span>
                    </span>
                  </button>
                ))}
            </div>
          </Card>
          <Card>
            <CardHeader title="Bank & statutory" subtitle="Contact HR to update" icon={<Banknote className="size-4.5" />} />
            <div className="px-5 pb-5">
              {profile.isLoading ? <Skeleton className="h-32" /> : profile.data && (
                <div className="divide-y divide-border/60">
                  <Line label="Bank" value={profile.data.bankName ?? '—'} />
                  <Line label="Account" value={<span className="font-mono">{profile.data.accountNumber || '—'}</span>} />
                  <Line label="IFSC" value={<span className="font-mono">{profile.data.ifsc ?? '—'}</span>} />
                  <Line label="PAN" value={<span className="font-mono">{profile.data.pan || '—'}</span>} />
                  <Line label="UAN" value={<span className="font-mono">{profile.data.uan ?? '—'}</span>} />
                  <Line label="PF no." value={<span className="font-mono text-xs">{profile.data.pfNumber ?? '—'}</span>} />
                </div>
              )}
            </div>
          </Card>
          {token && <MySalaryCard token={token} />}
        </div>

        <div>
          {!token ? <UnlockPanel /> : selected === null ? (
            list.isLoading ? <Skeleton className="h-[640px] rounded-2xl" /> : <Card><EmptyState icon={<FileText />} title="No payslip selected" /></Card>
          ) : <PayslipViewer id={selected} token={token} />}
        </div>
      </div>
    </div>
  )
}

function PayslipViewer({ id, token }: { id: number; token: string }) {
  const q = useQuery({
    queryKey: ['payroll', 'my', 'payslip', id, token],
    queryFn: () => api.post<PayslipDoc>(`/api/payroll/my/payslips/${id}/view`, { token }),
    staleTime: 5 * 60_000, gcTime: 0, retry: false,
  })
  useEffect(() => { if (q.error instanceof ApiError && q.error.status === 403) unlockStore.clear() }, [q.error])
  if (q.isLoading) return <Skeleton className="h-[640px] rounded-2xl" />
  if (q.isError || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  return <PrintablePayslip doc={q.data} />
}

function MySalaryCard({ token }: { token: string }) {
  const q = useQuery({ queryKey: ['payroll', 'my', 'salary', token], queryFn: () => api.post<SalaryRevision | null>('/api/payroll/my/salary', { token }), gcTime: 0, retry: false })
  return (
    <Card>
      <CardHeader title="My salary" subtitle={q.data ? `Effective ${fmtDate(q.data.effectiveFrom, 'MMM yyyy')}` : undefined} icon={<ShieldCheck className="size-4.5" />} />
      <div className="px-5 pb-5">
        {q.isLoading ? <Skeleton className="h-32" /> : !q.data ? <p className="text-sm text-muted">No salary on record.</p> : (
          <>
            <div className="mb-3 rounded-2xl bg-aurora p-4">
              <div className="text-xs text-muted">Annual CTC</div>
              <div className="font-display text-2xl font-extrabold text-gradient tabular">{inr0(q.data.annualCtc)}</div>
            </div>
            <Line label="Monthly gross" value={inr(q.data.gross)} />
            <Line label="Monthly net (before tax)" value={inr(q.data.net)} />
            {q.data.pi > 0 && <Line label={<span className="inline-flex items-center gap-1"><Sparkles className="size-3.5 text-amber-500" /> Variable at 100%</span>} value={inr(q.data.pi)} />}
            <Line label="Employer PF + ESI" value={inr(q.data.employerPf + q.data.employerEsi)} muted />
          </>
        )}
      </div>
    </Card>
  )
}
