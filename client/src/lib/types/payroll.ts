// Payroll & variable pay — API shapes.

export type PayrollRunStatus = 'Draft' | 'AttendanceVerified' | 'VariablesVerified' | 'Reviewed' | 'Published'
export type PayVerifyStatus = 'Pending' | 'TlVerified' | 'HrVerified'
export type SalaryRevisionType = 'Joining' | 'Confirmation' | 'Increment'

export interface SalaryGrade {
  id: number; name: string
  basic: number; hra: number; conveyance: number; otherAllowance: number
  employeePf: number; employeeEsi: number; employerPf: number; employerEsi: number
  effectiveFrom: string; effectiveTo: string | null; isActive: boolean; notes: string | null
  gross: number; deduction: number; net: number; ctc: number; staff: number
}
export interface GradeInput {
  name: string; basic: number; hra: number; conveyance: number; otherAllowance: number
  employeePf: number; employeeEsi: number; employerPf: number | null; employerEsi: number
  effectiveFrom: string; effectiveTo: string | null; isActive: boolean; notes: string | null
}

export interface SalaryRevision {
  id: number; employeeId: number; gradeId: number | null; grade: string | null; type: SalaryRevisionType
  letterNumber: string; givenDate: string; effectiveFrom: string; designation: string | null
  annualFixed: number; annualPi: number; annualCtc: number
  basic: number; hra: number; conveyance: number; otherAllowance: number; pi: number
  pf: number; esi: number; employerPf: number; employerEsi: number
  gross: number; deduction: number; net: number; monthlyCtc: number
  accepted: boolean; remarks: string | null; createdAt: string
}
export interface RevisionInput {
  employeeId: number; gradeId: number | null; type: SalaryRevisionType; letterNumber: string; givenDate: string; effectiveFrom: string
  designation: string | null; annualPi: number; basic: number; hra: number; conveyance: number; otherAllowance: number; pi: number
  pf: number; esi: number; employerPf: number; employerEsi: number; accepted: boolean; remarks: string | null
}

export interface SalaryListRow {
  id: number; employeeCode: string; name: string; department: string; designation: string; dateOfJoining: string
  annualCtc: number | null; monthlyGross: number | null; effectiveFrom: string | null; hasVariable: boolean; revisions: number; hasProfile: boolean
}

export interface PayProfile {
  employeeId: number; bankName: string | null; accountNumber: string | null; ifsc: string | null; pan: string | null
  uan: string | null; pfNumber: string | null; esiNumber: string | null; updatedAt: string | null
}
export type PayProfileInput = Omit<PayProfile, 'employeeId' | 'updatedAt'>

export interface EmployeeSalary {
  employee: { id: number; employeeCode: string; name: string; department: string; designation: string; dateOfJoining: string; status: string }
  current: SalaryRevision | null
  revisions: SalaryRevision[]
  profile: PayProfile
}

export interface ProfileRow {
  id: number; employeeCode: string; name: string; department: string; designation: string
  profile: Omit<PayProfile, 'employeeId'> | null
}

export interface Scorecard {
  id: number; attendance: number; performance: number; technical: number; discipline: number
  addAttendance: number; addPerformance: number; addTechnical: number; remarks: string | null
  total: number; final: number; status: PayVerifyStatus; tlVerifiedAt: string | null; hrVerifiedAt: string | null; updatedAt: string
}
export interface ScorecardRow {
  employeeId: number; employeeCode: string; name: string; department: string; designation: string; manager: string | null
  hasVariable: boolean; piMonthly: number; workingDays: number; presentDays: number; suggestedAttendance: number
  card: Scorecard | null
}
export interface ScorecardPage { year: number; month: number; locked: boolean; canHrVerify: boolean; items: ScorecardRow[] }
export interface ScorecardInput {
  employeeId: number; year: number; month: number; attendance: number; performance: number; technical: number; discipline: number
  addAttendance: number; addPerformance: number; addTechnical: number; remarks: string | null
}

export interface PayrollRunRow {
  id: number; year: number; month: number; status: PayrollRunStatus; workingDays: number; notes: string | null
  createdAt: string; publishedAt: string | null; createdBy: string | null
  headcount: number; payslips: number; gross: number; deductions: number; net: number; employerCost: number
}

export interface PayrollRunDetail {
  run: { id: number; year: number; month: number; status: PayrollRunStatus; workingDays: number; notes: string | null; createdAt: string; publishedAt: string | null; createdBy: string | null }
  attendance: { total: number; tlVerified: number; hrVerified: number }
  variables: { total: number; applicable: number; hrVerified: number }
  payslips: { total: number; verified: number }
  totals: { headcount: number; gross: number; deductions: number; lop: number; net: number; employerCost: number }
  byDepartment: { department: string; headcount: number; gross: number; net: number; employerCost: number }[]
}

export interface AttendanceLine {
  id: number; employeeId: number; employeeCode: string; name: string; department: string; designation: string; manager: string | null
  workingDays: number; presentDays: number; paidLeaveDays: number; absentDays: number; lopLeaveDays: number; notJoinedDays: number
  computedLop: number; finalLop: number; remarks: string | null; status: PayVerifyStatus; tlVerifiedAt: string | null; hrVerifiedAt: string | null
}

export type VariableStatus = PayVerifyStatus | 'NotApplicable' | 'NotScored'
export interface VariableLine {
  employeeId: number; employeeCode: string; name: string; department: string; manager: string | null
  hasVariable: boolean; piMonthly: number; cardId: number | null
  attendance: number | null; performance: number | null; technical: number | null; discipline: number | null
  additional: number | null; total: number | null; final: number | null; status: VariableStatus; remarks: string | null
}

export interface PayslipRow {
  id: number; employeeId: number; employeeCode: string; name: string; department: string | null; designation: string | null
  workingDays: number; lopDays: number; basic: number; hra: number; conveyance: number; otherAllowance: number
  piMonthly: number; variablePercent: number | null; piEarned: number; gross: number; earnedGross: number
  lopAmount: number; pf: number; esi: number; pt: number; lwf: number; tds: number; loan: number
  totalDeductions: number; roundOff: number; net: number; employerPf: number; employerEsi: number; employerCost: number
  remarks: string | null; verified: boolean; verifiedAt: string | null; attendanceOk: boolean; variableOk: boolean
}

export interface PayLine { label: string; amount: number }
export interface PayslipDoc {
  id: number; year: number; month: number; monthName: string; runStatus: PayrollRunStatus; publishedAt: string | null; company: string
  employee: {
    code: string; name: string; designation: string | null; department: string | null; dateOfJoining: string
    bankName: string | null; account: string; pan: string | null; uan: string | null; pfNumber: string | null
  }
  workingDays: number; lopDays: number; paidDays: number
  earnings: PayLine[]; deductions: PayLine[]
  gross: number; totalDeductions: number; roundOff: number; net: number
  employerPf: number; employerEsi: number; employerCost: number; variablePercent: number | null
}

export interface MyPayslipRow { id: number; year: number; month: number; publishedAt: string | null; workingDays: number; lopDays: number }

export interface CostReport {
  year: number; month: number; basis: string; headcount: number; totalCost: number; totalHours: number; costPerHour: number | null
  allocatedCost: number; unallocatedCost: number
  byDepartment: { department: string; headcount: number; logging: number; cost: number; hours: number; costPerHour: number | null }[]
  byProject: { projectId: number; code: string; name: string; color: string; people: number; hours: number; cost: number; costPerHour: number }[]
}

export interface PayrollOverview {
  employees: number; withSalary: number; withoutSalary: number; annualCtc: number
  lastPublished: { id: number; year: number; month: number; net: number; cost: number; headcount: number } | null
  pendingScorecards: number; missingProfiles: number
  trend: { year: number; month: number; gross: number; net: number; cost: number }[]
}
