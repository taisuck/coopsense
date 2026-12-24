import type { ReactNode } from 'react'
import { changeColor, formatChange, formatPrice } from '../format.ts'
import { formatDate } from '../kst.ts'
import type { ComparedStock, Quote, SeriesState } from '../types.ts'
import { LineNo, LoadingBar, NoValue } from './parts.tsx'
import styles from '../StocksPage.module.css'

function currentPrice(quote: Quote): ReactNode {
  if (quote === 'loading') return <LoadingBar width={70} />
  if (quote === 'none') return <span className={styles.none}>수집된 시세 없음</span>
  if (quote === 'error' || quote.price === null) return <NoValue />
  return formatPrice(quote.price)
}

// 차트의 선 끝과 같은 가격. 마지막 수집 가격이라 공식 종가와 다를 수 있다.
function lastPrice(series: SeriesState): ReactNode {
  if (series === 'loading') return <LoadingBar width={70} />
  if (series === 'error') return <NoValue />
  if (series.firstAt === null) return <span className={styles.none}>자료 없음</span>
  return series.last === null ? <NoValue /> : formatPrice(series.last)
}

// 기간 등락, 최고, 최저, 자료 시작. 최고와 최저는 서버가 기간 전체로 계산한 값이다.
function periodCells({ series: s }: ComparedStock): ReactNode[] {
  if (s === 'loading') return [56, 70, 70, 48].map((width) => <LoadingBar key={width} width={width} />)
  if (s === 'error') return [null, null, null, null]
  return [
    s.change !== null && <span style={{ color: changeColor(s.change), fontWeight: 500 }}>{formatChange(s.change)}</span>,
    s.high !== null && formatPrice(s.high),
    s.low !== null && formatPrice(s.low),
    s.firstAt && formatDate(s.firstAt),
  ]
}

const PERIOD_COLUMNS = ['기간 등락', '기간 최고', '기간 최저', '자료 시작']

// 비교 중인 종목의 현재가와 기간 등락, 최고, 최저. stale이면 이전 기간의 값이라 흐리게 보여준다.
// past(과거 기준일의 자료)이면 현재가 대신 기간 마지막 가격을 보여준다.
export function SelectedTable({ stocks, stale, past }: { stocks: ComparedStock[]; stale: boolean; past: boolean }) {
  return (
    // relative: 표 안의 cs-sr-only(absolute)가 스크롤 영역 밖으로 나가 페이지 폭을 늘리지 않게 한다.
    <div className="cs-table-wrap" style={{ position: 'relative' }}>
      <table className="cs-table" style={{ minWidth: 660 }} aria-busy={stale}>
        <thead>
          <tr>
            <th scope="col">종목</th>
            <th scope="col" className="is-right">
              {past ? '기간 마지막 가격' : '현재가'}
            </th>
            {PERIOD_COLUMNS.map((name) => (
              <th key={name} scope="col" className="is-right">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {stocks.length === 0 && (
            <tr>
              <td colSpan={6} className="cs-muted">
                선택한 종목이 없습니다.
              </td>
            </tr>
          )}
          {stocks.map((s) => (
            <tr key={s.code}>
              <td className={styles.cell}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontWeight: 500 }}>
                  <LineNo no={s.no} color={s.color} />
                  {s.name}
                </span>{' '}
                <span className={`cs-mono ${styles.code}`}>{s.code}</span>
              </td>
              <td className={`is-right cs-num ${styles.cell} ${past && stale ? styles.stale : ''}`}>{past ? lastPrice(s.series) : currentPrice(s.quote)}</td>
              {periodCells(s).map((cell, i) => (
                <td key={PERIOD_COLUMNS[i]} className={`is-right cs-num ${styles.cell} ${stale ? styles.stale : ''}`}>
                  {cell || <NoValue />}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
