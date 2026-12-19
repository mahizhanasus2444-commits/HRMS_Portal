import { toast } from 'sonner'
import { MockMiss, mockGet, mockWrite, preloadMock } from './mock'
import type { Role } from './types'

/**
 * Tiny fetch client.
 * - Access token lives in memory only (never localStorage) → XSS can't lift a long-lived token.
 * - Refresh token is an httpOnly cookie; on 401 we refresh once (single-flight) and retry.
 */
export class ApiError extends Error {
  status: number
  fieldErrors: Record<string, string[]>
  constructor(status: number, message: string, fieldErrors: Record<string, string[]> = {}) {
    super(message)
    this.status = status
    this.fieldErrors = fieldErrors
  }
  /** First error for a field, matched case-insensitively. */
  field(name: string) {
    const key = Object.keys(this.fieldErrors).find((k) => k.toLowerCase() === name.toLowerCase())
    return key ? this.fieldErrors[key][0] : undefined
  }
}

let accessToken: string | null = null
let refreshing: Promise<boolean> | null = null
let onSessionExpired: (() => void) | null = null
/** Dev-only offline sign-in (no backend): API failures must not sign the user out. */
/** True for front-end-only builds (Vercel): no request ever goes to /api. */
const NO_BACKEND = import.meta.env.VITE_NO_BACKEND === 'true'
let offline = NO_BACKEND
if (NO_BACKEND) preloadMock()

export const tokenStore = {
  set(token: string | null) { accessToken = token },
  get: () => accessToken,
  onExpired(cb: () => void) { onSessionExpired = cb },
  setOffline(v: boolean) {
    offline = v || NO_BACKEND
    if (offline) preloadMock()
  },
  /** True when requests go to the built-in demo data instead of the API. */
  isOffline: () => offline,
}

let refreshInFlight: Promise<AuthResponse | null> | null = null

/**
 * Exchanges the refresh cookie for a new access token. Single-flight: concurrent callers share one request,
 * because the server rotates refresh tokens and treats reuse of an old one as theft (revoking the session).
 */
export function refreshSession(): Promise<AuthResponse | null> {
  if (offline) return Promise.resolve(null)
  refreshInFlight ??= (async () => {
    try {
      const res = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'same-origin' })
      if (!res.ok) return null
      const data = (await res.json()) as AuthResponse
      accessToken = data.accessToken
      return data
    } finally {
      setTimeout(() => (refreshInFlight = null), 0)
    }
  })()
  return refreshInFlight
}

async function tryRefresh(): Promise<boolean> {
  refreshing ??= refreshSession().then((r) => !!r).finally(() => setTimeout(() => (refreshing = null), 0))
  return refreshing
}

type Body = BodyInit | object | undefined

async function request<T>(method: string, url: string, body?: Body, retry = true): Promise<T> {
  // Offline demo: answer from the bundled demo data, never call the backend.
  if (offline) return offlineRequest<T>(method, url, body)
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`
  let payload: BodyInit | undefined
  if (body !== undefined) {
    if (body instanceof FormData || typeof body === 'string' || body instanceof Blob) payload = body
    else { payload = JSON.stringify(body); headers['Content-Type'] = 'application/json' }
  }

  const res = await fetch(url, { method, headers, body: payload, credentials: 'same-origin' })

  if (res.status === 401 && retry && !url.startsWith('/api/auth/')) {
    if (await tryRefresh()) return request<T>(method, url, body, false)
    if (!offline) {
      accessToken = null
      onSessionExpired?.()
    }
  }
  if (!res.ok) throw await toError(res)
  if (res.status === 204) return undefined as T
  const type = res.headers.get('content-type') ?? ''
  return (type.includes('json') ? res.json() : res.text()) as Promise<T>
}

let warnedDemoWrite = false

async function offlineRequest<T>(method: string, url: string, body?: Body): Promise<T> {
  if (method === 'GET') {
    try { return await mockGet<T>(url) } catch (e) {
      if (e instanceof MockMiss) throw new ApiError(404, 'This view has no demo data yet.')
      throw e
    }
  }
  if (!warnedDemoWrite) {
    warnedDemoWrite = true
    toast.info('Demo mode: changes are not saved.')
  }
  return mockWrite<T>(method, body)
}

async function toError(res: Response): Promise<ApiError> {
  let message = res.statusText || 'Request failed'
  let fields: Record<string, string[]> = {}
  try {
    const p = await res.json()
    fields = p.errors ?? {}
    message = p.detail ?? (Object.values(fields)[0] as string[] | undefined)?.[0] ?? p.title ?? message
  } catch { /* non-JSON */ }
  if (res.status === 403 && message === 'Forbidden') message = "You don't have permission to do that."
  if (res.status === 429) message = 'Too many attempts. Please wait a minute and try again.'
  return new ApiError(res.status, message, fields)
}

export const api = {
  get: <T>(url: string) => request<T>('GET', url),
  post: <T = void>(url: string, body?: Body) => request<T>('POST', url, body ?? {}),
  put: <T = void>(url: string, body?: Body) => request<T>('PUT', url, body),
  del: <T = void>(url: string) => request<T>('DELETE', url),
  /** Authenticated file download (CSV exports etc.). */
  async download(url: string, fallbackName: string) {
    if (offline) throw new ApiError(503, 'Export is not available in the demo.')
    const go = () => fetch(url, { headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {}, credentials: 'same-origin' })
    let res = await go()
    if (res.status === 401 && (await tryRefresh())) res = await go()
    if (!res.ok) throw await toError(res)
    const name = /filename="?([^";]+)"?/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? fallbackName
    const blob = await res.blob()
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name })
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  },
}

/** Builds a query string, skipping empty values. */
export function qs(params: Record<string, string | number | boolean | null | undefined>) {
  const s = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') s.set(k, String(v))
  const out = s.toString()
  return out ? `?${out}` : ''
}

export interface Me {
  userId: number
  employeeId: number
  name: string
  email: string
  role: Role
  designation: string
  department: string
  mustChangePassword: boolean
  companyCode: string | null
}
export interface AuthResponse { accessToken: string; expiresIn: number; user: Me }
