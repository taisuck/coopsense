import type { ComparedStock } from '../types.ts'
import { formatAxis } from '../format.ts'
import styles from '../StocksPage.module.css'

const W = 800
const H = 280

// 선택한 종목의 기간 수익률을 겹친 꺾은선 차트
export function ReturnChart({ stocks, startLabel }: { stocks: ComparedStock[]; startLabel: string }) {
  let lo = 0
  let hi = 0
  for (const s of stocks) {
    for (const v of s.returns) {
      lo = Math.min(lo, v)
      hi = Math.max(hi, v)
    }
  }
  const pad = Math.max((hi - lo) * 0.08, 0.005)
  lo -= pad
  hi += pad
  const y = (v: number) => (H - ((v - lo) / (hi - lo)) * H).toFixed(1)
  const none = stocks.length === 0

  return (
    <>
      <div className={styles.chartRow}>
        <div aria-hidden="true" className={`cs-num ${styles.yAxis}`}>
          <span>{none ? '' : formatAxis(hi)}</span>
          <span>{none ? '' : formatAxis((hi + lo) / 2)}</span>
          <span>{none ? '' : formatAxis(lo)}</span>
        </div>
        <div className={styles.plot}>
          <svg role="img" aria-label="선택한 종목의 기간 수익률 꺾은선 차트" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className={styles.svg}>
            {[0, H / 2, H].map((ly) => (
              <line key={ly} x1="0" y1={ly} x2={W} y2={ly} stroke="#ececec" strokeWidth="1" vectorEffect="non-scaling-stroke" />
            ))}
            {!none && <line x1="0" y1={y(0)} x2={W} y2={y(0)} stroke="#8c8c8c" strokeWidth="1" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />}
            {stocks.map((s) => (
              <polyline
                key={s.code}
                points={s.returns.map((v, i) => `${((i / Math.max(s.returns.length - 1, 1)) * W).toFixed(1)},${y(v)}`).join(' ')}
                fill="none"
                stroke={s.color}
                strokeWidth="2.5"
                strokeLinejoin="round"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </svg>
          {none && <div className={styles.chartEmpty}>위에서 관심 주식을 체크하세요</div>}
        </div>
      </div>
      <div aria-hidden="true" className={styles.xAxis}>
        <span>{startLabel}</span>
        <span>오늘</span>
      </div>
    </>
  )
}
