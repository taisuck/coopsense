import type { Tone } from '../../shared/components/SubtleBadge.tsx'

// API 키 (docs/openapi.yml의 ApiKey). key_hash는 응답에 없다.
export type ApiKeyStatus = 'active' | 'revoked'
export type ApiKeyScope = 'stocks:read' | 'watchlist:read' | 'feed:read' | 'feed:write' | 'agent:use'

export interface ApiKey {
  id: string
  user_id: string
  name: string
  prefix: string
  scopes: ApiKeyScope[]
  status: ApiKeyStatus
  rate_limit: { per_minute: number }
  expires_at: string | null
  last_used_at: string | null
  last_used_ip: string | null
  created_at: string
  revoked_at: string | null
}

// 발급 응답. 원문 키(key)는 이때 한 번만 온다.
export interface ApiKeyCreated extends ApiKey {
  key: string
}

export interface ApiKeyCreate {
  name: string
  scopes: ApiKeyScope[]
  expires_in_days: number | null
}

export interface ApiKeyListResponse {
  items: ApiKey[]
  total: number
  offset: number
  limit: number
}

// 화면에서 고르는 권한 묶음. 어떤 scope를 묶을지는 임시안이다.
export const SCOPE_PRESETS: { label: string; tone: Tone; scopes: ApiKeyScope[] }[] = [
  { label: '읽기 전용', tone: 'secondary', scopes: ['stocks:read', 'watchlist:read', 'feed:read'] },
  { label: '읽기 · 쓰기', tone: 'primary', scopes: ['stocks:read', 'watchlist:read', 'feed:read', 'feed:write'] },
  { label: '전체 권한', tone: 'danger', scopes: ['stocks:read', 'watchlist:read', 'feed:read', 'feed:write', 'agent:use'] },
]

export const EXPIRY_OPTIONS: { label: string; days: number | null }[] = [
  { label: '30일', days: 30 },
  { label: '90일', days: 90 },
  { label: '1년', days: 365 },
  { label: '만료 없음', days: null },
]

// 만료가 이 기간 안에 다가오면 '만료 임박'으로 본다.
export const EXPIRING_SOON_DAYS = 30
export const ADMIN_PAGE_SIZE = 20
