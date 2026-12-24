import type { DatedPriceHistory, StockPricePeriod } from './api/stockPricesApi.ts'
import { formatDate, formatDay, formatTime, parseKstDate, toKst, type KstTime } from './kst.ts'

// 기간별 시세 응답을 차트와 표가 쓰는 모양으로 바꾼다.

export interface SeriesView {
  prices: (number | null)[] // times와 길이가 같다
  returns: (number | null)[] // 첫 값을 0으로 한 수익률
  count: number // 수익률이 있는 지점 수
  change: number | null // 기간 등락. 지점이 2개 이상일 때만 있다.
  last: number | null // 선 끝의 가격
  firstAt: KstTime | null // 실제 첫 수집 시각. 자료가 없으면 null
  high: number | null
  low: number | null
  partial: boolean
}

export interface ChartData {
  period: StockPricePeriod
  baseDate: string | null // 이 자료를 요청할 때 쓴 기준일. 현재 기준이면 null
  times: KstTime[]
  series: Map<string, SeriesView>
}

export const isDrawable = (s: SeriesView) => s.count >= 2

// 보여줄 종목만 남기고, 앞뒤에서 모든 종목이 비어 있는 칸을 뺀다.
// (체크를 푼 종목 때문에 남은 칸이 빈칸으로 보이지 않게 한다)
export function buildChart(history: DatedPriceHistory, codes: string[]): ChartData {
  const shown = history.series.filter((s) => codes.includes(s.code))
  const hasValue = (_: unknown, i: number) => shown.some((s) => s.prices[i] !== null)
  const from = history.times.findIndex(hasValue)
  const to = from < 0 ? 0 : history.times.findLastIndex(hasValue) + 1
  const start = Math.max(from, 0)

  const series = new Map<string, SeriesView>()
  for (const s of shown) {
    const prices = s.prices.slice(start, to)
    // 0원은 정상 가격이 아니다. 나눌 수 없으므로 수익률 계산과 선에서 뺀다.
    const base = prices.find((p) => p !== null && p > 0)
    const returns = prices.map((p) => (p === null || p <= 0 || !base ? null : p / base - 1))
    const count = returns.filter((r) => r !== null).length
    const end = returns.findLastIndex((r) => r !== null)
    series.set(s.code, {
      prices,
      returns,
      count,
      change: count >= 2 ? returns[end] : null,
      last: end < 0 ? null : prices[end],
      firstAt: s.first_at === null ? null : toKst(s.first_at),
      high: s.high,
      low: s.low,
      partial: s.first_at !== null && s.partial,
    })
  }
  return { period: history.period, baseDate: history.baseDate, times: history.times.slice(start, to).map((t) => toKst(t)), series }
}

export interface Point {
  index: number
  value: number
}

// null에서 선을 나눈다. 지점이 하나뿐인 조각은 점으로 그린다.
export function splitSegments(values: (number | null)[]): Point[][] {
  const segments: Point[][] = []
  let current: Point[] = []
  values.forEach((value, index) => {
    if (value !== null) {
      if (current.length === 0) segments.push(current)
      current.push({ index, value })
    } else if (current.length > 0) {
      current = []
    }
  })
  return segments
}

// 세로축 범위. 0%를 늘 포함하고 위아래에 여유를 둔다.
export function returnRange(list: SeriesView[]): { lo: number; hi: number } {
  let lo = 0
  let hi = 0
  for (const s of list) {
    for (const r of s.returns) {
      if (r === null) continue
      lo = Math.min(lo, r)
      hi = Math.max(hi, r)
    }
  }
  const pad = Math.max((hi - lo) * 0.08, 0.005)
  return { lo: lo - pad, hi: hi + pad }
}

// 선 끝 번호의 세로 위치(px). 겹치지 않게 gap 이상 벌리고 아래로 넘치면 위로 민다.
export function spreadLabels(tops: number[], height: number, gap = 20): number[] {
  const order = tops.map((top, i) => ({ top, i })).sort((a, b) => a.top - b.top)
  order.forEach((e, k) => {
    if (k > 0) e.top = Math.max(e.top, order[k - 1].top + gap)
  })
  let limit = height - 4
  for (const e of order.toReversed()) {
    e.top = Math.min(e.top, limit)
    limit = e.top - gap
  }
  const out = [...tops]
  for (const e of order) out[e.i] = e.top
  return out
}

// "12/21부터"의 앞부분. 1일은 날짜가 모두 같아 시각을 쓴다.
export const formatStart = (t: KstTime, period: StockPricePeriod) => (period === '1d' ? formatTime(t) : formatDate(t))

// 1일에서 기준일에 자료가 없어 그 전의 다른 날을 보여줄 때의 안내. 휴장일인지는 알 수 없다.
export function otherDayNotice({ period, baseDate, times }: ChartData): string | null {
  if (baseDate === null || period !== '1d' || times.length === 0) return null
  const base = parseKstDate(baseDate)
  if (times[0].day === base.day) return null
  return `${formatDay(base)}에는 수집된 시세가 없어 ${formatDay(times[0])} 차트를 보여줍니다.`
}

// 자료가 기간보다 짧을 때의 안내 한 줄. 짧은지는 서버가 준 partial로만 판단한다.
export function shortDataNotice(list: SeriesView[], period: StockPricePeriod): string | null {
  const drawn = list.filter(isDrawable)
  if (!drawn.some((s) => s.partial)) return null
  const starts = new Set(drawn.map((s) => formatStart(s.firstAt!, period)))
  if (starts.size > 1) {
    return `종목마다 수집 시작${period === '1d' ? ' 시각' : '일'}이 다릅니다. 각 종목의 첫 값을 0%로 계산했습니다.`
  }
  if (!drawn.every((s) => s.partial)) return null
  const [start] = starts
  return period === '1d' ? `${start}부터 수집된 자료입니다.` : `${start}부터 수집된 자료입니다. 선택한 기간보다 짧아 있는 만큼만 보여줍니다.`
}
