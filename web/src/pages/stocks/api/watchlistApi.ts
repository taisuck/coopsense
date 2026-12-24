import { httpClient } from '../../../shared/api/httpClient.ts'

// 관심 주식 API (docs/openapi.yml의 watchlist)

// 주식 종목 (docs/openapi.yml의 Stock)
export interface Stock {
  id: string
  name: string
  code: string
}

export const watchlistKeys = {
  list: ['watchlist', 'stocks'] as const,
}

export const watchlistApi = {
  // 내 관심 주식. 추가한 순서(오래된 것 먼저)로 온다.
  list: () => httpClient<Stock[]>('/watchlist/stocks'),
}
