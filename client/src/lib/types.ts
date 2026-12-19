// DTOs mirroring the ASP.NET API (JSON is camelCase; enums are strings; DateOnly = "yyyy-MM-dd"; DateTime = UTC ISO).

export type Role = 'Employee' | 'TeamLead' | 'Manager' | 'HR' | 'Admin' | 'SuperAdmin'
export type RequestStatus = 'Pending' | 'Approved' | 'Rejected' | 'Cancelled'
export type TimesheetStatus = 'Draft' | 'Submitted' | 'Approved' | 'Rejected'
export type EmployeeStatus = 'Active' | 'Probation' | 'OnNotice' | 'Exited'
export type WorkMode = 'Office' | 'Remote' | 'Hybrid'
export type EmploymentType = 'FullTime' | 'Contract' | 'Intern' | 'PartTime'
export type Gender = 'Male' | 'Female' | 'Other'
export type HalfDaySession = 'None' | 'FirstHalf' | 'SecondHalf'
export type PermissionType = 'Personal' | 'Official' | 'LateArrival' | 'EarlyExit'
export type DayStatus = 'Present' | 'Late' | 'HalfDay' | 'Absent' | 'OnLeave' | 'Holiday' | 'Weekend' | 'Upcoming' | 'NotIn'

export interface Paged<T> { items: T[]; total: number; page: number; pageSize: number }

export interface EmployeeListItem {
  id: number; employeeCode: string; name: string; email: string; phone: string | null
  departmentId: number; department: string; designation: string; status: EmployeeStatus; workMode: WorkMode
  employmentType: EmploymentType; managerId: number | null; managerName: string | null; dateOfJoining: string; workLocation: string | null
}

export interface EmployeeDetail {
  id: number; employeeCode: string; firstName: string; lastName: string; name: string; email: string; phone: string | null
  gender: Gender; dateOfBirth: string | null; dateOfJoining: string; dateOfExit: string | null
  departmentId: number; department: string; designationId: number; designation: string
  managerId: number | null; managerName: string | null; employmentType: EmploymentType; status: EmployeeStatus; workMode: WorkMode
  workLocation: string | null; address: string | null; bloodGroup: string | null
  emergencyContactName: string | null; emergencyContactPhone: string | null; skills: string | null; bio: string | null
  role: Role | null; canEdit: boolean; canViewPrivate: boolean; directReports: number
}

export interface UpsertEmployee {
  firstName: string; lastName: string; email: string; phone?: string | null; gender: Gender; dateOfBirth?: string | null
  dateOfJoining: string; dateOfExit?: string | null; departmentId: number; designationId: number; managerId?: number | null
  employmentType: EmploymentType; status: EmployeeStatus; workMode: WorkMode; workLocation?: string | null; address?: string | null
  bloodGroup?: string | null; emergencyContactName?: string | null; emergencyContactPhone?: string | null
  skills?: string | null; bio?: string | null; role?: Role | null; employeeCode?: string | null
}

export interface LookupEmployee { id: number; employeeCode: string; name: string; department: string; designation: string }
export interface OrgNode { id: number; name: string; designation: string; department: string; managerId: number | null; status: EmployeeStatus }
export interface Department { id: number; name: string; code: string; description: string | null; headId: number | null; headName: string | null; headcount: number }
export interface Designation { id: number; title: string; level: number }
export interface Project { id: number; code: string; name: string; client: string | null; color: string; isActive: boolean }
export interface Holiday { id: number; date: string; name: string; isOptional: boolean }
export interface Announcement { id: number; title: string; body: string; category: string; pinned: boolean; createdAt: string; author: string }
export interface Notification { id: number; employeeId: number; title: string; message: string; link: string | null; isRead: boolean; createdAt: string }

// ---- Attendance ----
export interface AttendanceToday {
  date: string; clockIn: string | null; clockOut: string | null; workedMinutes: number; status: string | null; workMode: WorkMode | null
  shiftStart: string; shiftEnd: string; isWorkingDay: boolean; holidayName: string | null; onLeave: string | null
}
export interface AttendanceDay {
  date: string; status: DayStatus; clockIn: string | null; clockOut: string | null; workedMinutes: number
  workMode: WorkMode | null; notes: string | null; holidayName: string | null; leaveType: string | null
}
export interface MonthSummary { present: number; late: number; halfDay: number; absent: number; leave: number; holidays: number; workingDays: number; totalWorkedMinutes: number; avgWorkedMinutes: number }
export interface AttendanceMonth { days: AttendanceDay[]; summary: MonthSummary }
export interface BoardRow {
  id: number; employeeCode: string; name: string; department: string; designation: string
  clockIn: string | null; clockOut: string | null; workMode: WorkMode | null; status: DayStatus; leaveType: string | null
}
export interface AttendanceBoard { date: string; total: number; present: number; late: number; onLeave: number; remote: number; notIn: number; rows: BoardRow[] }

// ---- Timesheets ----
export interface TimesheetRow { projectId: number; project: string; projectCode: string; color: string; task: string; hours: number[]; total: number }
export interface TimesheetWeek {
  id: number | null; employeeId: number; employeeName: string; weekStart: string; status: TimesheetStatus
  submittedAt: string | null; reviewedBy: string | null; reviewedAt: string | null; reviewComment: string | null
  rows: TimesheetRow[]; dailyTotals: number[]; total: number; attendanceMinutes: number[]; canEdit: boolean
}
export interface TimesheetHistoryItem { id: number; weekStart: string; status: TimesheetStatus; total: number; reviewComment: string | null }
export interface TimesheetApproval {
  id: number; employeeId: number; employee: string; employeeCode: string; department: string; weekStart: string
  status: TimesheetStatus; submittedAt: string | null; total: number; projects: string[]
}

// ---- Leave ----
export interface LeaveType { id: number; name: string; code: string; annualQuota: number; isPaid: boolean; allowHalfDay: boolean; color: string; isActive: boolean }
export interface LeaveBalance {
  leaveTypeId: number; name: string; code: string; color: string; isPaid: boolean; allowHalfDay: boolean
  allocated: number; carriedForward: number; used: number; pending: number; available: number; unlimited: boolean
}
export interface LeaveRequest {
  id: number; employeeId: number; employee: string; employeeCode: string; department: string; leaveTypeId: number; leaveType: string; color: string
  fromDate: string; toDate: string; halfDay: HalfDaySession; days: number; reason: string; status: RequestStatus
  approver: string | null; approverComment: string | null; actionedAt: string | null; createdAt: string
}
export interface LeaveCalendar {
  leaves: { id: number; employeeId: number; employee: string; department: string; fromDate: string; toDate: string; days: number; halfDay: HalfDaySession; status: RequestStatus; leaveType: string; color: string }[]
  holidays: Holiday[]
}

// ---- Permissions ----
export interface PermissionRequest {
  id: number; employeeId: number; employee: string; employeeCode: string; department: string; date: string
  fromTime: string; toTime: string; minutes: number; type: PermissionType; reason: string; status: RequestStatus
  approver: string | null; approverComment: string | null; actionedAt: string | null; createdAt: string
}
export interface MyPermissions { items: PermissionRequest[]; usedMinutes: number; limitMinutes: number; maxPerRequest: number }

// ---- Dashboard ----
export interface Dashboard {
  today: string; company: string
  me: {
    clockIn: string | null; clockOut: string | null; status: string | null
    balances: { name: string; code: string; color: string; available: number; total: number; used: number; pending: number }[]
    weekHours: number; timesheetStatus: TimesheetStatus; pendingRequests: number
    permissionUsedMinutes: number; permissionLimitMinutes: number; attendanceRate: number
  }
  onLeaveToday: { employeeId: number; name: string; leaveType: string; toDate: string; halfDay: HalfDaySession }[]
  holidays: Holiday[]
  birthdays: { id: number; name: string; department: string; date: string }[]
  anniversaries: { id: number; name: string; department: string; date: string; years: number }[]
  newJoiners: { id: number; name: string; designation: string; department: string; dateOfJoining: string }[]
  announcements: Announcement[]
  /** Loaded separately from /api/dashboard/team (managers and HR). */
  team?: null | {
    scope: string; headcount: number; presentToday: number; lateToday: number; remoteToday: number; onLeaveToday: number; notInYet: number
    pending: { leave: number; permissions: number; timesheets: number; total: number }
    attendanceTrend: { date: string; present: number; late: number; remote: number; rate: number }[]
    headcountByDepartment: { department: string; count: number }[]
    leaveByType: { name: string; color: string; days: number }[]
  }
}

export interface ApprovalSummary { leave: number; permissions: number; timesheets: number; total: number }

export interface HrReport {
  headcount: number; exitsLast12Months: number; attritionRate: number; averageTenureYears: number; onProbation: number; onNotice: number
  byDepartment: { name: string; count: number }[]
  byGender: { name: string; count: number }[]
  byEmploymentType: { name: string; count: number }[]
  byWorkMode: { name: string; count: number }[]
  movement: { month: string; joiners: number; exits: number; headcount: number }[]
  attendanceByDepartment: { department: string; lateRate: number; avgHours: number }[]
  leaveUsage: { month: number; type: string; color: string; days: number }[]
}

export interface AuditEntry { id: number; at: string; action: string; entity: string; entityId: string | null; details: string | null; ipAddress: string | null; user: string }
