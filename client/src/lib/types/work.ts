/* Types for the Work module: helpdesk, incident reports (RCA), tasks, meeting notes, weekly reviews. */

// ---------------- Helpdesk ----------------
export type HdTicketType = 'Issue' | 'Request'
export type HdTeam = 'Infra' | 'Application' | 'HR' | 'Admin' | 'Facilities'
export type HdPriority = 'Low' | 'Medium' | 'High' | 'Critical'
export type HdStatus = 'Open' | 'InProgress' | 'OnHold' | 'Fixed' | 'Closed' | 'Invalid'
export type HdEventKind = 'Created' | 'Comment' | 'StatusChange' | 'Assigned' | 'Rated' | 'PriorityChange'

export interface HdCatalog {
  categories: { name: string; team: HdTeam; problems: string[] }[]
  teams: HdTeam[]
  priorities: { name: HdPriority; slaHours: number }[]
  statuses: HdStatus[]
}

export interface HdTicketRow {
  id: number; refNo: string; type: HdTicketType; team: HdTeam; category: string; problemType: string; title: string
  priority: HdPriority; status: HdStatus; raisedById: number; raisedBy: string; raisedByDepartment: string
  assignedToId: number | null; assignedTo: string | null; slaDueAt: string; breached: boolean; resolvedAt: string | null
  rating: number | null; createdAt: string; updatedAt: string; comments: number
}

export interface HdTicketEvent {
  id: number; kind: HdEventKind; fromStatus: HdStatus | null; toStatus: HdStatus | null; text: string | null; at: string; actorId: number | null; actor: string
}

export interface HdTicketDetail {
  ticket: HdTicketRow; description: string; issueSince: string | null; resolutionNote: string | null; ratingComment: string | null
  closedAt: string | null; raisedByEmail: string; slaHours: number; events: HdTicketEvent[]
  can: { manage: boolean; assign: boolean; rate: boolean; close: boolean; reopen: boolean }
}

export interface HdAgent { id: number; name: string; designation: string; isServiceDesk: boolean; openTickets: number }

export interface HdStats {
  days: number; open: number; unassigned: number; breached: number; critical: number; raised: number; resolved: number
  slaMetPct: number | null; avgResolutionHours: number | null; csat: number | null; ratings: number
  byTeam: { team: HdTeam; open: number; breached: number; total: number }[]
  byCategory: { category: string; count: number; open: number }[]
  byStatus: { status: HdStatus; count: number }[]
  byPriority: { priority: HdPriority; open: number }[]
  trend: { week: string; created: number; resolved: number }[]
}

// ---------------- Incident reports ----------------
export type RcaSeverity = 'High' | 'Medium' | 'Low'
export type RcaStatus = 'YetToConclude' | 'Resolved' | 'Closed'

export interface IncidentRow {
  id: number; refNo: string; projectId: number; project: string; projectCode: string; projectColor: string; title: string
  severity: RcaSeverity; status: RcaStatus; issueFrom: string | null; impactFrom: string | null; impactTo: string | null
  reportedBy: string | null; reportedAt: string | null; preparedBy: string | null; preparedById: number | null
  hasRootCause: boolean; createdAt: string; updatedAt: string
}
export interface IncidentList {
  items: IncidentRow[]; total: number; page: number; pageSize: number; canEdit: boolean
  summary: { total: number; high: number; open: number; resolved: number; closed: number }
}
export interface IncidentReport {
  id: number; refNo: string; projectId: number; project: string; projectCode: string; projectColor: string; projectClient: string | null
  issueFrom: string | null; impactFrom: string | null; impactTo: string | null; reportedBy: string | null; reportedAt: string | null
  title: string; details: string | null; impactBrief: string | null; severity: RcaSeverity; commercialImpact: string | null
  analysis: string | null; rootCause: string | null; solution: string | null; correctiveAction: string | null; observation: string | null
  learnings: string | null; conclusion: string | null; preparedById: number | null; preparedBy: string | null; preparedByDesignation: string | null
  status: RcaStatus; createdById: number; createdBy: string; createdAt: string; updatedAt: string
}
export interface UpsertIncident {
  projectId: number; issueFrom: string | null; impactFrom: string | null; impactTo: string | null; reportedBy: string | null; reportedAt: string | null
  title: string; details: string | null; impactBrief: string | null; severity: RcaSeverity; commercialImpact: string | null; analysis: string | null
  rootCause: string | null; solution: string | null; correctiveAction: string | null; observation: string | null; learnings: string | null
  conclusion: string | null; preparedById: number | null; status: RcaStatus
}

// ---------------- Tasks ----------------
export type WorkTaskCategory =
  | 'Beta' | 'BugFixing' | 'ChangeRequirement' | 'DailyJob' | 'Demo' | 'Design' | 'FutureRequirement' | 'Incident' | 'Maintenance'
  | 'Planning' | 'Release' | 'Support' | 'Tuning' | 'UrgentRequirement'
export type WorkTaskPriority = 'General' | 'Important' | 'Critical'
export type WorkTaskStatus = 'YetToStart' | 'InProgress' | 'HoldByClient' | 'HoldInternal' | 'Completed' | 'Closed'

export interface WorkTaskRow {
  id: number; refNo: string; title: string; projectId: number; project: string; projectCode: string; projectColor: string
  category: WorkTaskCategory; priority: WorkTaskPriority; status: WorkTaskStatus; assigneeId: number | null; assignee: string | null
  assignedById: number; assignedBy: string; startDate: string | null; targetDate: string | null; estimatedHours: number; actualHours: number
  completedAt: string | null; createdAt: string; updatedAt: string; delayed: boolean; checklistTotal: number; checklistDone: number; comments: number
}
export interface WorkTaskDetail {
  task: WorkTaskRow; details: string | null
  checklist: { id: number; text: string; done: boolean }[]
  logs: { id: number; date: string; hours: number; note: string | null; employeeId: number; employee: string; createdAt: string }[]
  activity: { id: number; kind: 'Comment' | 'Change'; text: string; at: string; actorId: number | null; actor: string }[]
  meeting: { meetingNoteId: number; title: string; date: string } | null
  can: { edit: boolean; delete: boolean; work: boolean }
}
export interface UpsertTask {
  projectId: number; category: WorkTaskCategory; title: string; details: string | null; assigneeId: number | null; startDate: string | null
  targetDate: string | null; estimatedHours: number; priority: WorkTaskPriority; status: WorkTaskStatus | null; checklist: string[] | null
}
export interface MyDay { today: string; items: WorkTaskRow[]; loggedToday: number }

export interface TaskDashboard {
  days: number
  totals: { total: number; open: number; overdue: number; unassigned: number; completed: number; inProgress: number; onHold: number; hours: number; onTimePct: number | null }
  byProject: { projectId: number; project: string; projectCode: string; color: string; total: number; counts: Record<WorkTaskStatus, number>; overdue: number }[]
  byStatus: { status: WorkTaskStatus; count: number }[]
  hoursByPerson: { employeeId: number; name: string; hours: number }[]
  trend: { week: string; created: number; completed: number }[]
  topDelayed: { id: number; refNo: string; title: string; project: string; color: string; assignee: string | null; priority: WorkTaskPriority; status: WorkTaskStatus; targetDate: string; daysLate: number }[]
  performance: { employeeId: number; name: string; assigned: number; completed: number; open: number; overdue: number; onTimePct: number | null; avgDelayDays: number; estimated: number; hours: number }[]
}

// ---------------- Meeting notes ----------------
export type MeetingPointStatus = 'Open' | 'Done'
export interface MeetingRow {
  id: number; title: string; date: string; projectId: number | null; project: string | null; projectColor: string | null
  createdById: number; createdBy: string; attendees: { id: number; name: string }[]
  points: number; openPoints: number; linkedTasks: number; myOpenPoints: number
}
export interface MeetingPoint {
  id: number; point: string; responsibleId: number | null; responsible: string | null; targetDate: string | null
  status: MeetingPointStatus; taskId: number | null; taskRef: string | null; taskStatus: WorkTaskStatus | null
}
export interface MeetingDetail {
  note: {
    id: number; title: string; date: string; projectId: number | null; project: string | null; projectColor: string | null; summary: string | null
    createdById: number; createdBy: string; createdAt: string; attendees: { id: number; name: string; designation: string }[]; points: MeetingPoint[]
  }
  can: { edit: boolean; convert: boolean }
}
export interface UpsertMeeting {
  title: string; date: string; projectId: number | null; summary: string | null; attendeeIds: number[]
  points: { id: number | null; point: string; responsibleId: number | null; targetDate: string | null; status: MeetingPointStatus }[]
}

// ---------------- Weekly reviews ----------------
export type WeeklyReviewStatus = 'Pending' | 'Completed'
export interface WeeklyReview {
  id: number; employeeId: number; employee: string; designation: string; reviewerId: number; reviewer: string; weekStart: string
  scheduledDate: string; points: string | null; remarks: string | null; status: WeeklyReviewStatus; rating: number | null
  completedAt: string | null; createdAt: string
}
export interface ReviewWeek {
  weekStart: string; scheduled: number; completed: number; teamSize: number
  rows: { employee: { id: number; name: string; employeeCode: string; designation: string; department: string; managerId: number | null; direct: boolean }; review: WeeklyReview | null }[]
}
export interface ReviewTrend { week: string; total: number; completed: number; pct: number; avgRating: number | null }
