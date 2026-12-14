import { useQuery } from '@tanstack/react-query'
import { authApi, authKeys } from '../api/authApi.ts'
import { HttpError } from '../api/httpClient.ts'

// 로그인한 사용자. 로그인하지 않았으면 data가 null이다.
export function useMe() {
  return useQuery({
    queryKey: authKeys.me,
    queryFn: async () => {
      try {
        return await authApi.getMe()
      } catch (error) {
        if (error instanceof HttpError && error.status === 401) return null
        throw error
      }
    },
    staleTime: 5 * 60 * 1000,
  })
}
