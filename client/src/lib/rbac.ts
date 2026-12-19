/**
 * Role hierarchy and rights (front-end only for now).
 * Order, highest first: Super Admin > Admin > Manager > Team Lead > Employee.
 * HR is an older role kept for existing accounts; it sits at the Admin level for people work.
 */
import type { Role } from './types'

export const ROLE_ORDER: Role[] = ['SuperAdmin', 'Admin', 'Manager', 'TeamLead', 'Employee']

export const ROLE_RANK: Record<Role, number> = { SuperAdmin: 5, Admin: 4, HR: 4, Manager: 3, TeamLead: 2, Employee: 1 }

export const ROLE_LABEL: Record<Role, string> = {
  SuperAdmin: 'Super Admin', Admin: 'Admin', HR: 'HR', Manager: 'Manager', TeamLead: 'Team Lead', Employee: 'Employee',
}

export const ROLE_HINT: Record<Role, string> = {
  SuperAdmin: 'Everything, incl. roles & branding',
  Admin: 'People, payroll, HR settings',
  HR: 'People and HR work',
  Manager: 'Team, rosters, reports',
  TeamLead: 'Approves own team',
  Employee: 'Self-service',
}

/** What each level can open. Used by the menu, the Create menu and page guards. */
export type Access = 'all' | 'tl' | 'manager' | 'hr' | 'admin' | 'superadmin'

export const rankOf = (role: Role | null | undefined) => (role ? ROLE_RANK[role] ?? 1 : 0)

export function can(role: Role | null | undefined, access: Access = 'all'): boolean {
  const r = rankOf(role)
  switch (access) {
    case 'all': return r >= 1
    case 'tl': return r >= ROLE_RANK.TeamLead
    case 'manager': return r >= ROLE_RANK.Manager
    case 'hr': return role === 'HR' || role === 'Admin' || role === 'SuperAdmin'
    case 'admin': return role === 'Admin' || role === 'SuperAdmin'
    case 'superadmin': return role === 'SuperAdmin'
  }
}

/** Roles a person may give when creating or editing an employee: only roles below their own (Super Admin may add Admins). */
export function assignableRoles(creator: Role | null | undefined): Role[] {
  if (creator === 'SuperAdmin') return ['Admin', 'Manager', 'TeamLead', 'Employee']
  if (creator === 'Admin') return ['Manager', 'TeamLead', 'Employee']
  if (creator === 'HR') return ['Manager', 'TeamLead', 'Employee']
  return []
}

/** Who a person with this role can report to. */
export function reportsToRoles(role: Role): Role[] {
  switch (role) {
    case 'Employee': return ['TeamLead', 'Manager']
    case 'TeamLead': return ['Manager']
    case 'Manager': return ['Admin', 'SuperAdmin']
    case 'HR': return ['Admin', 'SuperAdmin']
    case 'Admin': return ['SuperAdmin']
    case 'SuperAdmin': return []
  }
}

/** Best guess of someone's role from their designation, for lists that do not carry a role. */
export function roleFromDesignation(designation: string | null | undefined): Role {
  const d = (designation ?? '').toLowerCase()
  if (/team lead|tech lead|\blead\b/.test(d)) return 'TeamLead'
  if (/chief|ceo|founder/.test(d)) return 'Admin'
  if (/^hr |\bhr manager|human resources/.test(d)) return 'HR'
  if (/manager|director|head/.test(d)) return 'Manager'
  return 'Employee'
}
