import { httpClient, toQuery } from '../../../shared/api/httpClient.ts'
import type { ApiKey, ApiKeyCreate, ApiKeyCreated, ApiKeyListResponse, ApiKeyStatus } from '../types.ts'

// API 키 API. 내 키는 docs/openapi.yml(api-keys), 전체 키는 docs/openapi-admin.yml(admin-api-keys)

export interface AdminKeyParams {
  status?: ApiKeyStatus
  offset?: number
  limit?: number
}

const keyPath = (id: string) => `/api-keys/${encodeURIComponent(id)}`

export const apiKeysKeys = {
  all: ['api-keys'] as const,
  mine: ['api-keys', 'mine'] as const,
  admin: (params: AdminKeyParams) => ['api-keys', 'admin', params] as const,
}

export const apiKeysApi = {
  list: () => httpClient<ApiKey[]>('/api-keys'),
  create: (body: ApiKeyCreate) => httpClient<ApiKeyCreated>('/api-keys', { method: 'POST', body: JSON.stringify(body) }),
  revoke: (id: string) => httpClient<void>(keyPath(id), { method: 'DELETE' }),
  adminList: (params: AdminKeyParams) => httpClient<ApiKeyListResponse>(`/admin/api-keys${toQuery({ ...params })}`),
  adminRevoke: (id: string) =>
    httpClient<void>(`/admin/api-keys/${encodeURIComponent(id)}/revoke`, { method: 'POST' }),
}
