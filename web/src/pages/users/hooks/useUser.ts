import { useQuery } from '@tanstack/react-query'
import { adminUsersApi, adminUsersKeys } from '../../../shared/api/adminUsersApi.ts'

export function useUser(id: string) {
  return useQuery({ queryKey: adminUsersKeys.detail(id), queryFn: () => adminUsersApi.get(id) })
}
