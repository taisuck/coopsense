// 백엔드 사용자 타입 (docs/openapi.yml)
export type UserRole = 'user' | 'admin'
export type UserStatus = 'active' | 'disabled'

// GET /users/me
export interface Me {
  id: string
  email: string | null
  name: string | null
  picture: string | null
  role: UserRole
  status: UserStatus
}
