import type { Stock } from './api/watchlistApi.ts'

// 비교 차트에 함께 그릴 수 있는 종목 수와 선 색 (선택한 순서대로)
export const MAX_COMPARE = 4
export const LINE_COLORS = ['#6d4cf2', '#ff5f8a', '#97bd3f', '#ffb43d']

export const PERIODS = [
  { id: '1w', label: '1주', days: 5 },
  { id: '1m', label: '1개월', days: 22 },
  { id: '3m', label: '3개월', days: 66 },
  { id: '1y', label: '1년', days: 250 },
] as const

export type PeriodId = (typeof PERIODS)[number]['id']

// 비교 중인 종목 한 줄: 기간 안의 가격과 시작일 대비 등락률
export interface ComparedStock extends Stock {
  color: string
  prices: number[]
  returns: number[]
}
