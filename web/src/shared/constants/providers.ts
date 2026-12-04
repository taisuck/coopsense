import type { ApiProvider } from '../types/user.ts'

// 소셜 로그인 제공자 표시 정보 (로고 글자와 색). 로그인은 Google만 쓰지만,
// 백엔드 데이터에 다른 제공자가 올 수 있어 표시 정보는 모두 둔다.
export type LogoProvider = ApiProvider

export interface ProviderInfo {
  id: LogoProvider
  name: string
  mark: string
  background: string
  color: string
}

export const PROVIDERS: Record<LogoProvider, ProviderInfo> = {
  google: { id: 'google', name: 'Google', mark: 'G', background: '#ffffff', color: '#1a56c4' },
  kakao: { id: 'kakao', name: '카카오', mark: 'K', background: '#fee500', color: '#191919' },
  naver: { id: 'naver', name: '네이버', mark: 'N', background: '#03c75a', color: '#05240f' },
  apple: { id: 'apple', name: 'Apple', mark: 'A', background: '#000000', color: '#ffffff' },
}
