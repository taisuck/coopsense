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
  expires_at: string | null
  last_used_at: string | null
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

// 새 키에 주는 권한. 권한을 고르는 화면이 디자인에 없어 읽기 권한만 준다.
export const DEFAULT_SCOPES: ApiKeyScope[] = ['stocks:read', 'watchlist:read', 'feed:read']
