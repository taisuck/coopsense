import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiKeysApi, apiKeysKeys } from './api/apiKeysApi.ts'
import { DEFAULT_SCOPES } from './types.ts'

export function useApiKeys() {
  return useQuery({ queryKey: apiKeysKeys.mine, queryFn: apiKeysApi.list })
}

export function useCreateApiKey() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (name: string) => apiKeysApi.create({ name, scopes: DEFAULT_SCOPES, expires_in_days: null }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: apiKeysKeys.mine }),
  })
}

export function useRevokeApiKey() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: apiKeysApi.revoke,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: apiKeysKeys.mine }),
  })
}
