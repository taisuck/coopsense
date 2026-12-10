import { httpClient } from '../../../shared/api/httpClient.ts'
import type { Stock } from '../types.ts'

// 주식 종목과 관심주식 API (docs/openapi.yml의 stocks, watchlist)

export const watchlistKeys = {
  stocks: ['stocks'] as const,
  watchlist: ['watchlist', 'stocks'] as const,
}

export const watchlistApi = {
  // 한국투자증권 종목 전체 목록
  stocks: () => httpClient<Stock[]>('/stocks'),
  // 내 관심주식. 추가한 순서(오래된 것 먼저)로 온다.
  list: () => httpClient<Stock[]>('/watchlist/stocks'),
  add: (code: string) => httpClient<void>('/watchlist/stocks', { method: 'POST', body: JSON.stringify({ code }) }),
  remove: (code: string) => httpClient<void>(`/watchlist/stocks/${encodeURIComponent(code)}`, { method: 'DELETE' }),
}
