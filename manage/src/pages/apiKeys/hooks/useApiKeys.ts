import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { type AdminKeyParams, apiKeysApi, apiKeysKeys } from '../api/apiKeysApi.ts'

export function useMyApiKeys() {
  return useQuery({ queryKey: apiKeysKeys.mine, queryFn: apiKeysApi.list })
}

export function useAdminApiKeys(params: AdminKeyParams, enabled: boolean) {
  return useQuery({ queryKey: apiKeysKeys.admin(params), queryFn: () => apiKeysApi.adminList(params), enabled })
}

// 발급, 폐기 뒤에는 내 키와 전체 키 목록을 모두 새로 받는다.
function useInvalidate() {
  const queryClient = useQueryClient()
  return () => queryClient.invalidateQueries({ queryKey: apiKeysKeys.all })
}

export function useCreateApiKey() {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: apiKeysApi.create, onSuccess: invalidate })
}

// admin이 true면 관리자 강제 폐기 API를 쓴다.
export function useRevokeApiKey() {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: ({ id, admin }: { id: string; admin: boolean }) => (admin ? apiKeysApi.adminRevoke(id) : apiKeysApi.revoke(id)),
    onSuccess: invalidate,
  })
}
