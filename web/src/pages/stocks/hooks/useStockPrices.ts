import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { HttpError } from '../../../shared/api/httpClient.ts'
import { stockPricesApi, stockPricesKeys, type StockPricePeriod } from '../api/stockPricesApi.ts'

export const REFRESH_MS = 60_000

export const hasStatus = (error: unknown, status: number) => error instanceof HttpError && error.status === status

// 60초마다 다시 부르는 설정. 탭이 가려지면 멈추고(React Query 기본 동작),
// 다시 보일 때 마지막 조회가 60초를 넘었으면 바로 부른다.
function refreshOptions(live: boolean) {
  return {
    staleTime: REFRESH_MS,
    // 서버가 이미 기다린 뒤 503을 주므로 자동 재시도 없이 바로 안내한다.
    retry: false,
    refetchInterval: live ? REFRESH_MS : (false as const),
    refetchOnWindowFocus: live,
    refetchOnReconnect: live,
  }
}

// 관심 종목 전체의 최근 시세
export function useLatestPrices() {
  return useQuery({
    queryKey: stockPricesKeys.latest,
    queryFn: stockPricesApi.latest,
    ...refreshOptions(true),
  })
}

// 기간별 시세. 자동 갱신은 현재 기준(baseDate가 null)의 1일과 1주만 한다.
// 과거 기준일의 자료는 바뀌지 않는다고 보고 한 번 받으면 다시 부르지 않는다.
// 종목, 기간, 기준일을 바꾸면 새 응답이 올 때까지 이전 자료를 준다 (isPlaceholderData).
export function usePriceHistory(codes: string[], period: StockPricePeriod, baseDate: string | null, enabled: boolean) {
  const sorted = codes.toSorted() // 고른 순서만 다르면 같은 조회다.
  return useQuery({
    queryKey: stockPricesKeys.history(sorted, period, baseDate),
    queryFn: () => stockPricesApi.history(sorted, period, baseDate),
    enabled,
    placeholderData: keepPreviousData,
    ...refreshOptions(baseDate === null && (period === '1d' || period === '1w')),
    ...(baseDate !== null && { staleTime: Infinity }),
  })
}
