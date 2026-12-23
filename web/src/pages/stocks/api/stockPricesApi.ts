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

export const stockPricesKeys = {
  all: ['stock-prices'] as const,
  latest: ['stock-prices', 'latest'] as const,
  history: (codes: string[], period: StockPricePeriod) => ['stock-prices', 'history', period, codes] as const,
}

// API가 받는 종목 코드 형식. 다른 코드를 섞어 보내면 요청 전체가 422가 된다.
export const isPriceCode = (code: string) => /^[0-9A-Z]{6,9}$/.test(code)

export const stockPricesApi = {
  latest: () => httpClient<LatestStockPrices>('/stock-prices/latest'),
  history: (codes: string[], period: StockPricePeriod) => {
    const search = new URLSearchParams()
    for (const code of codes) search.append('codes', code)
    search.set('period', period)
    return httpClient<StockPriceHistory>(`/stock-prices/history?${search}`)
  },
}
