// Payroll helpers: Indian-rupee formatting, amount in words, month labels and the in-memory salary unlock.
import { useSyncExternalStore } from 'react'
import type { PayrollRunStatus, PayVerifyStatus, VariableStatus } from '../../lib/types/payroll'
import type { Tone } from '../../components/ui'

const inrFmt = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 })
const inr0Fmt = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 })

/** ₹1,23,456.00 */
export const inr = (v: number | null | undefined) => (v === null || v === undefined ? '—' : inrFmt.format(v))
/** ₹1,23,456 */
export const inr0 = (v: number | null | undefined) => (v === null || v === undefined ? '—' : inr0Fmt.format(v))
/** Compact: ₹12.4L, ₹1.2Cr, ₹45.6K */
export function inrShort(v: number | null | undefined) {
  if (v === null || v === undefined) return '—'
  const a = Math.abs(v)
  if (a >= 1e7) return `₹${(v / 1e7).toFixed(2)}Cr`
  if (a >= 1e5) return `₹${(v / 1e5).toFixed(1)}L`
  if (a >= 1e3) return `₹${(v / 1e3).toFixed(1)}K`
  return inr0(v)
}
export const fmtNum = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1))

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen',
  'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen']
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']
function twoDigits(n: number) { return n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ' ' + ONES[n % 10] : ''}` }
function threeDigits(n: number) {
  const h = Math.floor(n / 100), r = n % 100
  return [h ? `${ONES[h]} Hundred` : '', r ? twoDigits(r) : ''].filter(Boolean).join(' ')
}
/** Indian numbering: 1,23,45,678 → "One Crore Twenty Three Lakh Forty Five Thousand Six Hundred Seventy Eight". */
export function numberToWordsIn(num: number): string {
  let n = Math.floor(Math.abs(num))
  if (n === 0) return 'Zero'
  const parts: string[] = []
  const crore = Math.floor(n / 1e7); n %= 1e7
  const lakh = Math.floor(n / 1e5); n %= 1e5
  const thousand = Math.floor(n / 1e3); n %= 1e3
  if (crore) parts.push(`${crore >= 100 ? numberToWordsIn(crore) : twoDigits(crore)} Crore`)
  if (lakh) parts.push(`${twoDigits(lakh)} Lakh`)
  if (thousand) parts.push(`${twoDigits(thousand)} Thousand`)
  if (n) parts.push(threeDigits(n))
  return parts.join(' ')
}
export function rupeesInWords(amount: number) {
  const rupees = Math.floor(Math.abs(amount))
  const paise = Math.round((Math.abs(amount) - rupees) * 100)
  return `Rupees ${numberToWordsIn(rupees)}${paise ? ` and ${twoDigits(paise)} Paise` : ''} Only`
}

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
export const monthLabel = (y: number, m: number) => `${MONTHS[m - 1]} ${y}`
export const monthShort = (y: number, m: number) => `${MONTHS[m - 1].slice(0, 3)} ${String(y).slice(2)}`
export function shiftMonth(y: number, m: number, delta: number) {
  const d = new Date(y, m - 1 + delta, 1)
  return { year: d.getFullYear(), month: d.getMonth() + 1 }
}

export const RUN_STEPS: { status: PayrollRunStatus; label: string }[] = [
  { status: 'Draft', label: 'Attendance & LOP' },
  { status: 'AttendanceVerified', label: 'Variable pay' },
  { status: 'VariablesVerified', label: 'Payslip review' },
  { status: 'Reviewed', label: 'Publish' },
  { status: 'Published', label: 'Published' },
]
export const runStepIndex = (s: PayrollRunStatus) => RUN_STEPS.findIndex((x) => x.status === s)

export const runTone: Record<PayrollRunStatus, Tone> = { Draft: 'gray', AttendanceVerified: 'blue', VariablesVerified: 'violet', Reviewed: 'amber', Published: 'green' }
export const runLabel: Record<PayrollRunStatus, string> = {
  Draft: 'Draft', AttendanceVerified: 'Attendance verified', VariablesVerified: 'Variables verified', Reviewed: 'Reviewed', Published: 'Published',
}
export const verifyTone: Record<VariableStatus, Tone> = { Pending: 'amber', TlVerified: 'blue', HrVerified: 'green', NotApplicable: 'gray', NotScored: 'red' }
export const verifyLabel: Record<VariableStatus, string> = {
  Pending: 'Pending', TlVerified: 'TL verified', HrVerified: 'HR verified', NotApplicable: 'No variable', NotScored: 'Not scored',
}
export const isVerify = (s: string): s is PayVerifyStatus => s === 'Pending' || s === 'TlVerified' || s === 'HrVerified'

// ---------------------------------------------------------------- salary unlock (memory only, never persisted)
let unlock: { token: string; expiresAt: number } | null = null
const listeners = new Set<() => void>()
let timer: ReturnType<typeof setTimeout> | undefined
const emit = () => listeners.forEach((l) => l())

export const unlockStore = {
  set(token: string, expiresAt: string) {
    unlock = { token, expiresAt: new Date(expiresAt.endsWith('Z') ? expiresAt : expiresAt + 'Z').getTime() }
    clearTimeout(timer)
    timer = setTimeout(() => unlockStore.clear(), Math.max(0, unlock.expiresAt - Date.now()))
    emit()
  },
  clear() { unlock = null; clearTimeout(timer); emit() },
  token: () => (unlock && unlock.expiresAt > Date.now() ? unlock.token : null),
  subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l) } },
}
/** Current unlock token (null when locked). Re-renders when it changes or expires. */
export function useUnlockToken() {
  return useSyncExternalStore(unlockStore.subscribe, unlockStore.token, () => null)
}
