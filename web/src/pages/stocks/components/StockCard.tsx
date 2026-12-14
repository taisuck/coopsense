import type { Stock } from '../api/watchlistApi.ts'
import { changeColor, formatChange, formatPrice } from '../format.ts'
import styles from '../StocksPage.module.css'

interface Props {
  stock: Stock
  price: number
  dayChange: number
  // 비교 중이면 그 선의 색, 아니면 null
  color: string | null
  onToggle: () => void
}

// 관심 주식 카드. 체크하면 아래 차트에서 비교한다.
export function StockCard({ stock, price, dayChange, color, onToggle }: Props) {
  const checked = color !== null
  return (
    <label className={styles.card} style={{ borderColor: color ?? '#ececec', background: checked ? '#ffffff' : '#fafafa' }}>
      <input type="checkbox" checked={checked} onChange={onToggle} className={styles.check} style={{ accentColor: color ?? '#181818' }} />
      <span className={styles.cardBody}>
        <span className={styles.cardTitle}>
          <span className={styles.cardName}>{stock.name}</span>
          <span className={`cs-mono ${styles.code}`}>{stock.code}</span>
        </span>
        <span className={`cs-num ${styles.price}`}>{formatPrice(price)}</span>
        <span
          className={`cs-num ${styles.dayChange}`}
          style={{ color: changeColor(dayChange), background: dayChange >= 0 ? '#fde9e9' : '#e7eefc' }}
        >
          {formatChange(dayChange)}
        </span>
      </span>
    </label>
  )
}
