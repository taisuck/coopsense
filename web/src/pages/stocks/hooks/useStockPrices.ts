import { keepPreviousData, useQuery, type QueryClient, useQueryClient } from '@tanstack/react-query'
import { HttpError } from '../../../shared/api/httpClient.ts'
import { stockPricesApi, stockPricesKeys, type StockPricePeriod } from '../api/stockPricesApi.ts'

export const REFRESH_MS = 60_000

export const hasStatus = (error: unknown, status: number) => error instanceof HttpError && error.status === status

// 토큰을 갱신해도 401인 시세 조회가 있으면 로그인이 만료된 것이다. 자동 갱신을 모두 멈춘다.
const isExpired = (client: QueryClient) =>
  client.getQueryCache().findAll({ queryKey: stockPricesKeys.all, type: 'active' }).some((q) => hasStatus(q.state.error, 401))

// 60초마다 다시 부르는 설정. 탭이 가려지면 멈추고(React Query 기본 동작),
// 다시 보일 때 마지막 조회가 60초를 넘었으면 바로 부른다.
function refreshOptions(client: QueryClient, live: boolean) {
  return {
    staleTime: REFRESH_MS,
    // 서버가 이미 기다린 뒤 503을 주므로 자동 재시도 없이 바로 안내한다.
    retry: false,
    refetchInterval: () => (live && !isExpired(client) ? REFRESH_MS : false),
    refetchOnWindowFocus: () => live && !isExpired(client),
    refetchOnReconnect: () => live && !isExpired(client),
  } as const
}

// 관심 종목 전체의 최근 시세
export function useLatestPrices() {
  const client = useQueryClient()
  return useQuery({
    queryKey: stockPricesKeys.latest,
    // requestedAt: 요청을 시작한 시각. 늦게 온 응답인지 가릴 때 쓴다.
    queryFn: async () => {
      const requestedAt = Date.now()
      return { ...(await stockPricesApi.latest()), requestedAt }
    },
    ...refreshOptions(client, true),
  })
}

// 기간별 시세. 자동 갱신은 1일과 1주만 한다.
// 종목이나 기간을 바꾸면 새 응답이 올 때까지 이전 자료를 준다 (isPlaceholderData).
export function usePriceHistory(codes: string[], period: StockPricePeriod, enabled: boolean) {
  const client = useQueryClient()
  const sorted = codes.toSorted() // 고른 순서만 다르면 같은 조회다.
  return useQuery({
    queryKey: stockPricesKeys.history(sorted, period),
    queryFn: () => stockPricesApi.history(sorted, period),
    enabled,
    placeholderData: keepPreviousData,
    ...refreshOptions(client, period === '1d' || period === '1w'),
  })
}
