import { httpClient } from '../../../../shared/api/httpClient.ts'
import type { ApiKey, ApiKeyCreate, ApiKeyCreated } from '../types.ts'

// 내 API 키 API (docs/openapi.yml의 api-keys)

export const apiKeysKeys = {
  mine: ['api-keys', 'mine'] as const,
}

export const apiKeysApi = {
  // 폐기한 키는 보여주지 않는다.
  list: () => httpClient<ApiKey[]>('/api-keys?status=active'),
  create: (body: ApiKeyCreate) => httpClient<ApiKeyCreated>('/api-keys', { method: 'POST', body: JSON.stringify(body) }),
  revoke: (id: string) => httpClient<void>(`/api-keys/${encodeURIComponent(id)}`, { method: 'DELETE' }),
}
