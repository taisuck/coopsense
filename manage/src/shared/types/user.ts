// 백엔드 사용자 관련 타입 (docs/openapi.yml, docs/openapi-admin.yml)
export type UserRole = 'user' | 'admin'
export type UserStatus = 'active' | 'disabled'
export type ApiProvider = 'google' | 'kakao' | 'naver' | 'apple'

// GET /users/me
export interface Me {
  id: string
  email: string | null
  name: string | null
  picture: string | null
  role: UserRole
  status: UserStatus
}

// 관리자 회원 목록의 한 줄
export interface UserSummary {
  id: string
  email: string | null
  email_verified: boolean
  name: string | null
  picture: string | null
  role: UserRole
  status: UserStatus
  providers: ApiProvider[]
  created_at: string
  last_login_at: string | null
}

export interface UserListResponse {
  items: UserSummary[]
  total: number
  offset: number
  limit: number
}

export interface UserStats {
  total: number
  active: number
  disabled: number
  admin_count: number
  new_today: number
  new_last_7_days: number
  by_provider?: Record<string, number>
}

export const ROLE_LABEL: Record<UserRole, string> = { admin: '관리자', user: '일반' }
export const STATUS_LABEL: Record<UserStatus, string> = { active: '활성', disabled: '비활성' }
