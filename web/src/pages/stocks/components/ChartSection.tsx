import { formatStart, isDrawable, shortDataNotice, type ChartData, type SeriesView } from '../chartModel.ts'
import { changeColor, formatChange } from '../format.ts'
import { formatDate, formatDateTime, formatDay } from '../kst.ts'
import type { StockPricePeriod } from '../api/stockPricesApi.ts'
import { PERIODS, type ComparedStock } from '../types.ts'
import { LineNo, RetryButton } from './parts.tsx'
import { ChartMessage, ReturnChart } from './ReturnChart.tsx'
import styles from '../StocksPage.module.css'

// 차트 자리에 무엇을 보여줄지. noQuotes는 관심 종목 전체에 시세가 없는 것이다.
export type ChartStatus = 'unselected' | 'loading' | 'error' | 'expired' | 'noQuotes' | 'ready'

const NO_QUOTES = '아직 수집되지 않는 종목이라 보여줄 시세가 없습니다.'

interface Props {
  status: ChartStatus
  period: StockPricePeriod
  onPeriod: (period: StockPricePeriod) => void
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

function LegendTail({ stock, period }: { stock: ComparedStock; period: StockPricePeriod }) {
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
  if (stock.quote === 'none') return <span>· 수집된 시세 없음</span>
  return s && <span>· 이 기간에 자료 없음</span>
}

function chartRange({ period, times }: ChartData): string {
  if (period === '1d') return formatDay(times[0])
  return `${formatDate(times[0])} ~ ${formatDateTime(times[times.length - 1])}`
}

export function ChartSection({ status, period, onPeriod, chart, stocks, stale, quietError, retrying, onRetry }: Props) {
  const views = stocks.map(viewOf).filter((s) => s !== null)
  const drawable = chart !== null && views.some(isDrawable)
  // 이전 차트를 보여주는 동안에는 글자도 그 차트의 기간을 따른다.
  const shownPeriod = chart?.period ?? period
  const notice = drawable ? shortDataNotice(views, shownPeriod) : null

  let body
  if (drawable) {
    body = <ReturnChart chart={chart} stocks={stocks} />
  } else if (status === 'noQuotes') {
    body = <ChartMessage>{NO_QUOTES}</ChartMessage>
  } else if (status === 'unselected') {
    body = <ChartMessage>위에서 관심 주식을 체크하세요</ChartMessage>
  } else if (status === 'expired') {
    body = <ChartMessage>차트를 불러오지 못했습니다.</ChartMessage>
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
    body = <ChartMessage>{none ? NO_QUOTES : '이 기간에 수집된 자료가 없습니다.'}</ChartMessage>
  } else {
    body = <ChartMessage>차트를 그릴 자료가 부족합니다.{period !== '1d' && ' 더 짧은 기간을 골라 보세요.'}</ChartMessage>
  }

  return (
    <section aria-labelledby="chart-h" className={styles.chartCard}>
      <div className={styles.sectionHead}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <h2 id="chart-h" className="cs-h2">
            수익률 비교
          </h2>
          <span className={`cs-muted cs-num ${styles.small}`}>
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
      <div className={`${styles.chartBody} ${stale && drawable ? styles.stale : ''}`} aria-busy={stale}>
        <div className={styles.legend}>
          {stocks.map((s) => (
            <span key={s.code} className={styles.legendItem}>
              <LineNo no={s.no} color={s.color} />
              <span>{s.name}</span> <LegendTail stock={s} period={shownPeriod} />
            </span>
          ))}
        </div>
        {notice && <p className={`cs-muted cs-num ${styles.small}`}>{notice}</p>}
        {body}
      </div>
    </section>
  )
}
