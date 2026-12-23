import type { Stock } from '../api/watchlistApi.ts'
import { changeBackground, changeColor, formatChange, formatPrice } from '../format.ts'
import { formatDateTime, toKst } from '../kst.ts'
import type { Quote } from '../types.ts'
import { LineNo, LoadingBar, NoValue } from './parts.tsx'
import styles from '../StocksPage.module.css'

const OLD_MS = 5 * 60_000

interface Props {
  stock: Stock
  quote: Quote
  // 화면의 기준 시각. 이보다 5분 넘게 오래된 값에는 수집 시각을 덧붙인다.
  asOf: string | null
  // 비교 중이면 그 선의 번호와 색, 아니면 null
  line: { no: number; color: string } | null
  onToggle: () => void
}

function QuoteBody({ quote, asOf }: Pick<Props, 'quote' | 'asOf'>) {
  if (quote === 'loading') {
    return (
      <>
        <span className={styles.price}>
          <LoadingBar width={96} height={16} />
        </span>
        <span className={styles.dayChange}>
          <LoadingBar width={62} />
        </span>
      </>
    )
  }
  if (quote === 'none') return <span className={styles.none}>수집된 시세 없음</span>
  if (quote === 'error' || quote.price === null) {
    return (
      <span className={styles.price}>
        <NoValue />
      </span>
    )
  }
  const change = quote.change_rate === null ? null : quote.change_rate / 100
  const collected = quote.collected_at === null ? null : toKst(quote.collected_at)
  const old = collected !== null && asOf !== null && toKst(asOf).ms - collected.ms > OLD_MS
  return (
    <>
      <span className={`cs-num ${styles.price}`}>{formatPrice(quote.price)}</span>
      {change !== null && (
        <span className={`cs-num ${styles.dayChange}`} style={{ color: changeColor(change), background: changeBackground(change) }}>
          <span className="cs-sr-only">전일 대비</span> {formatChange(change)}
        </span>
      )}
      {old && <span className={`cs-num ${styles.code}`}>{formatDateTime(collected)} 기준</span>}
    </>
  )
}

// 관심 주식 카드. 체크하면 아래 차트에서 비교한다.
export function StockCard({ stock, quote, asOf, line, onToggle }: Props) {
  return (
    <label className={styles.card} style={{ borderColor: line?.color ?? '#ececec', background: line ? '#ffffff' : '#fafafa' }}>
      <input type="checkbox" checked={line !== null} onChange={onToggle} className={styles.check} style={{ accentColor: line?.color ?? '#181818' }} />
      <span className={styles.cardBody}>
        <span className={styles.cardTitle}>
          <span className={styles.cardName}>{stock.name}</span>
          <span className={`cs-mono ${styles.code}`}>{stock.code}</span>
        </span>
        <QuoteBody quote={quote} asOf={asOf} />
      </span>
      {line && <LineNo no={line.no} color={line.color} />}
    </label>
  )
}
