import { httpClient } from '../../../shared/api/httpClient.ts'

// 관심 주식 API (docs/openapi.yml의 watchlist)와 전체 종목 API (stocks)

// 주식 종목 (docs/openapi.yml의 Stock). id는 목록마다 뜻이 다르므로 종목은 code로 비교한다.
export interface Stock {
  id: string
  name: string
  code: string
}

export const watchlistKeys = {
  list: ['watchlist', 'stocks'] as const,
  allStocks: ['stocks'] as const,
}

export const watchlistApi = {
  // 내 관심 주식. 추가한 순서(오래된 것 먼저)로 온다.
  list: () => httpClient<Stock[]>('/watchlist/stocks'),
  // 추가할 수 있는 전체 종목. 검색과 페이징이 없다.
  allStocks: () => httpClient<Stock[]>('/stocks'),
  // 없는 종목이면 404, 이미 등록했으면 409
  add: (code: string) => httpClient<void>('/watchlist/stocks', { method: 'POST', body: JSON.stringify({ code }) }),
  // 목록에 없으면 404
  remove: (code: string) => httpClient<void>(`/watchlist/stocks/${encodeURIComponent(code)}`, { method: 'DELETE' }),
}
