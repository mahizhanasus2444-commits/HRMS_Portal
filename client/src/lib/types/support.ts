// DTOs for the support desk module (support items, releases, meetings, demos, health checks).

export type SupportChannel = 'Phone' | 'Email' | 'Chat' | 'VideoCall' | 'Direct' | 'WhatsApp'
export type SupportCategory = 'Issue' | 'Requirement' | 'Support' | 'LiveIssue' | 'Development' | 'Testing' | 'Clarification' | 'Acknowledgement'
export type SupportPriority = 'Critical' | 'Important' | 'General'
export type SupportLevel = 'L1' | 'L2' | 'L3' | 'L4'
export type SupportTeam = 'Support' | 'Development' | 'QA' | 'BA' | 'Infra'
export type SupportStatus =
  | 'YetToStart' | 'Pending' | 'InProcess' | 'OnTesting' | 'Hold' | 'NeedClarity' | 'ClientPending' | 'SupplierPending'
  | 'UnderObservation' | 'Invalid' | 'Completed' | 'Closed'
export type SupportTrackStatus = 'NotStarted' | 'InProgress' | 'OnHold' | 'Done'
export type TrackKey = 'ba' | 'dev' | 'qa'

export const CHANNELS: SupportChannel[] = ['Phone', 'Email', 'Chat', 'VideoCall', 'Direct', 'WhatsApp']
export const CATEGORIES: SupportCategory[] = ['Issue', 'Requirement', 'Support', 'LiveIssue', 'Development', 'Testing', 'Clarification', 'Acknowledgement']
export const PRIORITIES: SupportPriority[] = ['Critical', 'Important', 'General']
export const LEVELS: SupportLevel[] = ['L1', 'L2', 'L3', 'L4']
export const TEAMS: SupportTeam[] = ['Support', 'Development', 'QA', 'BA', 'Infra']
export const STATUSES: SupportStatus[] = ['YetToStart', 'Pending', 'InProcess', 'OnTesting', 'Hold', 'NeedClarity', 'ClientPending', 'SupplierPending',
  'UnderObservation', 'Invalid', 'Completed', 'Closed']
export const OPEN_STATUSES: SupportStatus[] = STATUSES.filter((s) => !['Invalid', 'Completed', 'Closed'].includes(s))
export const TRACK_STATUSES: SupportTrackStatus[] = ['NotStarted', 'InProgress', 'OnHold', 'Done']

export interface SupportMeta {
  subCategories: string[]; tags: string[]; versions: { id: number; versionNo: string; projectId: number }[]
  canManage: boolean; myLevel: { level: SupportLevel; team: SupportTeam } | null
}

export interface SupportRow {
  id: number; ref: string; receivedAt: string; channel: SupportChannel; contactName: string | null
  projectId: number; product: string; productCode: string; productColor: string; subject: string
  category: SupportCategory; subCategory: string | null; priority: SupportPriority; level: SupportLevel; team: SupportTeam
  assigneeId: number | null; assignee: string | null; status: SupportStatus; targetDate: string | null
  completedAt: string | null; liveAt: string | null; tatMinutes: number | null; tags: string | null; feedbackRating: number | null
  baDone: boolean; devDone: boolean; qaDone: boolean; updatedAt: string; overdue: boolean; hours: number
}

export interface SupportItemDetail extends Omit<SupportRow, 'hours'> {
  details: string | null; statusChangedAt: string; betaAt: string | null; clientWaitMinutes: number
  feedbackNote: string | null; versionId: number | null; versionNo: string | null
  baStatus: SupportTrackStatus; baRemarks: string | null
  devStatus: SupportTrackStatus; devRemarks: string | null
  qaStatus: SupportTrackStatus; qaRemarks: string | null
  createdById: number; createdBy: string; createdAt: string
}
export interface SupportEvent { id: number; kind: string; text: string; at: string; actorId: number | null; actor: string | null }
export interface SupportWorklog { id: number; employeeId: number; employee: string; date: string; hours: number; note: string | null }
export interface SupportItemResponse {
  item: SupportItemDetail; events: SupportEvent[]; worklogs: SupportWorklog[]
  releases: { id: number; ref: string; environment: string; approval: string; execution: string; releasedAt: string | null }[]
  canEdit: boolean; totalHours: number
}

export interface UpsertSupportItem {
  receivedAt?: string | null; channel: SupportChannel; contactName?: string | null; projectId: number; subject: string; details?: string | null
  category: SupportCategory; subCategory?: string | null; priority: SupportPriority; level: SupportLevel; team: SupportTeam
  assigneeId?: number | null; status?: SupportStatus | null; targetDate?: string | null; betaAt?: string | null; liveAt?: string | null
  tags?: string | null; versionId?: number | null
}

export interface SupportDashboard {
  receivedToday: number; receivedYesterday: number; open: number; completedToday: number; completedYesterday: number
  carryForward: number; criticalOpen: number; overdue: number; unassigned: number; avgTatHours: number; avgClientTatHours: number
  byProduct: { projectId: number; name: string; code: string; color: string; open: number; received: number }[]
  byLevel: { level: SupportLevel; open: number; critical: number }[]
  byStatus: { status: SupportStatus; count: number }[]
  byAssignee: { employeeId: number | null; name: string; open: number; critical: number; overdue: number }[]
  targets: { expired: number; today: number; upcoming: number; noTarget: number }
  trend: { date: string; received: number; completed: number }[]
}

export interface SupportMonitoring {
  from: string; to: string
  workload: {
    employeeId: number; name: string; designation: string; level: SupportLevel | null; team: SupportTeam | null
    assigned: number; completed: number; open: number; overdue: number; critical: number; hours: number; itemsWorked: number; avgTatHours: number | null
  }[]
  levelTat: {
    level: SupportLevel; received: number; pending: number; completed: number; movedOut: number; movedIn: number
    avgTatHours: number; avgClientTatHours: number; critical: number
  }[]
  closedByProduct: { projectId: number; name: string; code: string; color: string; closed: number; received: number; avgTatHours: number }[]
  weekly: Record<string, string | number>[]
}

export interface SupportLevelRow {
  id: number; employeeId: number; employee: string; employeeCode: string; designation: string
  level: SupportLevel; team: SupportTeam; productIds: number[]; customerFacing: boolean; isActive: boolean
}

// ---- Releases ----
export type ReleaseRequestType = 'Planned' | 'Emergency' | 'Rollback' | 'ReRelease' | 'Hotfix'
export type ReleaseAppType = 'Web' | 'API' | 'Windows' | 'Mobile' | 'DB'
export type ReleaseStage = 'Requested' | 'Approved' | 'Released' | 'Rejected' | 'Cancelled'
export type ReleaseVersionStatus = 'Planning' | 'InProgress' | 'Released'
export const REQUEST_TYPES: ReleaseRequestType[] = ['Planned', 'Emergency', 'Rollback', 'ReRelease', 'Hotfix']
export const APP_TYPES: ReleaseAppType[] = ['Web', 'API', 'Windows', 'Mobile', 'DB']
export const CHECKLIST: { key: string; label: string }[] = [
  { key: 'Dll', label: 'DLL' }, { key: 'NewDll', label: 'New DLL' }, { key: 'Files', label: 'Files' }, { key: 'NewFiles', label: 'New files' },
  { key: 'Config', label: 'Config' }, { key: 'DbScript', label: 'DB script' }, { key: 'SpChange', label: 'SP change' }, { key: 'SpNew', label: 'SP new' },
  { key: 'Table', label: 'Table' }, { key: 'Function', label: 'Function' }, { key: 'DataFix', label: 'Data fix' }, { key: 'Assets', label: 'CSS / assets' },
]

export interface ReleaseRow {
  id: number; ref: string; projectId: number; product: string; productCode: string; productColor: string
  versionId: number | null; versionNo: string | null; requestType: ReleaseRequestType; appType: ReleaseAppType; environment: string
  checklist: string | null; buildRef: string | null; notes: string | null; reason: string | null; plannedAt: string | null
  testedById: number | null; testedBy: string | null; codeVerifiedById: number | null; codeVerifiedBy: string | null
  leadVerifiedById: number | null; leadVerifiedBy: string | null; requestedById: number; requestedBy: string; requestedAt: string
  approval: 'Pending' | 'Approved' | 'Rejected'; approvedBy: string | null; approvalComment: string | null; approvedAt: string | null
  execution: 'Pending' | 'Completed' | 'Cancelled'; releasedAt: string | null; releasedBy: string | null
  qualityChecked: boolean; qualityNote: string | null
  items: { id: number; ref: string; subject: string; status: SupportStatus }[]
  stage: ReleaseStage; canEdit: boolean; canReview: boolean; canExecute: boolean
}
export interface UpsertRelease {
  projectId: number; versionId?: number | null; requestType: ReleaseRequestType; appType: ReleaseAppType; environment: string
  checklist: string[]; buildRef?: string | null; notes?: string | null; reason?: string | null; plannedAt?: string | null
  testedById?: number | null; codeVerifiedById?: number | null; leadVerifiedById?: number | null; itemIds: number[]
}
export interface ReleaseVersion {
  id: number; projectId: number; product: string; productCode: string; productColor: string; versionNo: string; baseVersion: string | null
  ownerId: number | null; owner: string | null; plannedStart: string; plannedEnd: string; expectedRelease: string | null; actualRelease: string | null
  status: ReleaseVersionStatus; notes: string | null
  items: { id: number; ref: string; subject: string; status: SupportStatus; priority: SupportPriority }[]
  releases: number; releasesDone: number
}
export interface ItemLookup { id: number; ref: string; subject: string; projectId: number; status: SupportStatus; priority: SupportPriority }

// ---- Meetings ----
export type ClientMeetingStatus = 'Scheduled' | 'Completed' | 'Cancelled' | 'Postponed'
export const MEETING_STATUSES: ClientMeetingStatus[] = ['Scheduled', 'Completed', 'Cancelled', 'Postponed']
export interface ClientMeeting {
  id: number; projectId: number | null; product: string | null; productColor: string | null; date: string; startTime: string; endTime: string
  topic: string; clientParticipants: string | null; supplierParticipants: string | null; joinLink: string | null; status: ClientMeetingStatus
  minutes: string | null; createdById: number; createdBy: string; team: { employeeId: number; name: string }[]; canEdit: boolean
}

// ---- Demos ----
export type DemoStage = 'Scheduled' | 'Done' | 'FollowUp' | 'Won' | 'Lost'
export const DEMO_STAGES: DemoStage[] = ['Scheduled', 'Done', 'FollowUp', 'Won', 'Lost']
export interface ProductDemo {
  id: number; customer: string; contactPerson: string | null; contactPhone: string | null; contactEmail: string | null
  projectId: number | null; product: string | null; productColor: string | null; demoDate: string; conductedById: number | null; conductedBy: string | null
  attendedBy: string | null; requirements: string | null; expectedSegments: string | null; expectedRevenue: number | null; expectedGoLive: string | null
  stage: DemoStage; reference: string | null; notes: string | null; updatedAt: string; canEdit: boolean
}

// ---- Health checks ----
export type HealthCheckCategory = 'B2B' | 'B2C' | 'BackOffice' | 'Mobile' | 'API'
export type HealthCheckStatus = 'OK' | 'Issue' | 'Skipped'
export const HEALTH_CATEGORIES: HealthCheckCategory[] = ['B2B', 'B2C', 'BackOffice', 'Mobile', 'API']
export interface HealthItem { id: number; projectId: number; product: string; category: HealthCheckCategory; feature: string; scenario: string | null; sortOrder: number; isActive: boolean }
export interface HealthDayItem {
  id: number; projectId: number; product: string; productColor: string; category: HealthCheckCategory; feature: string; scenario: string | null
  status: HealthCheckStatus | null; remarks: string | null; checkedBy: string | null; checkedAt: string | null
}
export interface HealthHeatmap {
  from: string; to: string
  products: { projectId: number; name: string; code: string; color: string; items: number; days: { date: string; ok: number; issue: number; skipped: number }[] }[]
  recentIssues: { id: number; date: string; feature: string; product: string; remarks: string | null; checkedBy: string }[]
}
