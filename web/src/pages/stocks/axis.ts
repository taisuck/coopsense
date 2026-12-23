import type { StockPricePeriod } from './api/stockPricesApi.ts'
import { formatDate, formatDateTime, formatDay, formatMonth, formatTime, thisKstYear, weekOf, type KstTime } from './kst.ts'

// 가로축 눈금 (docs/ui/65-stock-chart.md 3.1)

export interface AxisTick {
  index: number
  label: string
  edge: 'left' | 'right' | null
}

const EDGE_GAP = 88 // 양 끝 눈금과의 최소 간격(px)
const TICK_GAP = 64 // 가운데 눈금끼리의 최소 간격(px)

// 가로 위치는 시각 축에서의 순번으로 정한다 (0~1). 모든 종목이 같은 축을 쓴다.
export const xRatio = (index: number, length: number) => (length > 1 ? index / (length - 1) : 0)

function edgeLabels(first: KstTime, last: KstTime, period: StockPricePeriod, year: number): [string, string] {
  switch (period) {
    case '1d':
      return [formatTime(first), formatTime(last)]
    case '1w':
      return [formatDay(first, year), formatDateTime(last, year)]
    case '1y':
      return [formatMonth(first, year), formatDate(last, year)]
    default:
      return [formatDate(first, year), formatDate(last, year)]
  }
}

function middleLabel(prev: KstTime, t: KstTime, period: StockPricePeriod, year: number): string | null {
  if (period === '1d') return t.minute === 0 ? formatTime(t) : null
  if (prev.day === t.day) return null
  if (period === '1w') return formatDay(t, year)
  if (period === '1m') return weekOf(prev) !== weekOf(t) ? formatDate(t, year) : null
  if (prev.month === t.month && prev.year === t.year) return null
  return period === '1y' ? formatMonth(t, year) : formatDate(t, year)
}

// 눈금 글자와 세로선 위치. 양 끝은 항상 두고, 가까운 가운데 눈금은 뺀다.
// 1주의 세로선은 글자를 뺀 날짜 경계에도 긋는다.
export function buildTicks(times: KstTime[], period: StockPricePeriod, width: number, year = thisKstYear()): { labels: AxisTick[]; lines: number[] } {
  const n = times.length
  if (n < 2) return { labels: [], lines: [] }
  const [left, right] = edgeLabels(times[0], times[n - 1], period, year)
  const middle: AxisTick[] = []
  const lines: number[] = []
  let prevX = -Infinity
  for (let index = 1; index < n - 1; index++) {
    const label = middleLabel(times[index - 1], times[index], period, year)
    if (label === null) continue
    const x = xRatio(index, n) * width
    const fits = x >= EDGE_GAP && width - x >= EDGE_GAP && x - prevX >= TICK_GAP
    if (fits) {
      middle.push({ index, label, edge: null })
      prevX = x
    }
    if (fits || period === '1w') lines.push(index)
  }
  return { labels: [{ index: 0, label: left, edge: 'left' }, ...middle, { index: n - 1, label: right, edge: 'right' }], lines }
}

// 툴팁의 시각
export function formatPoint(t: KstTime, period: StockPricePeriod, year = thisKstYear()): string {
  if (period === '1y') return formatDay(t, 0) // 1년은 올해 날짜에도 연도를 붙인다.
  if (period === '3m') return formatDay(t, year)
  return `${formatDay(t, year)} ${formatTime(t)}`
}
