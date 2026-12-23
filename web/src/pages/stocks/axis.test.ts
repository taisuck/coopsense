import { expect, it } from 'vitest'
import type { StockPricePeriod } from './api/stockPricesApi.ts'
import { buildTicks, formatPoint } from './axis.ts'
import { toKst } from './kst.ts'

const at = (text: string) => toKst(`${text}+09:00`)
const labels = (times: string[], period: StockPricePeriod, width = 800) => buildTicks(times.map(at), period, width, 2026).labels.map((t) => t.label)

// 09:01부터 minutes분 동안의 1분 칸
const minutes = (count: number) => Array.from({ length: count }, (_, i) => new Date(Date.UTC(2026, 11, 23, 9, i + 1)).toISOString().slice(0, 19))
const days = (list: string[]) => list.map((d) => `${d}T15:29:40`)

it('1일은 양 끝과 정시를 표시한다', () => {
  expect(labels([...minutes(319), '2026-12-23T14:20:11.482'], '1d')).toEqual(['09:01', '10:00', '11:00', '12:00', '13:00', '14:20'])
})

it('1주는 날짜가 바뀌는 칸을 표시하고, 글자를 뺀 경계에도 세로선을 긋는다', () => {
  const times = ['17', '18', '21', '22', '23'].flatMap((d) => ['T09:10:00', 'T12:00:00', 'T15:30:00'].map((t) => `2026-12-${d}${t}`))
  expect(labels(times, '1w')).toEqual(['12/17 (목)', '12/18 (금)', '12/21 (월)', '12/22 (화)', '12/23 (수)', '12/23 15:30'])
  const narrow = buildTicks(times.map(at), '1w', 220, 2026)
  expect(narrow.labels.length).toBeLessThan(6)
  expect(narrow.lines).toEqual([3, 6, 9, 12])
})

it('1개월은 매주 첫 거래일, 3개월과 1년은 매월 첫 거래일을 표시한다', () => {
  const month = days(['2026-12-02', '2026-12-03', '2026-12-04', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-14', '2026-12-15', '2026-12-16'])
  expect(labels(month, '1m')).toEqual(['12/2', '12/8', '12/14', '12/16'])
  const long = days(['2025-12-24', '2025-12-26', '2026-01-02', '2026-01-05', '2026-02-02', '2026-02-03', '2026-02-04'])
  expect(labels(long, '1y')).toEqual(['2025년 12월', '2026년 1월', '2월', '2/4'])
  expect(labels(long, '3m')).toEqual(['2025/12/24', '1/2', '2/2', '2/4'])
})

it('툴팁 시각은 기간마다 다르게 적는다', () => {
  const t = at('2026-03-02T10:05:00')
  expect(formatPoint(t, '1d', 2026)).toBe('3/2 (월) 10:05')
  expect(formatPoint(t, '3m', 2026)).toBe('3/2 (월)')
  expect(formatPoint(t, '1y', 2026)).toBe('2026/3/2 (월)')
})
