import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { api, refreshSession, tokenStore, type AuthResponse, type Me } from './api'

interface AuthState {
  user: Me | null
  loading: boolean
  login: (email: string, password: string, company?: string) => Promise<Me>
  logout: () => Promise<void>
  refreshMe: () => Promise<void>
  isManager: boolean
  isHr: boolean
  isAdmin: boolean
}

const AuthContext = createContext<AuthState | null>(null)

/**
 * Sign-in that works without the backend (front-end only demo). Enabled only when
 * VITE_OFFLINE_LOGIN=login:password is set: locally in client/.env.local (git-ignored), on Vercel as a
 * project environment variable. The value is compiled into the public JS bundle, so use a throwaway password.
 */
const OFFLINE_KEY = 'auth.offline'
const OFFLINE_LOGIN = import.meta.env.VITE_OFFLINE_LOGIN as string | undefined

function offlineUser(login: string, company?: string): Me {
  const name = login.charAt(0).toUpperCase() + login.slice(1)
  return {
    userId: 0, employeeId: 0, name, email: login, role: 'Admin', designation: 'Administrator',
    department: 'Management', mustChangePassword: false, companyCode: company ?? null,
  }
}

function matchesOffline(login: string, password: string) {
  if (!OFFLINE_LOGIN) return false
  const i = OFFLINE_LOGIN.indexOf(':')
  return i > 0 && login.trim().toLowerCase() === OFFLINE_LOGIN.slice(0, i).toLowerCase() && password === OFFLINE_LOGIN.slice(i + 1)
}

function storedOfflineUser(): Me | null {
  if (!OFFLINE_LOGIN) return null
  try { return JSON.parse(sessionStorage.getItem(OFFLINE_KEY) ?? 'null') as Me | null } catch { return null }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Me | null>(storedOfflineUser)
  const [loading, setLoading] = useState(() => !storedOfflineUser())
  const qc = useQueryClient()

  useEffect(() => {
    tokenStore.onExpired(() => { setUser(null); qc.clear() })
    const offline = storedOfflineUser()
    if (offline) { tokenStore.setOffline(true); return }
    // Restore the session from the httpOnly refresh cookie.
    refreshSession().then((r) => setUser(r?.user ?? null)).finally(() => setLoading(false))
  }, [qc])

  const login = useCallback(async (email: string, password: string, company?: string) => {
    if (matchesOffline(email, password)) {
      const me = offlineUser(email.trim(), company)
      sessionStorage.setItem(OFFLINE_KEY, JSON.stringify(me))
      tokenStore.setOffline(true)
      qc.clear()
      setUser(me)
      return me
    }
    const r = await api.post<AuthResponse>('/api/auth/login', { email, password, company })
    tokenStore.set(r.accessToken)
    qc.clear()
    setUser(r.user)
    return r.user
  }, [qc])

  const logout = useCallback(async () => {
    if (sessionStorage.getItem(OFFLINE_KEY)) {
      sessionStorage.removeItem(OFFLINE_KEY)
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
      user, loading, login, logout, refreshMe,
      isManager: role === 'Manager' || role === 'HR' || role === 'Admin',
      isHr: role === 'HR' || role === 'Admin',
      isAdmin: role === 'Admin',
    }
  }, [user, loading, login, logout, refreshMe])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
