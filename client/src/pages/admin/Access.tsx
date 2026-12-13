import { Fragment, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Check, KeyRound, Lock, LockOpen, LogIn, Minus, Search, ShieldCheck, ShieldX, UserCheck, Users } from 'lucide-react'
import {
  Avatar, Badge, Button, Card, CardHeader, ConfirmDialog, EmptyState, ErrorState, Input, PageHeader, Pagination, Segmented, Select, Skeleton, Stat, Table, Tabs, Td, Th, useDebounced,
} from '../../components/ui'
import { api, qs } from '../../lib/api'
import { useAction } from '../../lib/queries'
import { useAuth } from '../../lib/auth'
import { ago, cn, fmtDate, fmtTime } from '../../lib/utils'

interface AccessUser {
  id: number; employeeId: number; login: string; name: string; employeeCode: string; department: string; designation: string
  role: string; isActive: boolean; failedLogins: number; locked: boolean; lockedUntil: string | null; lastLoginAt: string | null; mustChangePassword: boolean
}
interface AccessSummary {
  active: number; locked: number; mustChange: number; activeToday: number
  byRole: { role: string; count: number }[]; daily: { date: string; success: number; failed: number }[]
}
interface LoginRow { id: number; success: boolean; at: string; ip: string | null; userId: number | null; employeeId: number | null; name: string; login: string | null; role: string | null }
interface Paged<T> { total: number; page: number; pageSize: number; items: T[] }

type Tab = 'users' | 'roles' | 'logins'
const ROLE_TONE: Record<string, 'brand' | 'violet' | 'blue' | 'gray'> = { Admin: 'brand', HR: 'violet', Manager: 'blue', Employee: 'gray' }

export default function Access() {
  const [tab, setTab] = useState<Tab>('users')
  const summary = useQuery({ queryKey: ['access', 'summary'], queryFn: () => api.get<AccessSummary>('/api/access/summary') })
  const s = summary.data
  return (
    <div className="space-y-6">
      <PageHeader title="Roles & access" subtitle="Who can sign in, what each role can do, and recent sign-in activity." icon={<ShieldCheck />} />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {s ? <>
          <Stat label="Active accounts" value={s.active} icon={<Users />} tone="brand" />
          <Stat label="Signed in today" value={s.activeToday} icon={<LogIn />} tone="green" />
          <Stat label="Locked accounts" value={s.locked} icon={<Lock />} tone={s.locked ? 'red' : 'green'} />
          <Stat label="Must change password" value={s.mustChange} icon={<KeyRound />} tone="amber" />
        </> : Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-21 rounded-2xl" />)}
      </div>
      <Card>
        <div className="px-3 pt-2">
          <Tabs value={tab} onChange={setTab} tabs={[{ value: 'users', label: 'Users & accounts' }, { value: 'roles', label: 'Role permissions' }, { value: 'logins', label: 'Sign-in history' }]} />
        </div>
        {tab === 'users' && <UsersTab />}
        {tab === 'roles' && <RolesTab summary={s} />}
        {tab === 'logins' && <LoginsTab summary={s} />}
      </Card>
    </div>
  )
}

// ---------------------------------------------------------------- users
function UsersTab() {
  const { user: me, isAdmin } = useAuth()
  const [search, setSearch] = useState('')
  const [role, setRole] = useState('')
  const [status, setStatus] = useState<'all' | 'active' | 'locked' | 'inactive'>('all')
  const q = useDebounced(search)
  const users = useQuery({ queryKey: ['access', 'users', q, role], queryFn: () => api.get<AccessUser[]>(`/api/access/users${qs({ search: q, role })}`) })
  const [confirm, setConfirm] = useState<{ u: AccessUser; kind: 'unlock' | 'deactivate' | 'activate' } | null>(null)
  const unlock = useAction((id: number) => api.post(`/api/access/users/${id}/unlock`), { success: 'Account unlocked', invalidate: [['access']] })
  const setActive = useAction(({ id, active }: { id: number; active: boolean }) => api.post(`/api/access/users/${id}/active`, { active }), { success: 'Account updated', invalidate: [['access']] })

  const rows = useMemo(() => (users.data ?? []).filter((u) =>
    status === 'all' || (status === 'active' && u.isActive && !u.locked) || (status === 'locked' && u.locked) || (status === 'inactive' && !u.isActive)), [users.data, status])

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 border-b border-border p-4">
        <div className="w-full max-w-xs"><Input icon={<Search />} placeholder="Search name, login or code…" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
        <Select value={role} onChange={(e) => setRole(e.target.value)} className="w-40">
          <option value="">All roles</option>{['Admin', 'HR', 'Manager', 'Employee'].map((r) => <option key={r}>{r}</option>)}
        </Select>
        <Segmented size="sm" value={status} onChange={setStatus} options={[{ value: 'all', label: 'All' }, { value: 'active', label: 'Active' }, { value: 'locked', label: 'Locked' }, { value: 'inactive', label: 'Inactive' }]} />
        <span className="ml-auto text-xs text-muted">{rows.length} accounts · change a person's role from their <Link to="/people" className="font-medium text-brand-600 hover:underline dark:text-brand-300">profile</Link></span>
      </div>
      {users.isError ? <ErrorState error={users.error} onRetry={() => users.refetch()} /> : !users.data ? (
        <div className="space-y-2 p-4">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-12" />)}</div>
      ) : rows.length === 0 ? <EmptyState icon={<Users />} title="No accounts match" description="Try another search or filter." /> : (
        <Table>
          <thead><tr><Th>Person</Th><Th>Login</Th><Th>Role</Th><Th>Status</Th><Th>Last sign-in</Th><Th className="text-right">Actions</Th></tr></thead>
          <tbody>
            {rows.map((u) => (
              <tr key={u.id} className="transition-colors hover:bg-brand-50/40 dark:hover:bg-white/[0.03]">
                <Td>
                  <Link to={`/people/${u.employeeId}`} className="flex items-center gap-3">
                    <Avatar id={u.employeeId} name={u.name} size="sm" />
                    <span className="min-w-0 leading-tight"><span className="block truncate font-semibold">{u.name}</span><span className="block truncate text-xs text-muted">{u.employeeCode} · {u.designation}</span></span>
                  </Link>
                </Td>
                <Td className="font-mono text-xs text-muted">{u.login}</Td>
                <Td><Badge tone={ROLE_TONE[u.role] ?? 'gray'}>{u.role}</Badge></Td>
                <Td>
                  <div className="flex flex-wrap gap-1">
                    {!u.isActive ? <Badge tone="gray" dot>Inactive</Badge> : u.locked ? <Badge tone="red" dot>Locked</Badge> : <Badge tone="green" dot>Active</Badge>}
                    {u.mustChangePassword && <Badge tone="amber">Temp password</Badge>}
                    {u.failedLogins > 0 && !u.locked && <Badge tone="amber">{u.failedLogins} failed</Badge>}
                  </div>
                </Td>
                <Td className="text-xs text-muted">{u.lastLoginAt ? <span title={fmtTime(u.lastLoginAt)}>{ago(u.lastLoginAt)}</span> : 'Never'}</Td>
                <Td className="text-right">
                  <div className="flex justify-end gap-1.5">
                    {u.locked && <Button size="sm" variant="secondary" icon={<LockOpen className="size-3.5" />} onClick={() => setConfirm({ u, kind: 'unlock' })}>Unlock</Button>}
                    {u.employeeId !== me?.employeeId && (u.role !== 'Admin' || isAdmin) && (u.isActive
                      ? <Button size="sm" variant="ghost" icon={<ShieldX className="size-3.5" />} onClick={() => setConfirm({ u, kind: 'deactivate' })}>Deactivate</Button>
                      : <Button size="sm" variant="ghost" icon={<UserCheck className="size-3.5" />} onClick={() => setConfirm({ u, kind: 'activate' })}>Activate</Button>)}
                  </div>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      <ConfirmDialog open={!!confirm} onClose={() => setConfirm(null)} loading={unlock.isPending || setActive.isPending}
        tone={confirm?.kind === 'deactivate' ? 'danger' : 'primary'}
        title={confirm?.kind === 'unlock' ? `Unlock ${confirm.u.name}?` : confirm?.kind === 'deactivate' ? `Deactivate ${confirm?.u.name}?` : `Activate ${confirm?.u.name}?`}
        description={confirm?.kind === 'deactivate' ? 'They will be signed out everywhere and cannot sign in until reactivated.' : confirm?.kind === 'unlock' ? 'Clears failed attempts so they can sign in again right away.' : 'They will be able to sign in again.'}
        confirmLabel={confirm?.kind === 'unlock' ? 'Unlock' : confirm?.kind === 'deactivate' ? 'Deactivate' : 'Activate'}
        onConfirm={() => {
          if (!confirm) return
          const done = { onSuccess: () => setConfirm(null) }
          if (confirm.kind === 'unlock') unlock.mutate(confirm.u.id, done)
          else setActive.mutate({ id: confirm.u.id, active: confirm.kind === 'activate' }, done)
        }} />
    </div>
  )
}

// ---------------------------------------------------------------- roles
const ROLES = ['Employee', 'Manager', 'HR', 'Admin'] as const
type Level = 'full' | 'team' | 'own' | 'none'
const MATRIX: { area: string; items: { name: string; access: Record<(typeof ROLES)[number], Level> }[] }[] = [
  { area: 'My workspace', items: [
    { name: 'Attendance, timesheet, leave & permissions', access: { Employee: 'own', Manager: 'own', HR: 'own', Admin: 'own' } },
    { name: 'Payslips & documents', access: { Employee: 'own', Manager: 'own', HR: 'full', Admin: 'full' } },
    { name: 'Helpdesk tickets & tasks', access: { Employee: 'own', Manager: 'team', HR: 'full', Admin: 'full' } },
  ] },
  { area: 'Team', items: [
    { name: 'Approve leave, permissions, timesheets & requests', access: { Employee: 'none', Manager: 'team', HR: 'full', Admin: 'full' } },
    { name: 'Team attendance board & reports', access: { Employee: 'none', Manager: 'team', HR: 'full', Admin: 'full' } },
    { name: 'Performance scorecards & weekly reviews', access: { Employee: 'own', Manager: 'team', HR: 'full', Admin: 'full' } },
  ] },
  { area: 'Organisation', items: [
    { name: 'People directory & org chart', access: { Employee: 'full', Manager: 'full', HR: 'full', Admin: 'full' } },
    { name: 'Private employee details (contact, address, bank)', access: { Employee: 'own', Manager: 'team', HR: 'full', Admin: 'full' } },
  ] },
  { area: 'HR', items: [
    { name: 'Add & edit employees, reset passwords', access: { Employee: 'none', Manager: 'none', HR: 'full', Admin: 'full' } },
    { name: 'Payroll runs, salary structures', access: { Employee: 'none', Manager: 'none', HR: 'full', Admin: 'full' } },
    { name: 'Shifts, attendance tools, recruitment, documents', access: { Employee: 'none', Manager: 'none', HR: 'full', Admin: 'full' } },
    { name: 'HR settings, analytics, audit log, access', access: { Employee: 'none', Manager: 'none', HR: 'full', Admin: 'full' } },
    { name: 'Grant or remove the Admin role', access: { Employee: 'none', Manager: 'none', HR: 'none', Admin: 'full' } },
  ] },
]

function LevelCell({ level }: { level: Level }) {
  if (level === 'none') return <span className="inline-grid size-7 place-items-center rounded-lg text-muted/50"><Minus className="size-4" /></span>
  const cfg = { full: ['Everyone', 'from-emerald-400 to-teal-600'], team: ['Their team', 'from-sky-400 to-blue-600'], own: ['Own only', 'from-brand-500 to-violet-600'] }[level]
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium">
      <span className={cn('grid size-6 place-items-center rounded-lg bg-gradient-to-br text-white shadow-sm', cfg[1])}><Check className="size-3.5" /></span>{cfg[0]}
    </span>
  )
}

function RolesTab({ summary }: { summary?: AccessSummary }) {
  const count = (r: string) => summary?.byRole.find((x) => x.role === r)?.count ?? 0
  return (
    <div className="p-4">
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {ROLES.map((r) => (
          <div key={r} className="rounded-2xl border border-border bg-surface-2/60 p-4">
            <div className="flex items-center justify-between"><Badge tone={ROLE_TONE[r]}>{r}</Badge><span className="font-display text-xl font-extrabold tabular">{count(r)}</span></div>
            <p className="mt-2 text-xs text-muted">{{ Employee: 'Self-service for their own records.', Manager: 'Approves and monitors their reporting line.', HR: 'Runs HR operations for the whole company.', Admin: 'Everything HR can do, plus admin rights.' }[r]}</p>
          </div>
        ))}
      </div>
      <Table>
        <thead><tr><Th>Capability</Th>{ROLES.map((r) => <Th key={r}>{r}</Th>)}</tr></thead>
        <tbody>
          {MATRIX.map((g) => (
            <Fragment key={g.area}>
              <tr><td colSpan={5} className="bg-surface-2/60 px-4 py-2 text-[11px] font-semibold tracking-wider text-muted uppercase">{g.area}</td></tr>
              {g.items.map((i) => (
                <tr key={i.name}><Td className="font-medium">{i.name}</Td>{ROLES.map((r) => <Td key={r}><LevelCell level={i.access[r]} /></Td>)}</tr>
              ))}
            </Fragment>
          ))}
        </tbody>
      </Table>
      <p className="mt-3 text-xs text-muted">"Their team" follows the reporting line in each employee's profile, so managers automatically see everyone who reports to them, directly or indirectly.</p>
    </div>
  )
}

// ---------------------------------------------------------------- sign-ins
function LoginsTab({ summary }: { summary?: AccessSummary }) {
  const [result, setResult] = useState<'all' | 'success' | 'failed'>('all')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [page, setPage] = useState(1)
  const logins = useQuery({
    queryKey: ['access', 'logins', result, from, to, page],
    queryFn: () => api.get<Paged<LoginRow>>(`/api/access/logins${qs({ result: result === 'all' ? undefined : result, from: from || undefined, to: to || undefined, page })}`),
    placeholderData: (p) => p,
  })
  const chart = useMemo(() => (summary?.daily ?? []).map((d) => ({ ...d, label: fmtDate(d.date, 'dd MMM') })), [summary])
  return (
    <div>
      <div className="p-4">
        <CardHeader className="px-0 pt-0" title="Sign-ins, last 30 days" subtitle="Successful and failed attempts per day" icon={<LogIn className="size-4" />} />
        <div className="h-52">
          <ResponsiveContainer>
            <AreaChart data={chart} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
              <defs>
                <linearGradient id="ok" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--color-brand-500)" stopOpacity={0.45} /><stop offset="100%" stopColor="var(--color-brand-500)" stopOpacity={0} /></linearGradient>
                <linearGradient id="bad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#f43f5e" stopOpacity={0.35} /><stop offset="100%" stopColor="#f43f5e" stopOpacity={0} /></linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--color-border)" />
              <XAxis dataKey="label" tick={{ fill: 'var(--color-muted)', fontSize: 11 }} tickLine={false} axisLine={false} interval={4} />
              <YAxis allowDecimals={false} tick={{ fill: 'var(--color-muted)', fontSize: 11 }} tickLine={false} axisLine={false} />
              <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid var(--color-border)', background: 'var(--color-surface)', fontSize: 12 }} />
              <Area type="monotone" dataKey="success" name="Successful" stroke="var(--color-brand-500)" strokeWidth={2} fill="url(#ok)" />
              <Area type="monotone" dataKey="failed" name="Failed" stroke="#f43f5e" strokeWidth={2} fill="url(#bad)" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 border-y border-border p-4">
        <Segmented size="sm" value={result} onChange={(v) => { setResult(v); setPage(1) }} options={[{ value: 'all', label: 'All' }, { value: 'success', label: 'Successful' }, { value: 'failed', label: 'Failed' }]} />
        <Input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1) }} className="w-40" aria-label="From date" />
        <span className="text-xs text-muted">to</span>
        <Input type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(1) }} className="w-40" aria-label="To date" />
        <span className="ml-auto text-xs text-muted">Default range: last 7 days</span>
      </div>
      {logins.isError ? <ErrorState error={logins.error} onRetry={() => logins.refetch()} /> : !logins.data ? (
        <div className="space-y-2 p-4">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-11" />)}</div>
      ) : logins.data.items.length === 0 ? <EmptyState icon={<LogIn />} title="No sign-ins in this range" /> : (
        <>
          <Table>
            <thead><tr><Th>When</Th><Th>Person</Th><Th>Role</Th><Th>Result</Th><Th>IP address</Th></tr></thead>
            <tbody>
              {logins.data.items.map((l) => (
                <tr key={l.id}>
                  <Td className="whitespace-nowrap"><span className="font-medium">{fmtDate(l.at, 'dd MMM yyyy')}</span> <span className="text-xs text-muted">{fmtTime(l.at)}</span></Td>
                  <Td>{l.employeeId ? <Link to={`/people/${l.employeeId}`} className="flex items-center gap-2.5"><Avatar id={l.employeeId} name={l.name} size="xs" /><span className="font-medium">{l.name}</span></Link> : <span className="text-muted">{l.name}</span>}</Td>
                  <Td>{l.role ? <Badge tone={ROLE_TONE[l.role] ?? 'gray'}>{l.role}</Badge> : '—'}</Td>
                  <Td>{l.success ? <Badge tone="green" dot>Signed in</Badge> : <Badge tone="red" dot>Wrong password</Badge>}</Td>
                  <Td className="font-mono text-xs text-muted">{l.ip ?? '—'}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <div className="p-4"><Pagination page={page} pageSize={logins.data.pageSize} total={logins.data.total} onPage={setPage} /></div>
        </>
      )}
    </div>
  )
}
