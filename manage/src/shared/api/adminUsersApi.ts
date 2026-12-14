import type { UserListResponse, UserRole, UserStats, UserStatus, UserSummary } from '../types/user.ts'
import { httpClient, toQuery } from './httpClient.ts'

// 관리자 회원 API (docs/openapi-admin.yml). 대시보드와 사용자 관리 화면이 함께 쓴다.

export interface IdentityRead {
  id: string
  provider: string
  provider_user_id: string
  email: string | null
  created_at: string
  last_login_at: string | null
}

export interface UserDetail extends UserSummary {
  identities: IdentityRead[]
  active_session_count: number
  disabled_reason?: string | null
  updated_at: string
}

export interface UserListParams {
  q?: string
  status?: UserStatus
  role?: UserRole
  sort?: string
  offset?: number
  limit?: number
}

export interface BulkStatusResult {
  updated: string[]
  failed: { user_id: string; reason: string }[]
}

const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) })
const userPath = (id: string) => `/admin/users/${encodeURIComponent(id)}`

export const adminUsersKeys = {
  all: ['admin-users'] as const,
  list: (params: UserListParams) => ['admin-users', 'list', params] as const,
  stats: ['admin-users', 'stats'] as const,
  detail: (id: string) => ['admin-users', 'detail', id] as const,
}

export const adminUsersApi = {
  list: (params: UserListParams) =>
    httpClient<UserListResponse>(`/admin/users${toQuery({ ...params })}`),
  stats: () => httpClient<UserStats>('/admin/users/stats'),
  get: (id: string) => httpClient<UserDetail>(userPath(id)),
  update: (id: string, body: { name?: string; role?: UserRole }) => httpClient<UserDetail>(userPath(id), json('PATCH', body)),
  updateStatus: (id: string, body: { status: UserStatus; reason?: string }) =>
    httpClient<UserDetail>(`${userPath(id)}/status`, json('PATCH', body)),
  bulkStatus: (body: { user_ids: string[]; status: UserStatus; reason?: string }) =>
    httpClient<BulkStatusResult>('/admin/users/bulk-status', json('POST', body)),
  revokeTokens: (id: string) => httpClient<{ revoked_count: number }>(`${userPath(id)}/revoke-tokens`, { method: 'POST' }),
  remove: (id: string) => httpClient<void>(userPath(id), { method: 'DELETE' }),
}
