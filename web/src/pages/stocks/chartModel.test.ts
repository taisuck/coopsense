import { expect, it } from 'vitest'
import type { DatedPriceHistory, StockPriceSeries } from './api/stockPricesApi.ts'
import { buildChart, returnRange, shortDataNotice, splitSegments, spreadLabels } from './chartModel.ts'
import { formatChange } from './format.ts'

const TIMES = ['2026-12-18T15:20:00+09:00', '2026-12-18T15:30:00+09:00', '2026-12-21T09:10:00+09:00', '2026-12-21T09:20:00+09:00']

function series(code: string, prices: (number | null)[], more: Partial<StockPriceSeries> = {}): StockPriceSeries {
  const first = prices.findIndex((p) => p !== null)
  return { code, prices, first_at: first < 0 ? null : TIMES[first], last_at: null, high: 999, low: 1, partial: false, ...more }
}
const history = (...list: StockPriceSeries[]): DatedPriceHistory => ({ period: '1w', baseDate: null, times: TIMES, series: list })

it('null에서 선을 나누고 앞뒤를 잇지 않는다', () => {
  expect(splitSegments([null, 1, 2, null, null, 3, null, 4, 5]).map((seg) => seg.map((p) => p.index))).toEqual([[1, 2], [5], [7, 8]])
  expect(splitSegments([null, null])).toEqual([])
})

it('종목마다 첫 값을 0으로 수익률을 계산하고 최고와 최저는 서버 값을 쓴다', () => {
  const chart = buildChart(history(series('A', [100, 110, null, 120]), series('B', [null, null, 200, 190])), ['A', 'B'])
  const a = chart.series.get('A')!
  const b = chart.series.get('B')!
  expect(a.change).toBeCloseTo(0.2)
  expect(a.high).toBe(999)
  expect(b.returns).toEqual([null, null, 0, 190 / 200 - 1])
  expect(b.prices).toHaveLength(chart.times.length)
})

it('체크를 푼 종목만 있던 앞뒤 칸은 뺀다', () => {
  const chart = buildChart(history(series('A', [100, 110, 115, 120]), series('B', [null, 200, 190, null])), ['B'])
  expect(chart.times).toHaveLength(2)
  expect(chart.series.get('B')!.prices).toEqual([200, 190])
  expect(chart.series.has('A')).toBe(false)
})

it('자료가 없거나 한 지점뿐이면 기간 등락이 없다', () => {
  const chart = buildChart(history(series('A', [null, null, null, null]), series('B', [null, 200, null, null])), ['A', 'B'])
  expect(chart.series.get('A')).toMatchObject({ count: 0, change: null, firstAt: null })
  expect(chart.series.get('B')).toMatchObject({ count: 1, change: null })
})

it('첫 가격이 0이면 0보다 큰 첫 가격을 기준으로 한다', () => {
  const chart = buildChart(history(series('A', [0, 100, 110, 0]), series('B', [0, 0, 0, 0])), ['A', 'B'])
  const a = chart.series.get('A')!
  const b = chart.series.get('B')!
  expect(a.returns).toEqual([null, 0, 110 / 100 - 1, null])
  expect(a.change).toBeCloseTo(0.1)
  expect(a.last).toBe(110) // 선 끝의 가격
  expect(b).toMatchObject({ count: 0, change: null, last: null })
  const { lo, hi } = returnRange([a, b])
  expect(Number.isFinite(lo) && Number.isFinite(hi)).toBe(true)
})

it('짧은지는 partial로만 판단한다', () => {
  const notice = (period: '1d' | '1w', ...list: StockPriceSeries[]) =>
    shortDataNotice([...buildChart(history(...list), list.map((s) => s.code)).series.values()], period)
  const late = [null, null, 1, 2]
  expect(notice('1w', series('A', late))).toBeNull()
  expect(notice('1w', series('A', late, { partial: true }))).toMatch(/^12\/21부터 수집된 자료입니다\. 선택한 기간보다/)
  expect(notice('1w', series('A', [1, 2, 3, 4]), series('B', late, { partial: true }))).toMatch(/시작일이 다릅니다/)
  expect(notice('1d', series('A', late, { partial: true, first_at: '2026-12-21T10:42:03.1+09:00' }))).toBe('10:42부터 수집된 자료입니다.')
})

it('선 끝 번호를 20px 이상 벌리고 차트 안에 둔다', () => {
  expect(spreadLabels([100, 105, 30], 280)).toEqual([100, 120, 30])
  expect(spreadLabels([275, 270], 280)).toEqual([276, 256])
})

it('0.00%로 보이는 등락에는 화살표를 붙이지 않는다', () => {
  expect([0.0123, -0.0085, 0, -0.00001].map(formatChange)).toEqual(['▲ 1.23%', '▼ 0.85%', '0.00%', '0.00%'])
})
