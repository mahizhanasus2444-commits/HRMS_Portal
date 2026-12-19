import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { mockGet } from './mock'
import { api, ApiError, refreshSession, tokenStore, type AuthResponse, type Me } from './api'
import { can, type Access } from './rbac'
import { DEMO_ROLE_PEOPLE, findDemoLogin } from './demoPeople'
import type { EmployeeDetail, Role } from './types'

interface AuthState {
  user: Me | null
  loading: boolean
  login: (email: string, password: string, company?: string) => Promise<Me>
  logout: () => Promise<void>
  refreshMe: () => Promise<void>
  /** Demo mode only: sign straight in as the demo person for a role. */
  loginAsRole: (role: Role) => Promise<Me>
  /** Rights check against the role hierarchy (Super Admin > Admin > Manager > Team Lead > Employee). */
  can: (access: Access) => boolean
  isTeamLead: boolean
  isManager: boolean
  isHr: boolean
  isAdmin: boolean
  isSuperAdmin: boolean
}

const AuthContext = createContext<AuthState | null>(null)

/**
 * Temporary front-end-only sign-in (no backend, no database).
 * VITE_OFFLINE_LOGIN = "login:password" (set it in client/.env.local or in Vercel's Environment Variables).
 * When it is not set, the demo login below is used; set VITE_OFFLINE_LOGIN=off to disable offline sign-in.
 * Anything in VITE_* ends up in the public JS bundle, so only use a throwaway demo password here.
 */
const OFFLINE_KEY = 'auth.offline.v2'
const DEFAULT_OFFLINE_LOGIN = 'jose:jose@1441'
const OFFLINE_LOGIN = parseOfflineLogin((import.meta.env.VITE_OFFLINE_LOGIN as string | undefined) ?? DEFAULT_OFFLINE_LOGIN)

function parseOfflineLogin(raw: string): { login: string; password: string } | null {
  const v = raw.trim().replace(/^['"]|['"]$/g, '')
  if (!v || v.toLowerCase() === 'off' || v.toLowerCase() === 'false') return null
  const i = v.indexOf(':')
  if (i <= 0) return null
  return { login: v.slice(0, i).trim().toLowerCase(), password: v.slice(i + 1) }
}

function offlineUser(login: string, company?: string): Me {
  const name = login.charAt(0).toUpperCase() + login.slice(1)
  return {
    userId: 0, employeeId: 0, name, email: login, role: 'Admin', designation: 'Administrator',
    department: 'Management', mustChangePassword: false, companyCode: company ?? null,
  }
}

/** Builds the signed-in profile for a demo employee from the recorded demo data. */
async function demoMe(employeeId: number, role: Role, company?: string): Promise<Me> {
  const e = await mockGet<EmployeeDetail>(`/api/employees/${employeeId}`).catch(() => null)
  if (!e) return { ...offlineUser('demo', company), role }
  return {
    userId: e.id, employeeId: e.id, name: e.name, email: e.email, role, designation: e.designation, department: e.department,
    mustChangePassword: false, companyCode: company ?? null,
  }
}

function matchesOffline(login: string, password: string) {
  return !!OFFLINE_LOGIN && login.trim().toLowerCase() === OFFLINE_LOGIN.login && password === OFFLINE_LOGIN.password
}

function storedOfflineUser(): Me | null {
  if (!OFFLINE_LOGIN) return null
  try { return JSON.parse(localStorage.getItem(OFFLINE_KEY) ?? 'null') as Me | null } catch { return null }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Me | null>(() => {
    const u = storedOfflineUser()
    if (u) tokenStore.setOffline(true)
    return u
  })
  const [loading, setLoading] = useState(() => !storedOfflineUser())
  const qc = useQueryClient()

  useEffect(() => {
    tokenStore.onExpired(() => { setUser(null); qc.clear() })
    const offline = storedOfflineUser()
    if (offline) { tokenStore.setOffline(true); return }
    // Restore the session from the httpOnly refresh cookie.
    refreshSession().then((r) => setUser(r?.user ?? null)).finally(() => setLoading(false))
  }, [qc])

  const startOffline = useCallback((me: Me) => {
    localStorage.setItem(OFFLINE_KEY, JSON.stringify(me))
    tokenStore.setOffline(true)
    qc.clear()
    setUser(me)
    return me
  }, [qc])

  const loginAsRole = useCallback(async (role: Role) => {
    const pick = DEMO_ROLE_PEOPLE.find((d) => d.role === role) ?? DEMO_ROLE_PEOPLE[DEMO_ROLE_PEOPLE.length - 1]
    if (role === 'SuperAdmin') {
      const demo = await mockGet<Me>('/api/auth/me').catch(() => null)
      if (demo) return startOffline({ ...demo, role, mustChangePassword: false })
    }
    return startOffline(await demoMe(pick.employeeId, role))
  }, [startOffline])

  const login = useCallback(async (email: string, password: string, company?: string) => {
    if (matchesOffline(email, password)) {
      // Use the demo profile so the dashboard, leave balances etc. belong to the signed-in person.
      const demo = await mockGet<Me>('/api/auth/me').catch(() => null)
      // The demo owner signs in as the Super Admin.
      const me: Me = demo ? { ...demo, role: 'SuperAdmin', mustChangePassword: false, companyCode: company ?? demo.companyCode } : { ...offlineUser(email.trim(), company), role: 'SuperAdmin' }
      return startOffline(me)
    }
    const created = (tokenStore.isOffline() || !!OFFLINE_LOGIN) ? findDemoLogin(email, password) : null
    if (created) return startOffline(await demoMe(created.id, created.role, company))
    if (import.meta.env.VITE_NO_BACKEND === 'true') throw new ApiError(401, 'Invalid email/username or password.')
    const r = await api.post<AuthResponse>('/api/auth/login', { email, password, company })
    tokenStore.set(r.accessToken)
    qc.clear()
    setUser(r.user)
    return r.user
  }, [qc, startOffline])

  const logout = useCallback(async () => {
    if (localStorage.getItem(OFFLINE_KEY)) {
      localStorage.removeItem(OFFLINE_KEY)
      tokenStore.setOffline(false)
      qc.clear()
      setUser(null)
      return
    }
    try { await api.post('/api/auth/logout') } finally {
      tokenStore.set(null)
      qc.clear()
      setUser(null)
    }
  }, [qc])

  const refreshMe = useCallback(async () => setUser(await api.get<Me>('/api/auth/me')), [])

  const value = useMemo<AuthState>(() => {
    const role = user?.role
    return {
      user, loading, login, logout, refreshMe, loginAsRole,
      can: (access: Access) => can(role, access),
      isTeamLead: can(role, 'tl'),
      isManager: can(role, 'manager'),
      isHr: can(role, 'hr'),
      isAdmin: can(role, 'admin'),
      isSuperAdmin: can(role, 'superadmin'),
    }
  }, [user, loading, login, logout, refreshMe, loginAsRole])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
