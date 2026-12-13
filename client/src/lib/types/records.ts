// DTOs for the Records module (documents, background verification, recruitment, ID cards).
import type { EmployeeStatus, EmploymentType, Gender } from '../types'

// ---------------- Documents ----------------
export type DocumentCategory = 'Personal' | 'Office'
export type DocumentVerification = 'Pending' | 'Verified' | 'Rejected'
export type DocState = DocumentVerification | 'Missing'

export interface DocumentType {
  id: number; name: string; category: DocumentCategory; description: string | null; isRequired: boolean
  allEmployees: boolean; sortOrder: number; isActive: boolean
}
export interface UpsertDocumentType {
  name: string; category: DocumentCategory; description?: string | null; isRequired: boolean; allEmployees: boolean; sortOrder: number; isActive: boolean
}

export interface EmployeeDoc {
  id: number; documentTypeId: number; originalName: string; contentType: string; sizeBytes: number; uploadedAt: string
  uploadedBy: string | null; effectiveMonth: string | null; status: DocumentVerification; reviewNote: string | null
  reviewedBy: string | null; reviewedAt: string | null; canDelete: boolean
}
export interface ChecklistType {
  id: number; name: string; category: DocumentCategory; description: string | null; isRequired: boolean; sortOrder: number
  status: DocState; files: EmployeeDoc[]
}
export interface DocumentChecklist {
  employee: { id: number; name: string; employeeCode: string; department: string; designation: string; status: EmployeeStatus }
  isSelf: boolean; canManage: boolean; types: ChecklistType[]
  requiredTotal: number; requiredUploaded: number; requiredVerified: number; totalFiles: number
}

export interface MatrixRow {
  employeeId: number; name: string; employeeCode: string; departmentId: number; department: string; designation: string
  status: EmployeeStatus; dateOfJoining: string; cells: { typeId: number; state: DocState }[]
  uploaded: number; verified: number; pendingReview: number; missing: number; percent: number
}
export interface DocumentMatrix {
  types: { id: number; name: string; category: DocumentCategory }[]
  rows: MatrixRow[]
  kpis: { employees: number; fullyComplete: number; fullyVerified: number; pendingReview: number; missingDocs: number; overallPercent: number }
}

export interface IdCardPerson {
  id: number; name: string; employeeCode: string; department: string; designation: string; status: EmployeeStatus; dateOfJoining: string
  bloodGroup: string | null; emergencyContactName: string | null; emergencyContactPhone: string | null; address: string | null
  phone: string | null; email: string; workLocation: string | null
}
export interface IdCardData { company: string; items: IdCardPerson[] }

// ---------------- Background verification ----------------
export type BgvStatus = 'Initiated' | 'InProgress' | 'Clear' | 'Discrepancy' | 'Failed'
export interface BgvCheckType { id: number; name: string; description: string | null; sortOrder: number; isActive: boolean }
export interface BgvRow {
  id: number; employeeId: number; employee: string; employeeCode: string; department: string; dateOfJoining: string
  checkTypeId: number; checkType: string; initiatedOn: string; agency: string | null; status: BgvStatus; completedOn: string | null
  notes: string | null; updatedAt: string
}
export interface BgvList {
  items: BgvRow[]
  kpis: { total: number; open: number; clear: number; discrepancy: number; failed: number; avgTurnaroundDays: number; uncovered: number }
  uncoveredJoiners: { id: number; name: string; employeeCode: string; department: string; dateOfJoining: string }[]
}
export interface BgvEvent { id: number; status: BgvStatus; note: string | null; by: string | null; at: string }
export interface BgvEmployeeCheck {
  id: number; checkTypeId: number; checkType: string; initiatedOn: string; agency: string | null; status: BgvStatus
  completedOn: string | null; notes: string | null; updatedAt: string; events: BgvEvent[]
}
export interface BgvEmployee {
  employee: { id: number; name: string; employeeCode: string; department: string; designation: string; dateOfJoining: string; status: EmployeeStatus; email: string }
  checks: BgvEmployeeCheck[]
}

// ---------------- Recruitment ----------------
export type JobOpeningStatus = 'Open' | 'OnHold' | 'Closed'
export type CandidateSource = 'Referral' | 'Portal' | 'Campus' | 'WalkIn' | 'Website'
export type CandidateStage = 'Applied' | 'Screening' | 'Interview' | 'Offered' | 'Hired' | 'Rejected' | 'Withdrawn'
export type InterviewMode = 'InPerson' | 'Video' | 'Phone'
export type InterviewStatus = 'Scheduled' | 'Attended' | 'NotAttended' | 'Hold' | 'Postponed' | 'Cancelled'
export type InterviewResult = 'Pending' | 'Pass' | 'Fail'

export const STAGES: CandidateStage[] = ['Applied', 'Screening', 'Interview', 'Offered', 'Hired', 'Rejected', 'Withdrawn']
export const SOURCES: CandidateSource[] = ['Referral', 'Portal', 'Campus', 'WalkIn', 'Website']
export const INTERVIEW_STATUSES: InterviewStatus[] = ['Scheduled', 'Attended', 'NotAttended', 'Hold', 'Postponed', 'Cancelled']

export interface JobOpening {
  id: number; title: string; departmentId: number; department: string; designationId: number | null; designation: string | null
  positions: number; location: string | null; employmentType: EmploymentType; status: JobOpeningStatus
  hiringManagerId: number | null; hiringManager: string | null; description: string | null; createdAt: string
  candidates: number; active: number; hired: number
}
export interface UpsertOpening {
  title: string; departmentId: number; designationId: number | null; positions: number; location: string | null
  employmentType: EmploymentType; status: JobOpeningStatus; hiringManagerId: number | null; description: string | null
}

export interface CandidateListItem {
  id: number; name: string; email: string; phone: string | null; location: string | null; openingId: number | null; opening: string | null
  stage: CandidateStage; stageChangedAt: string; rating: number | null; source: CandidateSource; experienceYears: number | null
  currentCompany: string | null; expectedSalary: number | null; noticePeriodDays: number | null; skills: string | null
  highestQualification: string | null; createdAt: string; hasResume: boolean; interviews: number; nextInterviewAt: string | null
}

export interface Interview {
  id: number; candidateId: number; candidate: string; candidateEmail: string; candidateStage: CandidateStage; opening: string | null
  hasResume: boolean; roundName: string; scheduledAt: string; durationMinutes: number; interviewerId: number; interviewer: string
  mode: InterviewMode; locationOrLink: string | null; status: InterviewStatus; feedback: string | null; rating: number | null
  result: InterviewResult; feedbackAt: string | null
}

export interface CandidateDetail {
  id: number; name: string; email: string; phone: string | null; dateOfBirth: string | null; gender: Gender | null; location: string | null
  highestQualification: string | null; institute: string | null; scorePercent: number | null; experienceYears: number | null
  currentCompany: string | null; currentSalary: number | null; expectedSalary: number | null; noticePeriodDays: number | null
  skills: string | null; languages: string | null; source: CandidateSource; openingId: number | null; opening: string | null
  stage: CandidateStage; stageChangedAt: string; rating: number | null; notes: string | null; createdAt: string
  resumeName: string | null; resumeContentType: string | null; resumeSize: number | null; hasResume: boolean
  timeline: { id: number; fromStage: CandidateStage | null; toStage: CandidateStage; note: string | null; by: string | null; at: string }[]
  interviews: Omit<Interview, 'candidateId' | 'candidate' | 'candidateEmail' | 'candidateStage' | 'opening' | 'hasResume'>[]
}

export interface UpsertCandidate {
  name: string; email: string; phone: string | null; dateOfBirth: string | null; gender: Gender | null; location: string | null
  highestQualification: string | null; institute: string | null; scorePercent: number | null; experienceYears: number | null
  currentCompany: string | null; currentSalary: number | null; expectedSalary: number | null; noticePeriodDays: number | null
  skills: string | null; languages: string | null; source: CandidateSource; openingId: number | null; stage?: CandidateStage | null
  rating: number | null; notes: string | null
}

export interface UpsertInterview {
  candidateId: number; roundName: string; scheduledAt: string; durationMinutes: number; interviewerId: number; mode: InterviewMode
  locationOrLink: string | null; status?: InterviewStatus | null; feedback?: string | null; rating?: number | null; result?: InterviewResult | null
}

export interface RecruitmentDashboard {
  kpis: { openOpenings: number; openPositions: number; activeCandidates: number; interviewsThisWeek: number; offered: number; hiredLast90: number; avgDaysToHire: number }
  perMonth: { month: string; label: string; applications: number; hired: number }[]
  bySource: { source: CandidateSource; count: number }[]
  funnel: { stage: CandidateStage; count: number }[]
  byStage: { stage: CandidateStage; count: number }[]
  upcoming: Interview[]
}
