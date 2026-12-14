import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { authApi } from '../api/authApi.ts'
import { ROUTES } from '../constants/routes.ts'

// 로그아웃 후 캐시를 비우고 로그인 화면으로 간다. 서버 요청이 실패해도 화면은 로그아웃한다.
export function useLogout() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  return useMutation({
    mutationFn: authApi.logout,
    onSettled: () => {
      queryClient.clear()
      navigate(ROUTES.login, { replace: true })
    },
  })
}
