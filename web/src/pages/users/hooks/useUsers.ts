import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { adminUsersApi, adminUsersKeys, type UserListParams } from '../../../shared/api/adminUsersApi.ts'
import { useDebouncedValue } from '../../../shared/hooks/useDebouncedValue.ts'
import { useUserFilterStore } from '../stores/useUserFilterStore.ts'
import { PAGE_SIZE } from '../types.ts'

// 필터 조건으로 회원 목록을 불러온다. 검색어는 입력이 멈춘 뒤에 반영한다.
export function useUsers() {
  const { tab, query, role, page } = useUserFilterStore()
  const q = useDebouncedValue(query.trim())
  const params: UserListParams = {
    q: q || undefined,
    status: tab === 'all' ? undefined : tab,
    role: role || undefined,
    offset: page * PAGE_SIZE,
    limit: PAGE_SIZE,
  }
  return useQuery({
    queryKey: adminUsersKeys.list(params),
    queryFn: () => adminUsersApi.list(params),
    placeholderData: keepPreviousData,
  })
}

export function useUserStats() {
  return useQuery({ queryKey: adminUsersKeys.stats, queryFn: adminUsersApi.stats })
}
