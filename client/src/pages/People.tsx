import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ArrowDown, Building2, Download, LayoutGrid, List, Mail, MapPin, Phone, Search, UserPlus, Users, X } from 'lucide-react'
import { api, qs } from '../lib/api'
import { useAuth } from '../lib/auth'
import { useDepartments } from '../lib/queries'
import type { EmployeeDetail, EmployeeListItem, EmployeeStatus, Paged, WorkMode } from '../lib/types'
import { cn, fmtDate, humanize } from '../lib/utils'
import { Avatar, Badge, Button, Card, EmptyState, ErrorState, Input, PageHeader, Pagination, Segmented, Select, Skeleton, StatusBadge, Table, Td, Th, useDebounced } from '../components/ui'
import EmployeeForm from '../components/EmployeeForm'

type View = 'grid' | 'table'
type Sort = 'name' | 'code' | 'joining' | 'department'

const VIEW_KEY = 'hrms.people.view'
const PAGE_SIZE = 24
const STATUSES: EmployeeStatus[] = ['Active', 'Probation', 'OnNotice', 'Exited']
const WORK_MODES: WorkMode[] = ['Office', 'Hybrid', 'Remote']
const SORTS: { value: Sort; label: string }[] = [
  { value: 'name', label: 'Name (A–Z)' },
  { value: 'code', label: 'Employee code' },
  { value: 'department', label: 'Department' },
  { value: 'joining', label: 'Newest joiners' },
]

function readView(): View {
  try { return localStorage.getItem(VIEW_KEY) === 'table' ? 'table' : 'grid' } catch { return 'grid' }
}

export default function People() {
  const { isHr } = useAuth()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const departments = useDepartments()
  const [params, setParams] = useSearchParams()
  const [view, setView] = useState<View>(readView)
  const [search, setSearch] = useState(() => params.get('q') ?? '')
  const [formOpen, setFormOpen] = useState(false)
  const [exporting, setExporting] = useState(false)
  const debouncedRaw = useDebounced(search.trim(), 300)
  // Clearing the box applies instantly; typing is debounced.
  const debounced = search.trim() ? debouncedRaw : ''
  const setParamsRef = useRef(setParams)
  useEffect(() => { setParamsRef.current = setParams }, [setParams])

  const departmentId = params.get('dept') ?? ''
  const status = (params.get('status') ?? '') as EmployeeStatus | ''
  const workMode = (params.get('mode') ?? '') as WorkMode | ''
  const sort = (params.get('sort') ?? 'name') as Sort
  const page = Math.max(1, Number(params.get('page')) || 1)

  /** Updates URL filters (replacing history) and resets paging unless the page itself changes. */
  const update = (patch: Record<string, string | null>) => {
    setParams((prev) => {
      const next = new URLSearchParams(prev)
      for (const [k, v] of Object.entries(patch)) { if (v) next.set(k, v); else next.delete(k) }
      if (!('page' in patch)) next.delete('page')
      return next
    }, { replace: true })
  }

  // Push the debounced search box into the URL.
  useEffect(() => {
    setParamsRef.current((prev) => {
      if ((prev.get('q') ?? '') === debounced) return prev
      const next = new URLSearchParams(prev)
      if (debounced) next.set('q', debounced); else next.delete('q')
      next.delete('page')
      return next
    }, { replace: true })
  }, [debounced])

  useEffect(() => { try { localStorage.setItem(VIEW_KEY, view) } catch { /* storage unavailable */ } }, [view])

  const query = { search: debounced, departmentId, status, workMode, sort, page, pageSize: PAGE_SIZE }
  const list = useQuery({
    queryKey: ['employees', query],
    queryFn: () => api.get<Paged<EmployeeListItem>>(`/api/employees${qs(query)}`),
    placeholderData: keepPreviousData,
  })

  const prefetch = (id: number) => qc.prefetchQuery({
    queryKey: ['employee', id], queryFn: () => api.get<EmployeeDetail>(`/api/employees/${id}`), staleTime: 30_000,
  })

  const hasFilters = !!(debounced || departmentId || status || workMode)
  const clearFilters = () => { setSearch(''); setParams(sort !== 'name' ? { sort } : {}, { replace: true }) }

  const exportCsv = async () => {
    setExporting(true)
    try {
      await api.download('/api/employees/export', 'employees.csv')
      toast.success('Export downloaded')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Export failed')
    } finally { setExporting(false) }
  }

  const data = list.data
  const total = data?.total ?? 0
  const fetchingNew = list.isFetching && list.isPlaceholderData

  return (
    <div>
      <PageHeader title="People" subtitle="Find colleagues, see who's who and how to reach them."
        actions={isHr && <>
          <Button variant="secondary" icon={<Download className="size-4" />} loading={exporting} onClick={exportCsv}>Export CSV</Button>
          <Button icon={<UserPlus className="size-4" />} onClick={() => setFormOpen(true)}>Add employee</Button>
        </>} />

      {/* Filter bar */}
      <Card className="mb-4 p-3 sm:p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Input icon={<Search />} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name, code, email, role or skill…"
              aria-label="Search people" className={search ? 'pr-9' : undefined} />
            {search && (
              <button type="button" aria-label="Clear search" onClick={() => setSearch('')}
                className="absolute top-1/2 right-2 grid size-6 -translate-y-1/2 cursor-pointer place-items-center rounded-md text-muted hover:bg-surface-2 hover:text-fg">
                <X className="size-3.5" />
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
            <Select aria-label="Filter by department" value={departmentId} onChange={(e) => update({ dept: e.target.value })} className="sm:w-44 lg:hidden">
              <option value="">All departments</option>
              {departments.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </Select>
            <Select aria-label="Filter by status" value={status} onChange={(e) => update({ status: e.target.value })} className="sm:w-40">
              <option value="">Current employees</option>
              {STATUSES.map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
            </Select>
            <Select aria-label="Filter by work mode" value={workMode} onChange={(e) => update({ mode: e.target.value })} className="sm:w-36">
              <option value="">Any work mode</option>
              {WORK_MODES.map((m) => <option key={m} value={m}>{m}</option>)}
            </Select>
            <Select aria-label="Sort by" value={sort} onChange={(e) => update({ sort: e.target.value === 'name' ? null : e.target.value })} className="sm:w-40">
              {SORTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </Select>
            <div className="col-span-2 flex justify-end sm:col-span-1">
              <Segmented<View> size="sm" value={view} onChange={setView} options={[
                { value: 'grid', label: <span className="flex items-center gap-1.5"><LayoutGrid className="size-3.5" />Grid</span> },
                { value: 'table', label: <span className="flex items-center gap-1.5"><List className="size-3.5" />Table</span> },
              ]} />
            </div>
          </div>
        </div>

        {/* Department chips (desktop) */}
        <div className="mt-3 hidden gap-1.5 overflow-x-auto pb-0.5 lg:flex" role="group" aria-label="Departments">
          <Chip active={!departmentId} onClick={() => update({ dept: null })}>All</Chip>
          {departments.isLoading && Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-7 w-24 shrink-0 rounded-full" />)}
          {departments.data?.map((d) => (
            <Chip key={d.id} active={departmentId === String(d.id)} onClick={() => update({ dept: departmentId === String(d.id) ? null : String(d.id) })}>
              {d.name}<span className="ml-1.5 text-[11px] opacity-60 tabular">{d.headcount}</span>
            </Chip>
          ))}
        </div>
      </Card>

      <div className="mb-3 flex min-h-7 items-center justify-between gap-3 text-sm">
        <div className="flex items-center gap-2 text-muted" aria-live="polite">
          {list.isLoading ? <Skeleton className="h-4 w-28" /> : <span><span className="font-semibold text-fg tabular">{total}</span> {total === 1 ? 'person' : 'people'}{hasFilters ? ' match your filters' : ''}</span>}
          {fetchingNew && <span className="size-1.5 animate-pulse rounded-full bg-brand-500" aria-hidden />}
        </div>
        {hasFilters && <Button variant="ghost" size="sm" icon={<X className="size-3.5" />} onClick={clearFilters}>Clear filters</Button>}
      </div>

      {list.isError && !data ? (
        <Card><ErrorState error={list.error} onRetry={() => list.refetch()} /></Card>
      ) : list.isLoading ? (
        view === 'grid' ? <GridSkeleton /> : <Card><TableSkeleton /></Card>
      ) : !data || data.items.length === 0 ? (
        <Card>
          <EmptyState icon={<Users />} title={hasFilters ? 'No one matches those filters' : 'No employees yet'}
            description={hasFilters ? 'Try a different search term or remove a filter.' : isHr ? 'Add your first employee to start building the directory.' : 'The directory is empty.'}
            action={hasFilters ? <Button variant="secondary" size="sm" onClick={clearFilters}>Clear filters</Button>
              : isHr ? <Button size="sm" icon={<UserPlus className="size-4" />} onClick={() => setFormOpen(true)}>Add employee</Button> : undefined} />
        </Card>
      ) : (
        <div className={cn('transition-opacity duration-200', fetchingNew && 'opacity-60')}>
          {view === 'grid' ? (
            <>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                {data.items.map((e) => <PersonCard key={e.id} e={e} onHover={() => prefetch(e.id)} />)}
              </div>
              {total > PAGE_SIZE && <Card className="mt-4"><Pagination page={page} pageSize={PAGE_SIZE} total={total} onPage={(p) => update({ page: p > 1 ? String(p) : null })} /></Card>}
            </>
          ) : (
            <Card className="overflow-hidden">
              <Table>
                <thead>
                  <tr>
                    <SortTh label="Employee" active={sort === 'name'} onClick={() => update({ sort: null })} />
                    <SortTh label="Code" active={sort === 'code'} onClick={() => update({ sort: 'code' })} />
                    <SortTh label="Department" active={sort === 'department'} onClick={() => update({ sort: 'department' })} />
                    <Th className="hidden md:table-cell">Manager</Th>
                    <Th>Status</Th>
                    <Th className="hidden lg:table-cell">Work mode</Th>
                    <SortTh label="Joined" active={sort === 'joining'} onClick={() => update({ sort: 'joining' })} className="hidden sm:table-cell" />
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((e) => (
                    <tr key={e.id} className="group cursor-pointer transition-colors hover:bg-surface-2" onMouseEnter={() => prefetch(e.id)}
                      onClick={(ev) => { if (!(ev.target as HTMLElement).closest('a')) navigate(`/people/${e.id}`) }}>
                      <Td>
                        <div className="flex items-center gap-3">
                          <Avatar name={e.name} id={e.id} size="sm" />
                          <div className="min-w-0">
                            <Link to={`/people/${e.id}`} className="block truncate font-medium group-hover:text-brand-600 dark:group-hover:text-brand-300">{e.name}</Link>
                            <div className="truncate text-xs text-muted">{e.designation}</div>
                          </div>
                        </div>
                      </Td>
                      <Td className="text-muted tabular whitespace-nowrap">{e.employeeCode}</Td>
                      <Td className="whitespace-nowrap">{e.department}</Td>
                      <Td className="hidden whitespace-nowrap md:table-cell">
                        {e.managerId ? <Link to={`/people/${e.managerId}`} className="text-muted hover:text-brand-600 hover:underline">{e.managerName}</Link> : <span className="text-muted">—</span>}
                      </Td>
                      <Td><StatusBadge status={e.status} /></Td>
                      <Td className="hidden lg:table-cell"><StatusBadge status={e.workMode} /></Td>
                      <Td className="hidden text-muted tabular whitespace-nowrap sm:table-cell">{fmtDate(e.dateOfJoining)}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
              <Pagination page={page} pageSize={PAGE_SIZE} total={total} onPage={(p) => update({ page: p > 1 ? String(p) : null })} />
            </Card>
          )}
        </div>
      )}

      {isHr && <EmployeeForm open={formOpen} onClose={() => setFormOpen(false)} />}
    </div>
  )
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active}
      className={cn('flex shrink-0 cursor-pointer items-center rounded-full border px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors',
        active ? 'border-brand-500 bg-brand-600 text-white shadow-sm shadow-brand-600/20' : 'border-border bg-surface text-muted hover:border-brand-300 hover:text-fg')}>
      {children}
    </button>
  )
}

function SortTh({ label, active, onClick, className }: { label: string; active: boolean; onClick: () => void; className?: string }) {
  return (
    <Th className={className}>
      <button type="button" onClick={onClick} aria-label={`Sort by ${label.toLowerCase()}`}
        className={cn('inline-flex cursor-pointer items-center gap-1 uppercase hover:text-fg', active && 'text-brand-600 dark:text-brand-300')}>
        {label}
        <ArrowDown className={cn('size-3 transition-opacity', active ? 'opacity-100' : 'opacity-0')} aria-hidden />
      </button>
    </Th>
  )
}

function PersonCard({ e, onHover }: { e: EmployeeListItem; onHover: () => void }) {
  return (
    <Card className="group relative flex flex-col p-5 transition-all duration-200 hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-lg hover:shadow-brand-600/5 dark:hover:border-brand-500/30"
      onMouseEnter={onHover} onFocus={onHover}>
      <div className="flex items-start gap-3.5">
        <Avatar name={e.name} id={e.id} size="lg" />
        <div className="min-w-0 flex-1 pt-0.5">
          <Link to={`/people/${e.id}`} className="block truncate font-semibold after:absolute after:inset-0 after:rounded-2xl after:content-[''] group-hover:text-brand-600 focus-visible:outline-none dark:group-hover:text-brand-300">
            {e.name}
          </Link>
          <div className="truncate text-sm text-muted">{e.designation}</div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <StatusBadge status={e.status} />
            <Badge tone={e.workMode === 'Remote' ? 'violet' : e.workMode === 'Hybrid' ? 'blue' : 'brand'}>{e.workMode}</Badge>
          </div>
        </div>
      </div>
      <dl className="mt-4 space-y-1.5 text-xs text-muted">
        <div className="flex items-center gap-2"><Building2 className="size-3.5 shrink-0" /><dt className="sr-only">Department</dt><dd className="truncate">{e.department}</dd></div>
        {e.workLocation && <div className="flex items-center gap-2"><MapPin className="size-3.5 shrink-0" /><dt className="sr-only">Location</dt><dd className="truncate">{e.workLocation}</dd></div>}
        <div className="flex items-center gap-2"><span className="w-3.5 text-center font-mono text-[10px]">#</span><dt className="sr-only">Employee code</dt><dd className="tabular">{e.employeeCode}</dd></div>
      </dl>
      <div className="relative z-10 mt-4 flex items-center gap-2 border-t border-border pt-3">
        <a href={`mailto:${e.email}`} title={e.email} aria-label={`Email ${e.name}`}
          className="inline-flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-lg px-2 text-xs text-muted transition-colors hover:bg-surface-2 hover:text-brand-600 dark:hover:text-brand-300">
          <Mail className="size-3.5 shrink-0" /><span className="truncate">{e.email}</span>
        </a>
        {e.phone && (
          <a href={`tel:${e.phone.replace(/\s+/g, '')}`} title={e.phone} aria-label={`Call ${e.name}`}
            className="grid size-8 shrink-0 place-items-center rounded-lg text-muted transition-colors hover:bg-surface-2 hover:text-emerald-600">
            <Phone className="size-3.5" />
          </a>
        )}
      </div>
    </Card>
  )
}

function GridSkeleton() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
      {Array.from({ length: 8 }, (_, i) => (
        <Card key={i} className="p-5">
          <div className="flex gap-3.5">
            <Skeleton className="size-14 rounded-full" />
            <div className="flex-1 space-y-2 pt-1"><Skeleton className="h-4 w-3/4" /><Skeleton className="h-3 w-1/2" /><Skeleton className="h-5 w-24 rounded-full" /></div>
          </div>
          <div className="mt-5 space-y-2"><Skeleton className="h-3 w-2/3" /><Skeleton className="h-3 w-1/3" /></div>
          <Skeleton className="mt-5 h-8 w-full" />
        </Card>
      ))}
    </div>
  )
}

function TableSkeleton() {
  return (
    <div className="divide-y divide-border">
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className="flex items-center gap-4 px-4 py-3">
          <Skeleton className="size-8 rounded-full" />
          <div className="flex-1 space-y-1.5"><Skeleton className="h-3.5 w-40" /><Skeleton className="h-3 w-24" /></div>
          <Skeleton className="hidden h-3.5 w-20 sm:block" />
          <Skeleton className="hidden h-3.5 w-28 md:block" />
          <Skeleton className="h-5 w-16 rounded-full" />
        </div>
      ))}
    </div>
  )
}

