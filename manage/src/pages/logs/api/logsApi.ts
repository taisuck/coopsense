import { httpClient, toQuery } from '../../../shared/api/httpClient.ts'
import { PAGE_SIZE, type LogPage, type LogParams } from '../types.ts'

// 관리자 로그 조회 API (docs/openapi-admin.yml의 admin-logs)

export const logsKeys = {
  // 날짜가 잘못되어 조회하지 않을 때는 params가 null이다.
  list: (params: LogParams | null) => ['admin-logs', params] as const,
}

export const logsApi = {
  // before를 주면 그 로그보다 오래된 것만 받는다.
  list: (params: LogParams, before?: string, signal?: AbortSignal) =>
    httpClient<LogPage>(`/admin/logs${toQuery({ ...params, before, limit: PAGE_SIZE })}`, { signal }),
}
