import { lazy, type ReactNode } from 'react'
import { createBrowserRouter, Navigate, RouterProvider, useLocation } from 'react-router'
import { useAuth } from './lib/auth'
import type { Access as AccessLevel } from './lib/rbac'
import Layout from './components/Layout'
import Login from './pages/Login'
import { Spinner } from './components/ui'

// Route-level code splitting: each screen downloads only when first opened.
const Dashboard = lazy(() => import('./pages/Dashboard'))
const Attendance = lazy(() => import('./pages/Attendance'))
const TeamAttendance = lazy(() => import('./pages/TeamAttendance'))
const Timesheet = lazy(() => import('./pages/Timesheet'))
const Leave = lazy(() => import('./pages/Leave'))
const Permissions = lazy(() => import('./pages/Permissions'))
const Approvals = lazy(() => import('./pages/Approvals'))
const People = lazy(() => import('./pages/People'))
const EmployeeProfile = lazy(() => import('./pages/EmployeeProfile'))
const OrgChart = lazy(() => import('./pages/OrgChart'))
const Reports = lazy(() => import('./pages/Reports'))
const Admin = lazy(() => import('./pages/Admin'))
const Profile = lazy(() => import('./pages/Profile'))
const NotFound = lazy(() => import('./pages/NotFound'))
const ReportCenter = lazy(() => import('./pages/reports/ReportCenter'))
const Access = lazy(() => import('./pages/admin/Access'))
const Branding = lazy(() => import('./pages/admin/Branding'))
// Payroll
const PayrollRuns = lazy(() => import('./pages/payroll/PayrollRuns'))
const PayrollRun = lazy(() => import('./pages/payroll/PayrollRun'))
const Salary = lazy(() => import('./pages/payroll/Salary'))
const Scorecards = lazy(() => import('./pages/payroll/Scorecards'))
const MyPayslips = lazy(() => import('./pages/payroll/MyPayslips'))
const CostReport = lazy(() => import('./pages/payroll/CostReport'))
// Attendance operations
const AttendanceRequests = lazy(() => import('./pages/attendance-ops/AttendanceRequests'))
const ShiftRoster = lazy(() => import('./pages/attendance-ops/ShiftRoster'))
const AttendanceTools = lazy(() => import('./pages/attendance-ops/AttendanceTools'))
const AttendanceReports = lazy(() => import('./pages/attendance-ops/AttendanceReports'))
// Records
const MyDocuments = lazy(() => import('./pages/records/MyDocuments'))
const DocumentsHr = lazy(() => import('./pages/records/DocumentsHr'))
const BackgroundVerification = lazy(() => import('./pages/records/BackgroundVerification'))
const IdCards = lazy(() => import('./pages/records/IdCards'))
const Recruitment = lazy(() => import('./pages/records/Recruitment'))
const MyInterviews = lazy(() => import('./pages/records/MyInterviews'))
// Work & support
const Helpdesk = lazy(() => import('./pages/work/Helpdesk'))
const HelpdeskQueue = lazy(() => import('./pages/work/HelpdeskQueue'))
const Incidents = lazy(() => import('./pages/work/Incidents'))
const Tasks = lazy(() => import('./pages/work/Tasks'))
const TasksDashboard = lazy(() => import('./pages/work/TasksDashboard'))
const MeetingNotes = lazy(() => import('./pages/work/MeetingNotes'))
const WeeklyReviews = lazy(() => import('./pages/work/WeeklyReviews'))
const SupportDesk = lazy(() => import('./pages/support/SupportDesk'))
const SupportMonitoring = lazy(() => import('./pages/support/Monitoring'))
const Releases = lazy(() => import('./pages/support/Releases'))
const ClientMeetings = lazy(() => import('./pages/support/Meetings'))
const Demos = lazy(() => import('./pages/support/Demos'))
const Health = lazy(() => import('./pages/support/Health'))

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  const location = useLocation()
  if (loading) return <div className="grid h-dvh place-items-center"><Spinner className="size-7" /></div>
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
  if (user.mustChangePassword && location.pathname !== '/profile') return <Navigate to="/profile?tab=security&first=1" replace />
  return children
}

function RequireRole({ role, children }: { role: AccessLevel; children: ReactNode }) {
  const { can } = useAuth()
  return can(role) ? children : <Navigate to="/" replace />
}

const router = createBrowserRouter([
  { path: '/login', element: <Login /> },
  { path: '/login/:company', element: <Login /> },
  {
    path: '/',
    element: <RequireAuth><Layout /></RequireAuth>,
    children: [
      { index: true, element: <Dashboard /> },
      { path: 'attendance', element: <Attendance /> },
      { path: 'attendance/team', element: <RequireRole role="tl"><TeamAttendance /></RequireRole> },
      { path: 'timesheet', element: <Timesheet /> },
      { path: 'leave', element: <Leave /> },
      { path: 'permissions', element: <Permissions /> },
      { path: 'approvals', element: <RequireRole role="tl"><Approvals /></RequireRole> },
      { path: 'people', element: <People /> },
      { path: 'people/:id', element: <EmployeeProfile /> },
      { path: 'org-chart', element: <OrgChart /> },
      { path: 'reports', element: <RequireRole role="hr"><Reports /></RequireRole> },
      { path: 'admin', element: <RequireRole role="admin"><Admin /></RequireRole> },
      { path: 'report-center', element: <ReportCenter /> },
      { path: 'admin/access', element: <RequireRole role="superadmin"><Access /></RequireRole> },
      { path: 'admin/branding', element: <RequireRole role="superadmin"><Branding /></RequireRole> },
      { path: 'payroll', element: <RequireRole role="admin"><PayrollRuns /></RequireRole> },
      { path: 'payroll/runs/:id', element: <RequireRole role="admin"><PayrollRun /></RequireRole> },
      { path: 'payroll/salary', element: <RequireRole role="admin"><Salary /></RequireRole> },
      { path: 'payroll/cost', element: <RequireRole role="admin"><CostReport /></RequireRole> },
      { path: 'payroll/scorecards', element: <RequireRole role="manager"><Scorecards /></RequireRole> },
      { path: 'payroll/payslips', element: <MyPayslips /> },
      { path: 'attendance/requests', element: <AttendanceRequests /> },
      { path: 'attendance/shifts', element: <RequireRole role="manager"><ShiftRoster /></RequireRole> },
      { path: 'attendance/reports', element: <RequireRole role="manager"><AttendanceReports /></RequireRole> },
      { path: 'attendance/tools', element: <RequireRole role="hr"><AttendanceTools /></RequireRole> },
      { path: 'documents', element: <MyDocuments /> },
      { path: 'documents/hr', element: <RequireRole role="hr"><DocumentsHr /></RequireRole> },
      { path: 'documents/background', element: <RequireRole role="hr"><BackgroundVerification /></RequireRole> },
      { path: 'documents/id-cards', element: <RequireRole role="hr"><IdCards /></RequireRole> },
      { path: 'recruitment', element: <RequireRole role="hr"><Recruitment /></RequireRole> },
      { path: 'recruitment/interviews', element: <MyInterviews /> },
      { path: 'helpdesk', element: <Helpdesk /> },
      { path: 'helpdesk/queue', element: <RequireRole role="hr"><HelpdeskQueue /></RequireRole> },
      { path: 'incidents', element: <Incidents /> },
      { path: 'tasks', element: <Tasks /> },
      { path: 'tasks/dashboard', element: <RequireRole role="tl"><TasksDashboard /></RequireRole> },
      { path: 'tasks/notes', element: <MeetingNotes /> },
      { path: 'tasks/reviews', element: <RequireRole role="tl"><WeeklyReviews /></RequireRole> },
      { path: 'support', element: <SupportDesk /> },
      { path: 'support/monitoring', element: <RequireRole role="manager"><SupportMonitoring /></RequireRole> },
      { path: 'releases', element: <Releases /> },
      { path: 'support/meetings', element: <ClientMeetings /> },
      { path: 'support/demos', element: <Demos /> },
      { path: 'support/health', element: <Health /> },
      { path: 'profile', element: <Profile /> },
      { path: '*', element: <NotFound /> },
    ],
  },
])

export default function App() {
  return <RouterProvider router={router} />
}
