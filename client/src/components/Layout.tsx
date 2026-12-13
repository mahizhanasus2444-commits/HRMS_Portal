import { Suspense, useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router'
import { Command } from 'cmdk'
import {
  Bell, Search, LogOut, Moon, Sun, Menu as MenuIcon, X, UserRound, KeyRound, ArrowRight, CheckCheck, Sparkles, ChevronRight,
  ChevronDown, PanelLeftClose, PanelLeftOpen, Plus,
} from 'lucide-react'
import { useAuth } from '../lib/auth'
import { useBrand } from '../lib/theme'
import { FestiveBanner, FestiveLayer } from './Festive'
import { FestiveScene, TopDecor } from './FestiveDecor'
import { useEmployeeLookup, useNotifications, useAction } from '../lib/queries'
import { useNav, useQuickActions, routeMeta } from '../lib/nav'
import { api } from '../lib/api'
import { cn, ago } from '../lib/utils'
import { Avatar, Button, Menu, MenuItem, Spinner } from './ui'

function useStoredState<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => {
    try { const v = localStorage.getItem(key); return v ? (JSON.parse(v) as T) : initial } catch { return initial }
  })
  const set = (v: T) => { setValue(v); localStorage.setItem(key, JSON.stringify(v)) }
  return [value, set] as const
}

// ---------------------------------------------------------------- sidebar
function Sidebar({ onNavigate, rail = false, onToggleRail }: { onNavigate?: () => void; rail?: boolean; onToggleRail?: () => void }) {
  const groups = useNav()
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [closed, setClosed] = useStoredState<string[]>('nav.closed', [])
  const toggle = (t: string) => setClosed(closed.includes(t) ? closed.filter((x) => x !== t) : [...closed, t])
  const { company, festival } = useBrand()
  const brandName = company?.shortName ?? 'STS'
  const monogram = brandName.replace(/[^A-Za-z0-9 ]/g, '').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || 'S'

  return (
    <div className="relative flex h-full flex-col overflow-hidden rounded-[inherit] bg-aurora text-white">
      <div className="pointer-events-none absolute inset-0 bg-grid opacity-40 [mask-image:linear-gradient(to_bottom,black,transparent_45%)]" />
      <div className="pointer-events-none absolute -top-24 -left-16 size-64 animate-float rounded-full bg-brand-500/30 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-20 -right-16 size-56 animate-float rounded-full bg-fuchsia-500/20 blur-3xl [animation-delay:-5s]" />
      {festival && <FestiveLayer theme={festival.theme} density={0.35} />}

      <div className={cn('relative flex h-18 items-center gap-3', rail ? 'justify-center px-2' : 'px-5')}>
        <div role={rail && onToggleRail ? 'button' : undefined} tabIndex={rail && onToggleRail ? 0 : undefined}
          onClick={rail ? onToggleRail : undefined} onKeyDown={(e) => { if (rail && onToggleRail && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onToggleRail() } }}
          title={rail ? 'Expand menu' : undefined}
          className={cn('relative grid size-10 shrink-0 place-items-center rounded-2xl bg-brand-gradient font-display text-[15px] font-extrabold shadow-[0_8px_24px_-6px_var(--brand-glow)] ring-1 ring-[color-mix(in_oklab,var(--brand-accent)_55%,transparent)]',
            rail && onToggleRail && 'cursor-pointer transition hover:scale-105')}>
          {festival ? <span className="text-lg">{festival.theme.emoji}</span> : monogram}
        </div>
        {!rail && (
          <div className="min-w-0 flex-1 leading-tight">
            <div className="truncate font-display text-[16px] font-bold tracking-tight">{brandName} <span className="text-gold">People</span></div>
            <div className="truncate text-[11px] font-medium text-white/55">{festival ? `${festival.theme.emoji} ${festival.name} edition` : 'HR workspace'}</div>
          </div>
        )}
        {onToggleRail && !rail && (
          <button type="button" onClick={onToggleRail} aria-label="Collapse sidebar" title="Collapse sidebar"
            className="grid size-8 cursor-pointer place-items-center rounded-lg text-white/50 transition hover:bg-white/10 hover:text-white"><PanelLeftClose className="size-4" /></button>
        )}
      </div>

      <button type="button" onClick={() => { onNavigate?.(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true })) }}
        title="Search (Ctrl K)" aria-label="Search pages and people"
        className={cn('relative mb-2 flex cursor-pointer items-center rounded-[13px] bg-white/[0.05] text-[13px] text-white/55 ring-1 ring-white/10 transition hover:bg-white/[0.09] hover:text-white/80 [&>svg]:size-4',
          rail ? 'mx-auto size-10 justify-center' : 'mx-4 gap-2.5 px-3 py-2.5')}>
        <Search />
        {!rail && <><span className="flex-1 text-left">Jump to…</span><kbd className="rounded-md bg-white/10 px-1.5 py-0.5 font-sans text-[10px] text-white/60">Ctrl K</kbd></>}
      </button>

      <nav className={cn('relative flex-1 overflow-x-hidden overflow-y-auto py-2 [scrollbar-color:rgb(255_255_255/0.15)_transparent]', rail ? 'space-y-3 px-2' : 'space-y-2.5 px-3')}>
        {groups.map((g) => {
          const isClosed = !rail && closed.includes(g.title) && !g.items.some((i) => location.pathname === i.to || location.pathname.startsWith(i.to + '/'))
          return (
            <div key={g.title}>
              {rail ? <div className="mx-auto mb-1.5 h-px w-8 bg-white/10" /> : (
                <button type="button" onClick={() => toggle(g.title)}
                  className="group flex w-full cursor-pointer items-center px-3 pb-1.5 text-[10.5px] font-semibold tracking-[0.14em] text-white/40 uppercase transition hover:text-white/70">
                  <span className="flex-1 text-left">{g.title}</span>
                  <ChevronDown className={cn('size-3.5 transition-transform duration-200', isClosed && '-rotate-90')} />
                </button>
              )}
              <div className={cn('grid transition-[grid-template-rows] duration-300 ease-out', isClosed ? 'grid-rows-[0fr]' : 'grid-rows-[1fr]')}>
                <div className="space-y-0.5 overflow-hidden">
                  {g.items.map((i) => (
                    <NavLink key={i.to} to={i.to} end={i.end} onClick={onNavigate} title={rail ? i.label : undefined}
                      className={({ isActive }) => cn('group relative flex items-center rounded-[14px] text-[13.5px] font-medium transition-all duration-200',
                        rail ? 'justify-center p-1.5' : 'gap-3 px-2 py-1.5',
                        isActive
                          ? 'bg-gradient-to-r from-white/[0.14] to-white/[0.04] text-white ring-1 ring-white/15'
                          : 'text-white/70 hover:bg-white/[0.06] hover:text-white')}>
                      {({ isActive }) => (
                        <>
                          {isActive && <span className={cn('absolute top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-full bg-gold-400 shadow-[0_0_12px_var(--brand-accent)]', rail ? '-left-2' : '-left-3')} />}
                          <span className={cn('grid size-8 shrink-0 place-items-center rounded-[10px] transition-all duration-200 [&>svg]:size-[17px]',
                            isActive
                              ? 'bg-brand-gradient text-white shadow-[0_6px_16px_-6px_var(--brand-glow)] ring-1 ring-white/20'
                              : 'bg-white/[0.05] text-white/70 group-hover:bg-white/[0.09] group-hover:text-white')}>{i.icon}</span>
                          {!rail && <span className="flex-1 truncate">{i.label}</span>}
                          {!!i.count && (rail
                            ? <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-rose-500 shadow-[0_0_8px_rgb(244_63_94/0.9)]" />
                            : <span className={cn('rounded-full px-2 py-0.5 text-[10.5px] font-bold tabular', isActive ? 'bg-gold-400 text-[var(--brand-deep)] shadow-[0_4px_12px_-4px_var(--brand-accent)]' : 'bg-white/[0.12] text-white/85')}>{i.count}</span>)}
                        </>
                      )}
                    </NavLink>
                  ))}
                </div>
              </div>
            </div>
          )
        })}
      </nav>

      {rail && onToggleRail && (
        <button type="button" onClick={onToggleRail} aria-label="Expand sidebar" title="Expand sidebar"
          className="relative mx-auto mb-2 grid size-9 cursor-pointer place-items-center rounded-lg text-white/50 transition hover:bg-white/10 hover:text-white"><PanelLeftOpen className="size-4" /></button>
      )}
      {user && (
        <div className={cn('relative m-3 flex items-center rounded-2xl border border-white/10 bg-white/[0.06] backdrop-blur', rail ? 'justify-center p-1.5' : 'gap-3 p-2.5')}>
          <button type="button" className="cursor-pointer rounded-full" title={user.name} onClick={() => { onNavigate?.(); navigate('/profile') }}>
            <Avatar id={user.employeeId} name={user.name} size="sm" className="ring-white/20" />
          </button>
          {!rail && (
            <>
              <button type="button" className="min-w-0 flex-1 cursor-pointer text-left leading-tight" onClick={() => { onNavigate?.(); navigate('/profile') }}>
                <span className="block truncate text-[13px] font-semibold">{user.name}</span>
                <span className="block truncate text-[11px] text-white/55">{user.role === 'Employee' ? user.designation : user.role}</span>
              </button>
              <button type="button" aria-label="Sign out" title="Sign out" onClick={() => logout().then(() => navigate('/login'))}
                className="grid size-8 cursor-pointer place-items-center rounded-lg text-white/60 transition hover:bg-white/10 hover:text-white">
                <LogOut className="size-4" />
              </button>
            </>
          )}
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- top bar widgets
function ThemeToggle() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'))
  const toggle = () => {
    const next = !dark
    const apply = () => { setDark(next); document.documentElement.classList.toggle('dark', next) }
    localStorage.setItem('theme', next ? 'dark' : 'light')
    // Cross-fade the whole UI when the browser supports view transitions.
    const doc = document as Document & { startViewTransition?: (cb: () => void) => void }
    if (doc.startViewTransition) doc.startViewTransition(apply); else apply()
  }
  return (
    <Button variant="ghost" size="icon" onClick={toggle} aria-label="Toggle theme" title={dark ? 'Light mode' : 'Dark mode'}>
      {dark ? <Sun className="size-4.5" /> : <Moon className="size-4.5" />}
    </Button>
  )
}

function CreateMenu() {
  const quick = useQuickActions()
  const navigate = useNavigate()
  return (
    <Menu className="w-64" trigger={({ onClick }) => (
      <Button size="sm" onClick={onClick} icon={<Plus className="size-4" />} className="hidden h-9 rounded-xl sm:inline-flex">Create</Button>
    )}>
      {(close) => (
        <>
          <div className="px-2.5 pt-1.5 pb-1 text-[11px] font-semibold tracking-wider text-muted uppercase">Quick create</div>
          {quick.map((q) => (
            <button key={q.to} type="button" onClick={() => { close(); navigate(q.to) }}
              className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-2 py-2 text-left text-sm font-medium transition hover:bg-brand-50/70 dark:hover:bg-white/5">
              <span className={cn('grid size-8 place-items-center rounded-lg bg-gradient-to-br text-white shadow-md ring-1 ring-white/25 ring-inset [&>svg]:size-4', q.tint)}>{q.icon}</span>
              {q.label}
            </button>
          ))}
        </>
      )}
    </Menu>
  )
}

function Notifications() {
  const { data } = useNotifications()
  const navigate = useNavigate()
  const read = useAction((id: number) => api.post(`/api/notifications/${id}/read`), { invalidate: [['notifications']] })
  const readAll = useAction(() => api.post('/api/notifications/read-all'), { invalidate: [['notifications']] })
  return (
    <Menu className="w-96 p-0" trigger={({ onClick }) => (
      <Button variant="ghost" size="icon" onClick={onClick} aria-label="Notifications" className="relative">
        <Bell className="size-4.5" />
        {!!data?.unread && <span className="absolute top-1 right-1 grid min-w-4.5 place-items-center rounded-full bg-gradient-to-r from-rose-500 to-pink-500 px-1 text-[10px] font-bold text-white shadow-[0_0_10px_rgb(244_63_94/0.6)] ring-2 ring-surface">{data.unread > 9 ? '9+' : data.unread}</span>}
      </Button>
    )}>
      {(close) => (
        <div>
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <span className="font-display text-sm font-bold">Notifications</span>
            {!!data?.unread && <button className="flex cursor-pointer items-center gap-1 text-xs font-semibold text-brand-600 hover:underline dark:text-brand-300" onClick={() => readAll.mutate()}><CheckCheck className="size-3.5" /> Mark all read</button>}
          </div>
          <div className="max-h-96 overflow-y-auto p-1.5">
            {!data ? <div className="grid place-items-center p-6"><Spinner /></div> : data.items.length === 0 ? (
              <div className="p-6 text-center text-sm text-muted">You're all caught up.</div>
            ) : data.items.map((n) => (
              <button key={n.id} type="button" className={cn('flex w-full cursor-pointer gap-3 rounded-xl p-3 text-left transition-colors hover:bg-brand-50/60 dark:hover:bg-white/5', !n.isRead && 'bg-brand-50/50 dark:bg-brand-500/5')}
                onClick={() => { if (!n.isRead) read.mutate(n.id); if (n.link) navigate(n.link); close() }}>
                <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', n.isRead ? 'bg-transparent' : 'bg-brand-500 shadow-[0_0_8px_color-mix(in_oklab,var(--brand)_80%,transparent)]')} />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold">{n.title}</span>
                  <span className="block text-xs text-muted">{n.message}</span>
                  <span className="mt-1 block text-[11px] text-muted/80">{ago(n.createdAt)}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </Menu>
  )
}

const groupCls = '[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-muted [&_[cmdk-group-heading]]:uppercase'

function CommandPalette({ open, setOpen }: { open: boolean; setOpen: (o: boolean) => void }) {
  const navigate = useNavigate()
  const groups = useNav()
  const quick = useQuickActions()
  const { data: people } = useEmployeeLookup()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen(!open) }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, setOpen])
  if (!open) return null
  const go = (to: string) => { setOpen(false); navigate(to) }
  const item = 'flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-sm data-[selected=true]:bg-brand-50 data-[selected=true]:text-brand-700 dark:data-[selected=true]:bg-brand-500/10 dark:data-[selected=true]:text-brand-200 [&>svg]:size-4'
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center p-4 pt-[12vh]">
      <div className="fixed inset-0 animate-fade-in bg-slate-950/45 backdrop-blur-sm" onClick={() => setOpen(false)} />
      <Command label="Search" className="card relative w-full max-w-xl animate-slide-up overflow-hidden !bg-surface shadow-[0_30px_80px_-20px_rgb(20_10_60/0.45)]" loop>
        <div className="flex items-center gap-3 border-b border-border px-4">
          <Search className="size-4 text-brand-500" />
          <Command.Input autoFocus placeholder="Search people, pages and actions…" className="h-14 flex-1 bg-transparent text-[15px] outline-none placeholder:text-muted" onKeyDown={(e) => e.key === 'Escape' && setOpen(false)} />
          <kbd className="rounded-md border border-border px-1.5 py-0.5 text-[10px] text-muted">ESC</kbd>
        </div>
        <Command.List className="max-h-[55vh] overflow-y-auto p-2">
          <Command.Empty className="p-6 text-center text-sm text-muted">No results.</Command.Empty>
          <Command.Group heading="Quick actions" className={groupCls}>
            {quick.map((q) => (
              <Command.Item key={q.to} value={`action ${q.label}`} className={item} onSelect={() => go(q.to)}>
                <span className={cn('grid size-7 place-items-center rounded-lg bg-gradient-to-br text-white [&>svg]:size-3.5', q.tint)}>{q.icon}</span>{q.label}
              </Command.Item>
            ))}
          </Command.Group>
          {groups.map((g) => (
            <Command.Group key={g.title} heading={g.title} className={groupCls}>
              {g.items.map((i) => (
                <Command.Item key={i.to} value={`page ${i.label} ${i.description ?? ''}`} className={item} onSelect={() => go(i.to)}>
                  {i.icon}<span>{i.label}</span>
                  {i.description && <span className="hidden truncate text-xs text-muted sm:inline">· {i.description}</span>}
                  <ArrowRight className="ml-auto !size-3.5 opacity-40" />
                </Command.Item>
              ))}
            </Command.Group>
          ))}
          <Command.Group heading="Account" className={groupCls}>
            <Command.Item value="page my profile" className={item} onSelect={() => go('/profile')}><UserRound />My profile</Command.Item>
          </Command.Group>
          <Command.Group heading="People" className={groupCls}>
            {(people ?? []).map((p) => (
              <Command.Item key={p.id} value={`${p.name} ${p.employeeCode} ${p.department} ${p.designation}`} className={item} onSelect={() => go(`/people/${p.id}`)}>
                <Avatar id={p.id} name={p.name} size="xs" />
                <span className="flex-1 truncate">{p.name}</span>
                <span className="truncate text-xs text-muted">{p.designation} · {p.department}</span>
              </Command.Item>
            ))}
          </Command.Group>
        </Command.List>
      </Command>
    </div>
  )
}

// ---------------------------------------------------------------- shell
export default function Layout() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [rail, setRail] = useStoredState('nav.rail', false)
  const [path, setPath] = useState(location.pathname)
  if (path !== location.pathname) { setPath(location.pathname); setMobileOpen(false) }
  useEffect(() => { window.scrollTo({ top: 0 }) }, [location.pathname])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') { e.preventDefault(); setRail(!rail) }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  })
  const meta = routeMeta(location.pathname)
  const { festival, branding, festiveOn, setFestiveOn } = useBrand()
  if (!user) return null

  return (
    <div className="min-h-dvh">
      {festival && <FestiveScene themeKey={festival.themeKey} className="fixed inset-0 z-0 opacity-55" />}
      <aside className={cn('fixed inset-y-3 left-3 z-30 hidden rounded-3xl shadow-[0_24px_60px_-24px_color-mix(in_oklab,var(--brand-deep)_75%,transparent)] transition-[width] duration-300 ease-out lg:block', rail ? 'w-20' : 'w-64')}>
        <Sidebar rail={rail} onToggleRail={() => setRail(!rail)} onNavigate={() => { if (!rail) setRail(true) }} />
        <button type="button" onClick={() => setRail(!rail)} aria-label={rail ? 'Expand menu' : 'Collapse menu'} title={`${rail ? 'Expand' : 'Collapse'} menu (Ctrl B)`}
          className="absolute top-[30px] -right-3 z-10 grid size-6 cursor-pointer place-items-center rounded-full bg-surface text-fg shadow-[0_4px_12px_-2px_color-mix(in_oklab,var(--brand-deep)_45%,transparent)] ring-1 ring-border transition hover:scale-110 hover:text-brand-600">
          <ChevronRight className={cn('size-3.5 transition-transform duration-300', !rail && 'rotate-180')} />
        </button>
      </aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 animate-fade-in bg-slate-950/50 backdrop-blur-sm" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-2 left-2 w-72 animate-slide-up rounded-3xl shadow-2xl">
            <Sidebar onNavigate={() => setMobileOpen(false)} />
            <button type="button" className="absolute top-4 right-4 grid size-8 cursor-pointer place-items-center rounded-lg text-white/70 hover:bg-white/10" onClick={() => setMobileOpen(false)} aria-label="Close menu"><X className="size-4" /></button>
          </aside>
        </div>
      )}

      <div className={cn('relative z-[1] transition-[padding] duration-300 ease-out', rail ? 'lg:pl-[6.5rem]' : 'lg:pl-[17.5rem]')}>
        <div className="sticky top-0 z-20 pt-3 pb-1 before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:-bottom-4 before:-z-10 before:bg-gradient-to-b before:from-bg before:from-60% before:to-transparent">
        <header className="relative mx-3 flex h-15 items-center gap-3 rounded-2xl border bg-surface/90 backdrop-blur-xl border-border/70 px-3 shadow-[0_10px_30px_-18px_color-mix(in_oklab,var(--brand-deep)_35%,transparent)] sm:px-4 lg:mr-5 lg:ml-0">
          {festival && <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]"><TopDecor themeKey={festival.themeKey} /></div>}
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open menu"><MenuIcon className="size-5" /></Button>
          <div className="hidden min-w-0 shrink-0 items-center gap-2.5 md:flex">
            {meta && <span className="grid size-9 place-items-center rounded-xl bg-gradient-to-br from-brand-50 to-fuchsia-50 text-brand-600 ring-1 ring-brand-100 ring-inset dark:from-brand-500/15 dark:to-fuchsia-500/10 dark:text-brand-300 dark:ring-brand-500/20 [&>svg]:size-4.5">{meta.item.icon}</span>}
            <div className="leading-tight">
              <div className="flex items-center gap-1 text-[11px] font-medium text-muted">{meta?.section ?? 'Workspace'}<ChevronRight className="size-3" /></div>
              <div className="font-display text-[15px] font-bold tracking-tight">{meta?.item.label ?? 'STS People'}</div>
            </div>
          </div>
          <button type="button" onClick={() => setPaletteOpen(true)}
            className="group mx-auto flex h-10 w-full max-w-md cursor-pointer items-center gap-2.5 rounded-xl border border-border bg-surface/70 px-3 text-sm text-muted transition-all hover:border-brand-300 hover:shadow-[0_0_0_4px_color-mix(in_oklab,var(--brand)_10%,transparent)]">
            <Search className="size-4 transition-colors group-hover:text-brand-500" /><span className="flex-1 truncate text-left">Search people, pages, actions…</span>
            <kbd className="hidden rounded-md border border-border bg-surface-2 px-1.5 py-0.5 font-sans text-[10px] font-medium sm:block">Ctrl K</kbd>
          </button>
          <div className="flex items-center gap-1">
            <CreateMenu />
            <ThemeToggle />
            <Notifications />
            <Menu trigger={({ onClick }) => (
              <button type="button" onClick={onClick} className="ml-1 cursor-pointer rounded-full p-0.5 ring-2 ring-transparent transition hover:ring-brand-300" aria-label="Account menu">
                <Avatar id={user.employeeId} name={user.name} size="sm" />
              </button>
            )}>
              {(close) => (
                <>
                  <div className="flex items-center gap-3 px-2.5 py-2">
                    <Avatar id={user.employeeId} name={user.name} size="md" />
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold">{user.name}</div>
                      <div className="truncate text-xs text-muted">{user.email}</div>
                    </div>
                  </div>
                  <div className="my-1 h-px bg-border" />
                  <MenuItem icon={<UserRound />} onClick={() => { close(); navigate('/profile') }}>My profile</MenuItem>
                  <MenuItem icon={<KeyRound />} onClick={() => { close(); navigate('/profile?tab=security') }}>Change password</MenuItem>
                  {branding?.festival && (
                    <MenuItem icon={<Sparkles />} onClick={() => { close(); setFestiveOn(!festiveOn) }}>
                      {festiveOn ? 'Use normal theme' : `Turn on ${branding.festival.name} theme`}
                    </MenuItem>
                  )}
                  <div className="my-1 h-px bg-border" />
                  <MenuItem icon={<LogOut />} danger onClick={() => { close(); logout().then(() => navigate('/login')) }}>Sign out</MenuItem>
                </>
              )}
            </Menu>
          </div>
        </header>
        </div>

        <main className="mx-auto w-full max-w-[1480px] px-3 py-6 sm:px-5 lg:pr-5 lg:pl-0">
          {location.pathname === '/' && <FestiveBanner name={user.name} />}
          <Suspense fallback={<div className="grid h-[60vh] place-items-center"><Spinner className="size-6" /></div>}>
            <div key={location.pathname} className="animate-page-in"><Outlet /></div>
          </Suspense>
        </main>
      </div>
      <CommandPalette open={paletteOpen} setOpen={setPaletteOpen} />
    </div>
  )
}
