import type { LatestStockPrices } from '../api/stockPricesApi.ts'
import { formatDateTime, toKst } from '../kst.ts'
import styles from '../StocksPage.module.css'

const DELAY_TEXT = '5분 넘게 새 시세가 수집되지 않았습니다.'

// 최근 시세의 기준 시각. 과거 차트를 보는 중(past)이면 차트가 아니라 현재 시세의 시각임을 밝힌다.
// 수집 지연인지는 서버가 준 delayed로만 판단한다.
export function QuoteTime({ latest, past }: { latest: LatestStockPrices; past: boolean }) {
  if (latest.as_of === null) return <span className="cs-badge">수집된 시세 없음</span>
  const asOf = `${past ? '현재 시세 ' : ''}${formatDateTime(toKst(latest.as_of))} 기준`
  if (!latest.delayed) return <span className="cs-badge cs-num">{asOf}</span>
  return (
    <span className="cs-badge cs-num" title={DELAY_TEXT}>
      <span aria-hidden="true" className={styles.delayDot} />
      수집 지연 · {asOf}
      <span className="cs-sr-only">. {DELAY_TEXT}</span>
    </span>
  )
}
