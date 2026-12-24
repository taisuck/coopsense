import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { authKeys } from '../api/authApi.ts'
import { onSessionExpired } from '../api/httpClient.ts'

// 로그인해 쓰던 중에 로그인이 만료되면 true가 된다. 이때 받아 둔 자료(캐시)도 비운다.
// 처음부터 로그인하지 않은 사용자는 만료가 아니다.
export function useSessionExpiry(): boolean {
  const queryClient = useQueryClient()
  const [expired, setExpired] = useState(false)
  useEffect(
    () =>
      onSessionExpired(() => {
        if (!queryClient.getQueryData(authKeys.me)) return
        queryClient.clear()
        setExpired(true)
      }),
    [queryClient],
  )
  return expired
}
