import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api, ApiError } from './api'
import type { ApprovalSummary, Department, Designation, LeaveType, LookupEmployee, Project, Notification } from './types'

const LONG = 5 * 60_000

// Shared, rarely-changing reference data — cached so dropdowns open instantly.
export const useDepartments = () => useQuery({ queryKey: ['departments'], queryFn: () => api.get<Department[]>('/api/departments'), staleTime: LONG })
export const useDesignations = () => useQuery({ queryKey: ['designations'], queryFn: () => api.get<Designation[]>('/api/designations'), staleTime: LONG })
export const useEmployeeLookup = () => useQuery({ queryKey: ['employees', 'lookup'], queryFn: () => api.get<LookupEmployee[]>('/api/employees/lookup'), staleTime: LONG })
export const useLeaveTypes = () => useQuery({ queryKey: ['leave', 'types'], queryFn: () => api.get<LeaveType[]>('/api/leave/types'), staleTime: LONG })
export const useProjects = (all = false) => useQuery({ queryKey: ['projects', all], queryFn: () => api.get<Project[]>(`/api/projects${all ? '?all=true' : ''}`), staleTime: LONG })

export const useApprovalSummary = (enabled: boolean) => useQuery({
  queryKey: ['approvals', 'summary'], queryFn: () => api.get<ApprovalSummary>('/api/approvals/summary'),
  enabled, refetchInterval: 60_000,
})
export const useNotifications = () => useQuery({
  queryKey: ['notifications'], queryFn: () => api.get<{ items: Notification[]; unread: number }>('/api/notifications'),
  refetchInterval: 60_000,
})

/**
 * Mutation helper: shows a success toast, surfaces API errors as toasts, and invalidates the given query keys
 * so every screen showing that data refreshes automatically.
 */
export function useAction<TVars = void, TResult = unknown>(
  fn: (vars: TVars) => Promise<TResult>,
  opts: { success?: string | ((r: TResult, v: TVars) => string); invalidate?: QueryKey[]; onSuccess?: (r: TResult, v: TVars) => void; silentError?: boolean } = {},
) {
  const qc = useQueryClient()
  return useMutation<TResult, ApiError, TVars>({
    mutationFn: fn,
    onSuccess: (r, v) => {
      if (opts.success) toast.success(typeof opts.success === 'function' ? opts.success(r, v) : opts.success)
      opts.invalidate?.forEach((k) => qc.invalidateQueries({ queryKey: k }))
      opts.onSuccess?.(r, v)
    },
    onError: (e) => { if (!opts.silentError) toast.error(e.message) },
  })
}
