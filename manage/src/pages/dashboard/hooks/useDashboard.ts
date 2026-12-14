import { useQuery } from '@tanstack/react-query'
import { adminUsersApi, adminUsersKeys, type UserListParams } from '../../../shared/api/adminUsersApi.ts'

export function useStats() {
  return useQuery({ queryKey: adminUsersKeys.stats, queryFn: adminUsersApi.stats })
}

// 정렬 기준으로 최근 회원 5명 (최근 로그인 순, 최근 가입 순)
export function useRecentUsers(sort: '-last_login_at' | '-created_at') {
  const params: UserListParams = { sort, limit: 5 }
  return useQuery({ queryKey: adminUsersKeys.list(params), queryFn: () => adminUsersApi.list(params) })
}
