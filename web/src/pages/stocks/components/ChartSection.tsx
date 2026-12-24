import { useState } from 'react'
import { formatStart, isDrawable, otherDayNotice, shortDataNotice, type ChartData, type SeriesView } from '../chartModel.ts'
import { changeColor, formatChange } from '../format.ts'
import { formatDate, formatDateTime, formatDay, parseKstDate } from '../kst.ts'
import type { StockPricePeriod } from '../api/stockPricesApi.ts'
import { PERIODS, type ComparedStock } from '../types.ts'
import { ChartDateInput } from './ChartDateInput.tsx'
import { LineNo, RetryButton } from './parts.tsx'
import { ChartMessage, ReturnChart } from './ReturnChart.tsx'
import styles from '../StocksPage.module.css'

// 차트 자리에 무엇을 보여줄지. noQuotes는 관심 종목 전체에 시세가 없어 차트를 볼 수 없는 것이다.
export type ChartStatus = 'unselected' | 'loading' | 'error' | 'noQuotes' | 'ready'

const NO_QUOTES = '아직 수집되지 않는 종목이라 보여줄 시세가 없습니다.'
const OTHER_DATE = ' 다른 날짜를 골라 보세요.'

interface Props {
  status: ChartStatus
  period: StockPricePeriod
  onPeriod: (period: StockPricePeriod) => void
  baseDate: string | null // 고른 기준일. 현재 기준이면 null
  onBaseDate: (date: string | null) => void
  chart: ChartData | null
  stocks: ComparedStock[]
  // 새 조건의 응답을 기다리며 이전 차트를 보여주는 중
  stale: boolean
  // 카드 쪽에서 이미 오류를 알렸으면 여기서는 alert로 알리지 않는다.
  quietError: boolean
  retrying: boolean
  onRetry: () => void
}

const viewOf = (s: ComparedStock): SeriesView | null => (typeof s.series === 'string' ? null : s.series)

function LegendTail({ stock, period, past }: { stock: ComparedStock; period: StockPricePeriod; past: boolean }) {
  const s = viewOf(stock)
  if (s?.change != null) {
    return (
      <>
        <span className="cs-num" style={{ color: changeColor(s.change), fontWeight: 500 }}>
          {formatChange(s.change)}
        </span>
        {s.partial && <span className="cs-num">· {formatStart(s.firstAt!, period)}부터</span>}
      </>
    )
  }
  if (s?.firstAt) return <span>· 자료 부족</span>
  // 과거 자료는 최근 시세가 없어도 있을 수 있으므로 받기 전에는 없다고 하지 않는다.
  if (stock.quote === 'none' && (s || !past)) return <span>· 수집된 시세 없음</span>
  return s && <span>· 이 기간에 자료 없음</span>
}

function chartRange({ period, times }: ChartData): string {
  if (period === '1d') return formatDay(times[0])
  return `${formatDate(times[0])} ~ ${formatDateTime(times[times.length - 1])}`
}

export function ChartSection({ status, period, onPeriod, baseDate, onBaseDate, chart, stocks, stale, quietError, retrying, onRetry }: Props) {
  const views = stocks.map(viewOf).filter((s) => s !== null)
  const drawable = chart !== null && views.some(isDrawable)
  // 이전 차트를 보여주는 동안에는 글자도 그 차트의 기간을 따른다.
  const shownPeriod = drawable ? chart.period : period
  const shownDate = drawable ? chart.baseDate : baseDate
  const baseText = shownDate === null ? null : `기준일 ${formatDay(parseKstDate(shownDate))}`
  const notice = drawable ? shortDataNotice(views, shownPeriod) : null
  // 지점이 하나뿐이라 차트를 못 그려도 다른 날의 자료임을 알린다.
  const dayNotice = chart && (drawable || !stale) ? otherDayNotice(chart) : null

  // 기준일을 바꾼 결과를 화면 낭독기에 알린다. 기준일을 한 번도 바꾸지 않았으면 알리지 않는다.
  const [dateUsed, setDateUsed] = useState(false)
  if (baseDate !== null && !dateUsed) setDateUsed(true)
  let announcement = ''
  if (dateUsed && drawable && !stale) {
    if (baseText === null) announcement = '현재 기준 차트입니다.'
    else announcement = dayNotice ? `${baseText}. ${dayNotice}` : `${baseText} 차트입니다.`
  }

  let body
  if (drawable) {
    body = <ReturnChart chart={chart} stocks={stocks} />
  } else if (status === 'noQuotes') {
    body = <ChartMessage>{NO_QUOTES}</ChartMessage>
  } else if (status === 'unselected') {
    body = <ChartMessage>위에서 관심 주식을 체크하세요</ChartMessage>
  } else if (status === 'error') {
    body = (
      <ChartMessage role={quietError ? undefined : 'alert'}>
        <span>차트를 불러오지 못했습니다.</span>
        <RetryButton retrying={retrying} onRetry={onRetry} />
      </ChartMessage>
    )
  } else if (status === 'loading' || stale || chart === null) {
    body = <ChartMessage role="status">차트를 불러오는 중입니다.</ChartMessage>
  } else if (views.every((s) => !s.firstAt)) {
    const none = stocks.every((s) => s.quote === 'none')
    const text = none ? NO_QUOTES : `이 기간에 수집된 자료가 없습니다.${period === '1d' ? OTHER_DATE : ''}`
    body = <ChartMessage>{text}</ChartMessage>
    if (baseDate !== null) announcement = text
  } else {
    const text = `차트를 그릴 자료가 부족합니다.${period === '1d' ? OTHER_DATE : ' 더 짧은 기간을 골라 보세요.'}`
    body = <ChartMessage>{text}</ChartMessage>
    if (baseDate !== null) announcement = dayNotice ? `${dayNotice} ${text}` : text
  }

  return (
    <section aria-labelledby="chart-h" className={styles.chartCard}>
      <div className={styles.sectionHead}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <h2 id="chart-h" className="cs-h2">
            수익률 비교
          </h2>
          <span className={`cs-muted cs-num ${styles.small}`}>
            {baseText && `${baseText} · `}
            {shownPeriod === '1d' ? '첫 수집 가격 대비' : '기간의 첫 수집 가격 대비'}
            {drawable && ` · ${chartRange(chart)}`}
          </span>
        </div>
        <div role="group" aria-label="기간" className={styles.segment}>
          {PERIODS.map((p) => (
            <button
              key={p.id}
              type="button"
              aria-pressed={p.id === period}
              className={`${styles.segmentButton} ${p.id === period ? styles.segmentOn : ''}`}
              onClick={() => onPeriod(p.id)}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>
      <ChartDateInput baseDate={baseDate} onChange={onBaseDate} />
      <p role="status" className="cs-sr-only">
        {announcement}
      </p>
      <div className={`${styles.chartBody} ${stale && drawable ? styles.stale : ''}`} aria-busy={stale}>
        <div className={styles.legend}>
          {stocks.map((s) => (
            <span key={s.code} className={styles.legendItem}>
              <LineNo no={s.no} color={s.color} />
              <span>{s.name}</span>{' '}
              {/* 그릴 수 없던 이전 자료의 상태를 새 조건의 것처럼 보이지 않는다. */}
              {(drawable || !stale) && <LegendTail stock={s} period={shownPeriod} past={shownDate !== null} />}
            </span>
          ))}
        </div>
        {dayNotice && <div className="cs-notice cs-num">{dayNotice}</div>}
        {notice && <p className={`cs-muted cs-num ${styles.small}`}>{notice}</p>}
        {body}
      </div>
    </section>
  )
}
