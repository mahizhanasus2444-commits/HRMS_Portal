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

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Me | null>(null)
  const [loading, setLoading] = useState(true)
  const qc = useQueryClient()

  useEffect(() => {
    tokenStore.onExpired(() => { setUser(null); qc.clear() })
    // Restore the session from the httpOnly refresh cookie.
    refreshSession().then((r) => setUser(r?.user ?? null)).finally(() => setLoading(false))
  }, [qc])

  const login = useCallback(async (email: string, password: string, company?: string) => {
    const r = await api.post<AuthResponse>('/api/auth/login', { email, password, company })
    tokenStore.set(r.accessToken)
    qc.clear()
    setUser(r.user)
    return r.user
  }, [qc])

  const logout = useCallback(async () => {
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
