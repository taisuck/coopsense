import type { LatestStockPrice, StockPricePeriod } from './api/stockPricesApi.ts'
import type { SeriesView } from './chartModel.ts'

// 비교 차트에 함께 그릴 수 있는 종목 수와 선 색 (선택한 순서대로)
export const MAX_COMPARE = 4
export const LINE_COLORS = ['#6d4cf2', '#ff5f8a', '#97bd3f', '#ffb43d']

export const PERIODS: readonly { id: StockPricePeriod; label: string }[] = [
  { id: '1d', label: '1일' },
  { id: '1w', label: '1주' },
  { id: '1m', label: '1개월' },
  { id: '3m', label: '3개월' },
  { id: '1y', label: '1년' },
]
export const DEFAULT_PERIOD: StockPricePeriod = '1w'

export const periodLabel = (id: StockPricePeriod) => PERIODS.find((p) => p.id === id)!.label

// 최근 시세: 'loading' 아직 모름, 'error' 받지 못함, 'none' 수집된 시세 없음
// 추가한 직후처럼 응답에 그 종목이 아직 없으면 'none'이 아니라 'loading'이다.
export type Quote = LatestStockPrice | 'loading' | 'error' | 'none'

// 기간별 시세: 'loading' 아직 모름, 'error' 받지 못함
export type SeriesState = SeriesView | 'loading' | 'error'

// 비교 중인 종목 하나
export interface ComparedStock {
  code: string
  name: string
  color: string
  // 체크한 순서 (1~4). 카드, 범례, 선 끝, 표에 똑같이 붙인다.
  no: number
  quote: Quote
  series: SeriesState
}
