import { useMutation, useQueryClient } from '@tanstack/react-query'
import { adminUsersApi, adminUsersKeys } from '../../../shared/api/adminUsersApi.ts'
import type { UserRole, UserStatus } from '../../../shared/types/user.ts'

// 회원 변경 후에는 목록, 통계, 상세를 모두 새로 불러온다.
function useInvalidate() {
  const queryClient = useQueryClient()
  return () => queryClient.invalidateQueries({ queryKey: adminUsersKeys.all })
}

export function useBulkStatus() {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (body: { user_ids: string[]; status: UserStatus }) => adminUsersApi.bulkStatus(body),
    onSuccess: invalidate,
  })
}

export function useUpdateUser(id: string) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: async (change: { name?: string; role?: UserRole; status?: UserStatus; reason?: string }) => {
      const { status, reason, ...fields } = change
      let result = undefined
      if (Object.keys(fields).length > 0) result = await adminUsersApi.update(id, fields)
      if (status) result = await adminUsersApi.updateStatus(id, { status, reason: reason || undefined })
      return result
    },
    onSuccess: invalidate,
  })
}

export function useRevokeTokens(id: string) {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: () => adminUsersApi.revokeTokens(id), onSuccess: invalidate })
}

export function useDeleteUser(id: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => adminUsersApi.remove(id),
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: adminUsersKeys.detail(id) })
      return queryClient.invalidateQueries({ queryKey: adminUsersKeys.all })
    },
  })
}
