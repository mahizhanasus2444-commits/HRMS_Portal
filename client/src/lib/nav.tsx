/* Single source of truth for navigation: sidebar groups, page titles/icons (page headers, top bar) and the command palette. */
import type { ReactNode } from 'react'
import {
  LayoutDashboard, Clock, Timer, Plane, Hourglass, Inbox, Users, Network, BarChart3, Settings, CalendarCheck, UserRound, FileBarChart2, ShieldCheck, Palette, ReceiptIndianRupee, Award, Wallet, BadgeIndianRupee, PieChart, ClipboardList, CalendarCog, Wrench, FolderLock, FolderCheck, BriefcaseBusiness, IdCard, UserCheck, LifeBuoy, KanbanSquare, NotebookPen, FileWarning, Gauge, MessagesSquare, Headset, Activity, Rocket, CalendarDays, MonitorPlay, HeartPulse,
} from 'lucide-react'
import { useAuth } from './auth'
import { useApprovalSummary } from './queries'

export type Access = 'all' | 'manager' | 'hr' | 'admin'
export interface NavItem { to: string; label: string; icon: ReactNode; end?: boolean; access?: Access; badge?: 'approvals'; description?: string }
export interface NavGroup { title: string; items: NavItem[] }

export const NAV: NavGroup[] = [
  { title: 'Overview', items: [
    { to: '/', label: 'Dashboard', icon: <LayoutDashboard />, end: true, description: 'Your day at a glance' },
  ] },
  { title: 'My workspace', items: [
    { to: '/attendance', label: 'Attendance', icon: <Clock />, end: true, description: 'Clock in, see your month and hours' },
    { to: '/timesheet', label: 'Timesheet', icon: <Timer />, description: 'Log project hours and submit the week' },
    { to: '/leave', label: 'Leave', icon: <Plane />, description: 'Balances, requests and the team calendar' },
    { to: '/permissions', label: 'Permissions', icon: <Hourglass />, description: 'Short time-off requests' },
    { to: '/helpdesk', label: 'Helpdesk', icon: <LifeBuoy />, end: true, description: 'Raise and track IT, HR, admin and facilities tickets' },
    { to: '/attendance/requests', label: 'Attendance requests', icon: <ClipboardList />, description: 'On duty, late coming, late sitting, missed punch' },
    { to: '/documents', label: 'My documents', icon: <FolderLock />, end: true, description: 'Upload joining documents and track verification' },
    { to: '/recruitment/interviews', label: 'My interviews', icon: <UserCheck />, description: 'Interviews you are on the panel for' },
    { to: '/payroll/payslips', label: 'My payslips', icon: <ReceiptIndianRupee />, description: 'Monthly payslips and salary details' },
    { to: '/report-center', label: 'Reports', icon: <FileBarChart2 />, description: 'In/out, attendance, timesheet, leave and permission reports' },
  ] },
  { title: 'Work', items: [
    { to: '/tasks', label: 'Tasks', icon: <KanbanSquare />, end: true, description: 'Kanban board, my day, work logs' },
    { to: '/tasks/notes', label: 'Meeting notes', icon: <NotebookPen />, description: 'Discussion points and action items' },
    { to: '/support', label: 'Support desk', icon: <Headset />, end: true, description: 'Customer issues from first call to go-live' },
    { to: '/releases', label: 'Releases', icon: <Rocket />, description: 'Release requests, approvals and versions' },
    { to: '/support/meetings', label: 'Client meetings', icon: <CalendarDays />, description: 'Client and supplier meetings with minutes' },
    { to: '/support/demos', label: 'Product demos', icon: <MonitorPlay />, description: 'Demo pipeline and expected revenue' },
    { to: '/support/health', label: 'Health checks', icon: <HeartPulse />, description: 'Daily product checklist' },
    { to: '/incidents', label: 'Incident reports', icon: <FileWarning />, description: 'Root-cause analyses for incidents' },
  ] },
  { title: 'Team', items: [
    { to: '/approvals', label: 'Approvals', icon: <Inbox />, access: 'manager', badge: 'approvals', description: 'Everything waiting for your decision' },
    { to: '/attendance/team', label: 'Team attendance', icon: <CalendarCheck />, access: 'manager', description: 'Live board of who is in today' },
    { to: '/tasks/dashboard', label: 'Task dashboard', icon: <Gauge />, access: 'manager', description: 'Delivery health and delays' },
    { to: '/tasks/reviews', label: 'Weekly reviews', icon: <MessagesSquare />, description: 'One-on-ones and review notes' },
    { to: '/support/monitoring', label: 'Support monitoring', icon: <Activity />, access: 'manager', description: 'Workload and TAT per level' },
    { to: '/attendance/shifts', label: 'Shift roster', icon: <CalendarCog />, access: 'manager', description: 'Monthly shift grid and week-offs' },
    { to: '/attendance/reports', label: 'Attendance reports', icon: <FileBarChart2 />, access: 'manager', description: 'Monthly, late, early, overtime, LOP and more' },
    { to: '/payroll/scorecards', label: 'Variable pay', icon: <Award />, access: 'manager', description: 'Score your team\'s monthly variable pay' },
  ] },
  { title: 'Organisation', items: [
    { to: '/people', label: 'People', icon: <Users />, description: 'Find colleagues and employee records' },
    { to: '/org-chart', label: 'Org chart', icon: <Network />, description: 'Reporting lines across the company' },
  ] },
  { title: 'HR', items: [
    { to: '/reports', label: 'HR analytics', icon: <BarChart3 />, access: 'hr', description: 'Workforce, attendance and leave insights' },
    { to: '/helpdesk/queue', label: 'Service queue', icon: <Inbox />, access: 'hr', description: 'Triage and close helpdesk tickets' },
    { to: '/attendance/tools', label: 'Attendance tools', icon: <Wrench />, access: 'hr', description: 'No out-punch, missing leave, manual entry, omit late' },
    { to: '/recruitment', label: 'Recruitment', icon: <BriefcaseBusiness />, access: 'hr', end: true, description: 'Openings, candidate pipeline and interviews' },
    { to: '/documents/hr', label: 'Document tracker', icon: <FolderCheck />, access: 'hr', description: 'Who has submitted what; verify or reject' },
    { to: '/documents/background', label: 'Background checks', icon: <ShieldCheck />, access: 'hr', description: 'Background verification for new joiners' },
    { to: '/documents/id-cards', label: 'ID cards', icon: <IdCard />, access: 'hr', description: 'Design and print employee ID cards' },
    { to: '/payroll', label: 'Payroll', icon: <Wallet />, access: 'hr', end: true, description: 'Monthly runs: attendance, variables, payslips, publish' },
    { to: '/payroll/salary', label: 'Salaries', icon: <BadgeIndianRupee />, access: 'hr', description: 'Salary structures, letters and bank details' },
    { to: '/payroll/cost', label: 'Payroll cost', icon: <PieChart />, access: 'hr', description: 'Salary cost vs logged hours' },
    { to: '/admin', label: 'HR settings', icon: <Settings />, access: 'hr', end: true, description: 'Masters, policies and the audit log' },
    { to: '/admin/access', label: 'Roles & access', icon: <ShieldCheck />, access: 'hr', description: 'Accounts, role permissions and sign-in history' },
    { to: '/admin/branding', label: 'Branding & themes', icon: <Palette />, access: 'hr', description: 'Company colours, login pages and festival themes' },
  ] },
]

/** "+ Create" menu and the command palette's quick actions. */
export interface QuickAction { to: string; label: string; icon: ReactNode; tint: string; access?: Access }
export const QUICK: QuickAction[] = [
  { to: '/leave?apply=1', label: 'Apply leave', icon: <Plane />, tint: 'from-sky-400 to-blue-600' },
  { to: '/permissions?apply=1', label: 'Request permission', icon: <Hourglass />, tint: 'from-amber-400 to-orange-500' },
  { to: '/timesheet', label: 'Fill timesheet', icon: <Timer />, tint: 'from-emerald-400 to-teal-600' },
  { to: '/attendance', label: 'Clock in / out', icon: <Clock />, tint: 'from-brand-500 to-violet-600' },
  { to: '/helpdesk?new=1', label: 'Raise ticket', icon: <LifeBuoy />, tint: 'from-rose-400 to-rose-600' },
  { to: '/tasks?new=1', label: 'New task', icon: <KanbanSquare />, tint: 'from-violet-400 to-violet-700' },
  { to: '/support?new=1', label: 'New support item', icon: <Headset />, tint: 'from-gold-400 to-gold-600' },
  { to: '/attendance/requests?new=OnDuty', label: 'On-duty request', icon: <ClipboardList />, tint: 'from-teal-400 to-emerald-600' },
]
export function useQuickActions() {
  const { isManager, isHr, isAdmin } = useAuth()
  return QUICK.filter((q) => !q.access || q.access === 'all' || (q.access === 'manager' && isManager) || (q.access === 'hr' && isHr) || (q.access === 'admin' && isAdmin))
}

const EXTRA: NavItem[] = [
  { to: '/profile', label: 'My profile', icon: <UserRound />, description: 'Your details, documents and security' },
]

export function useNav() {
  const { isManager, isHr, isAdmin } = useAuth()
  const { data: summary } = useApprovalSummary(isManager)
  const allowed = (a: Access = 'all') => a === 'all' || (a === 'manager' && isManager) || (a === 'hr' && isHr) || (a === 'admin' && isAdmin)
  return NAV
    .map((g) => ({ title: g.title, items: g.items.filter((i) => allowed(i.access)).map((i) => ({ ...i, count: i.badge === 'approvals' ? summary?.total : undefined })) }))
    .filter((g) => g.items.length > 0)
}

/** Finds the nav entry for a path (longest matching prefix wins), with its group title. */
export function routeMeta(pathname: string): { item: NavItem; section: string } | null {
  let best: { item: NavItem; section: string } | null = null
  const consider = (item: NavItem, section: string) => {
    const match = item.end || item.to === '/' ? pathname === item.to : pathname === item.to || pathname.startsWith(item.to + '/')
    if (match && (!best || item.to.length > best.item.to.length)) best = { item, section }
  }
  for (const g of NAV) for (const i of g.items) consider(i, g.title)
  for (const i of EXTRA) consider(i, 'Account')
  if (!best && pathname.startsWith('/people/')) best = { item: { to: '/people', label: 'Employee profile', icon: <UserRound /> }, section: 'Organisation' }
  return best
}
