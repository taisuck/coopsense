import type { Me } from '../types/user.ts'
import { API_BASE_URL, httpClient } from './httpClient.ts'

export const authKeys = {
  me: ['auth', 'me'] as const,
}

export const authApi = {
  getMe: () => httpClient<Me>('/users/me'),
  logout: () => httpClient<void>('/auth/logout', { method: 'POST' }),
  // 구글 로그인은 fetch가 아니라 브라우저 이동으로 시작한다. (백엔드가 구글로 리다이렉트)
  googleLoginUrl: `${API_BASE_URL}/auth/google/login`,
}
