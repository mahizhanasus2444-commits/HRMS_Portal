// Types for the AttendanceOps module: shifts & roster, attendance requests, HR attendance tools, attendance reports.

export interface Shift {
  id: number; name: string; code: string; startTime: string; endTime: string; graceMinutes: number; breakMinutes: number
  color: string; isDefault: boolean; isActive: boolean; crossesMidnight: boolean; netMinutes: number; assignedEmployees?: number
}

export interface RosterCell { shiftId: number; weekOff: boolean; overridden: boolean; assigned: boolean }
export interface RosterRow { id: number; name: string; code: string; department: string; designation: string; cells: RosterCell[] }
export interface Roster {
  year: number; month: number; days: string[]; defaultShiftId: number; shifts: Shift[]
  holidays: { date: string; name: string }[]; canEdit: boolean; rows: RosterRow[]
}
export interface ShiftAssignment {
  id: number; employeeId: number; employee: string; employeeCode: string; department: string; shiftId: number; shift: string; color: string
  fromDate: string; toDate: string; createdAt: string; createdBy: string | null
}

export type AttendanceRequestType = 'OnDuty' | 'LateComing' | 'LateSitting' | 'MissedPunch'
export type RequestStatus = 'Pending' | 'Approved' | 'Rejected' | 'Cancelled'

export interface AttendanceRequest {
  id: number; employeeId: number; employee: string; employeeCode: string; department: string
  type: AttendanceRequestType; date: string
  fromTime: string | null; toTime: string | null; place: string | null; purpose: string | null
  expectedArrival: string | null; informedAt: string | null
  workedTill: string | null; nextDayReporting: string | null; task: string | null; reasonCategory: string | null
  missingPunch: 'In' | 'Out' | null; actualTime: string | null
  reason: string; status: RequestStatus; approver: string | null; approverComment: string | null; actionedAt: string | null; createdAt: string
}

export interface LateSummary { late: number; waived: number; lateLeave: number; residual: number }

export interface MyAttendanceRequests {
  items: AttendanceRequest[]
  counters: { onDuty: number; lateComing: number; lateSitting: number; missedPunch: number; pending: number; approved: number; rejected: number }
  late: LateSummary
  lateDays: { date: string; in: string | null; lateBy: number; waived: boolean }[]
}

export interface AttendanceRequestMeta { lateSittingReasons: string[]; lateSittingMinMinutes: number; nextDayGraceMinutes: number }

export interface ResolvedShift {
  employeeId: number; date: string; shift: Shift; assigned: boolean; weekOff: boolean; overridden: boolean; holiday: string | null
}

// ---- HR tools ----
export interface NoOutPunchRow {
  id: number; employeeId: number; employee: string; employeeCode: string; department: string; date: string; clockIn: string
  status: string; workMode: string; notes: string | null; shift: string; shiftEnd: string; color: string
}
export interface MissingLeaveRow { employeeId: number; employee: string; employeeCode: string; department: string; date: string; shift: string; color: string }
export interface LateDay {
  date: string; shift: string; shiftStart: string; in: string | null; lateBy: number
  waived: boolean; waiverId: number | null; waiverReason: string | null; waiverSource: string | null; waivedBy: string | null
}
export interface LateDaysResult { employee: { id: number; name: string; code: string; department: string }; from: string; to: string; summary: LateSummary; days: LateDay[] }
export interface PunchLookup {
  employee: { id: number; name: string; employeeCode: string; department: string; workMode: string }
  date: string; shift: Shift; weekOff: boolean; holiday: string | null; leave: { type: string; halfDay: string } | null
  record: { id: number; clockIn: string | null; clockOut: string | null; in: string | null; out: string | null; workedMinutes: number; status: string; workMode: string; notes: string | null } | null
  history: { action: string; details: string; at: string }[]
}

// ---- Reports ----
export type ReportKey = 'monthly' | 'late' | 'early' | 'below-hours' | 'overtime' | 'lop' | 'service-age' | 'birthdays'
export type ColumnKind = 'text' | 'employee' | 'number' | 'minutes' | 'date' | 'time' | 'bool' | 'badge' | 'status' | 'shift'
export interface ReportColumn { key: string; label: string; kind: ColumnKind }
export type ReportRow = Record<string, string | number | boolean | null>
export interface ReportTable {
  title: string; from: string; to: string; columns: ReportColumn[]; rows: ReportRow[]; totals: ReportRow | null
  summary?: {
    topLate?: { employee: string; late: number; waived: number; lateLeave: number; residual: number }[]
    service?: { bucket: string; count: number }[]; age?: { bucket: string; count: number }[]; avgService?: number; avgAge?: number
  } | null
}
