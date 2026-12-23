import { authApi } from '../../../shared/api/authApi.ts'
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
  // 이 API는 로그인 쿠키가 없으면 401이 아니라 기본 사용자의 목록을 준다. 다른 사람의 목록이 보이지 않게
  // 로그인이 필요한 호출을 먼저 해서 토큰을 갱신하고, 그것도 실패하면(401) 목록을 부르지 않는다.
  list: async () => {
    await authApi.getMe()
    return httpClient<Stock[]>('/watchlist/stocks')
  },
}
