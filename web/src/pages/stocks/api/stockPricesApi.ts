import { httpClient } from '../../../shared/api/httpClient.ts'

// 시세 API (docs/openapi.yml의 stock-prices). 시각은 KST ISO 8601이고 소수 초가 있을 수 있다.

export type StockPricePeriod = '1d' | '1w' | '1m' | '3m' | '1y'

// price와 collected_at은 함께 null이거나 함께 값이 있다. change_rate만 null일 수도 있다.
export interface LatestStockPrice {
  code: string
  price: number | null
  change_rate: number | null // 단위 % (1.23은 1.23%)
  collected_at: string | null
}

export interface LatestStockPrices {
  as_of: string | null
  delayed: boolean
  items: LatestStockPrice[]
}

export interface StockPriceSeries {
  code: string
  prices: (number | null)[] // times와 길이가 같다. 수집하지 못한 칸은 null
  first_at: string | null
  last_at: string | null
  high: number | null
  low: number | null
  partial: boolean // 자료가 없으면(first_at이 null) false
}

export interface StockPriceHistory {
  period: StockPricePeriod
  times: string[]
  series: StockPriceSeries[]
}

// 요청한 기준일(YYYY-MM-DD, 현재 기준이면 null)을 응답에 붙인 것.
// 새 응답을 기다리며 이전 자료를 보여줄 때 어느 기준일의 자료인지 알 수 있다.
export interface DatedPriceHistory extends StockPriceHistory {
  baseDate: string | null
}

export const stockPricesKeys = {
  latest: ['stock-prices', 'latest'] as const,
  history: (codes: string[], period: StockPricePeriod, baseDate: string | null) => ['stock-prices', 'history', period, baseDate, codes] as const,
}

// API가 받는 종목 코드 형식. 다른 코드를 섞어 보내면 요청 전체가 422가 된다.
export const isPriceCode = (code: string) => /^[0-9A-Z]{6,9}$/.test(code)

export const stockPricesApi = {
  latest: () => httpClient<LatestStockPrices>('/stock-prices/latest'),
  history: async (codes: string[], period: StockPricePeriod, baseDate: string | null): Promise<DatedPriceHistory> => {
    const search = new URLSearchParams()
    for (const code of codes) search.append('codes', code)
    search.set('period', period)
    if (baseDate !== null) search.set('base_date', baseDate)
    return { ...(await httpClient<StockPriceHistory>(`/stock-prices/history?${search}`)), baseDate }
  },
}
