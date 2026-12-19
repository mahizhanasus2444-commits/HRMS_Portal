/**
 * Demo-mode people (no backend): one ready-made sign-in per role, plus employees created in the
 * "Add employee" form. Created employees live only in this browser (localStorage).
 */
import type { EmployeeDetail, EmployeeListItem, LookupEmployee, Paged, Role, UpsertEmployee } from './types'
import { roleFromDesignation } from './rbac'

/** The demo employee each role signs in as (ids from the recorded demo data). */
export const DEMO_ROLE_PEOPLE: { role: Role; employeeId: number }[] = [
  { role: 'SuperAdmin', employeeId: 60 },
  { role: 'Admin', employeeId: 1 },
  { role: 'Manager', employeeId: 3 },
  { role: 'TeamLead', employeeId: 12 },
  { role: 'Employee', employeeId: 29 },
]

/** Roles of the recorded demo employees whose stored role differs from the 5-level model. */
const ROLE_OVERRIDES: Record<number, Role> = { 60: 'SuperAdmin', 1: 'Admin', 3: 'Manager', 4: 'Manager', 12: 'TeamLead', 13: 'TeamLead', 2: 'HR', 11: 'HR' }

export interface DemoPerson {
  id: number; employeeCode: string; login: string; password: string; firstName: string; lastName: string; name: string
  role: Role; departmentId: number; department: string; designationId: number; designation: string
  managerId: number | null; managerName: string | null; body: UpsertEmployee; createdAt: string
}

const KEY = 'demo.people.v1'
const FIRST_ID = 900_001

export function listDemoPeople(): DemoPerson[] {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') as DemoPerson[] } catch { return [] }
}
function save(list: DemoPerson[]) { localStorage.setItem(KEY, JSON.stringify(list)) }

/** Role of anyone in the directory (created demo people, known demo roles, else guessed from the designation). */
export function demoRoleOf(id: number, designation?: string | null): Role {
  const created = listDemoPeople().find((p) => p.id === id)
  if (created) return created.role
  return ROLE_OVERRIDES[id] ?? roleFromDesignation(designation)
}

function tempPassword() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'
  const a = new Uint32Array(10)
  crypto.getRandomValues(a)
  return Array.from(a, (n) => abc[n % abc.length]).join('')
}

/** Stores a new demo employee and returns the same shape the API would. */
export function addDemoPerson(body: UpsertEmployee, names: { department: string; designation: string; managerName: string | null }) {
  const list = listDemoPeople()
  const login = body.email.trim().toLowerCase()
  if (list.some((p) => p.login === login)) throw new Error('An employee with this email already exists in the demo.')
  const id = list.reduce((m, p) => Math.max(m, p.id), FIRST_ID - 1) + 1
  const employeeCode = body.employeeCode?.trim() || `STS-${String(id - FIRST_ID + 101).padStart(4, '0')}`
  const person: DemoPerson = {
    id, employeeCode, login, password: tempPassword(), firstName: body.firstName, lastName: body.lastName,
    name: `${body.firstName} ${body.lastName}`, role: body.role ?? 'Employee',
    departmentId: body.departmentId, department: names.department, designationId: body.designationId, designation: names.designation,
    managerId: body.managerId ?? null, managerName: names.managerName, body, createdAt: new Date().toISOString(),
  }
  save([person, ...list])
  return { id, employeeCode, temporaryPassword: person.password }
}

export function findDemoLogin(login: string, password: string) {
  const l = login.trim().toLowerCase()
  return listDemoPeople().find((p) => (p.login === l || p.employeeCode.toLowerCase() === l) && p.password === password) ?? null
}

// ---------------------------------------------------------------- merge into recorded demo responses
const toLookup = (p: DemoPerson): LookupEmployee => ({ id: p.id, employeeCode: p.employeeCode, name: p.name, department: p.department, designation: p.designation })
const toListItem = (p: DemoPerson): EmployeeListItem => ({
  id: p.id, employeeCode: p.employeeCode, name: p.name, email: p.login, phone: p.body.phone ?? null, departmentId: p.departmentId, department: p.department,
  designation: p.designation, status: p.body.status, workMode: p.body.workMode, employmentType: p.body.employmentType,
  managerId: p.managerId, managerName: p.managerName, dateOfJoining: p.body.dateOfJoining, workLocation: p.body.workLocation ?? null,
})

/** Adds created demo people to recorded lookups, lists and detail pages. */
export function withDemoPeople(url: string, data: unknown): unknown {
  const people = listDemoPeople()
  if (!people.length) return data
  const path = url.split('?')[0]
  if (path === '/api/employees/lookup' && Array.isArray(data)) return [...people.map(toLookup), ...(data as LookupEmployee[])]
  if (path === '/api/employees' && data && typeof data === 'object' && 'items' in data) {
    const paged = data as Paged<EmployeeListItem>
    const q = new URLSearchParams(url.split('?')[1] ?? '')
    if ((Number(q.get('page')) || 1) !== 1 || q.get('search') || q.get('departmentId') || q.get('status')) return { ...paged, total: paged.total + people.length }
    return { ...paged, items: [...people.map(toListItem), ...paged.items], total: paged.total + people.length }
  }
  const m = path.match(/^\/api\/employees\/(\d+)$/)
  const person = m && people.find((p) => p.id === Number(m[1]))
  if (person && data && typeof data === 'object') {
    const b = person.body
    return {
      ...(data as EmployeeDetail), ...b, id: person.id, employeeCode: person.employeeCode, name: person.name, email: person.login,
      department: person.department, designation: person.designation, managerId: person.managerId, managerName: person.managerName,
      role: person.role, directReports: 0,
    }
  }
  return data
}
