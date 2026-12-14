import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { Icon } from '../../shared/components/Icon.tsx'
import { watchlistApi, watchlistKeys } from './api/watchlistApi.ts'
import { ReturnChart } from './components/ReturnChart.tsx'
import { SelectedTable } from './components/SelectedTable.tsx'
import { StockCard } from './components/StockCard.tsx'
import { formatChange, changeColor } from './format.ts'
import { sampleSeries } from './sampleSeries.ts'
import { LINE_COLORS, MAX_COMPARE, PERIODS, type ComparedStock, type PeriodId } from './types.ts'
import styles from './StocksPage.module.css'

// 주식 화면. 관심 주식을 체크하면 차트에서 수익률을 겹쳐 비교한다.
export default function StocksPage() {
  const { data: watchlist, isPending, isError, error } = useQuery({ queryKey: watchlistKeys.list, queryFn: watchlistApi.list })
  // null이면 아직 고르지 않은 것: 처음 두 종목을 비교한다.
  const [picked, setPicked] = useState<string[] | null>(null)
  const [period, setPeriod] = useState<PeriodId>('1m')
  const [limitHit, setLimitHit] = useState(false)

  const stocks = useMemo(() => watchlist ?? [], [watchlist])
  const series = useMemo(() => new Map(stocks.map((s) => [s.code, sampleSeries(s.code)])), [stocks])
  const checked = (picked ?? stocks.slice(0, 2).map((s) => s.code)).filter((code) => series.has(code))

  const toggle = (code: string) => {
    if (checked.includes(code)) {
      setPicked(checked.filter((c) => c !== code))
      setLimitHit(false)
    } else if (checked.length >= MAX_COMPARE) {
      setLimitHit(true)
    } else {
      setPicked([...checked, code])
      setLimitHit(false)
    }
  }

  const periodInfo = PERIODS.find((p) => p.id === period) ?? PERIODS[1]
  const compared: ComparedStock[] = checked.map((code, i) => {
    const stock = stocks.find((s) => s.code === code)!
    const prices = series.get(code)!.slice(-periodInfo.days)
    return { ...stock, color: LINE_COLORS[i], prices, returns: prices.map((p) => p / prices[0] - 1) }
  })

  return (
    <main className="cs-main">
      <div className={styles.head}>
        <div className="cs-page-head">
          <h1>주식</h1>
          <p>관심 주식을 체크하면 아래 차트에서 수익률을 겹쳐 비교합니다. 최대 {MAX_COMPARE}개까지 고를 수 있습니다.</p>
        </div>
        <span className="cs-badge">예시 데이터 · 실제 시세 아님</span>
      </div>

      <section aria-labelledby="watch-h" className={styles.section}>
        <div className={styles.sectionHead}>
          <h2 id="watch-h" className="cs-h2">
            관심 주식{' '}
            <span style={{ color: '#3b3b3b', fontWeight: 400 }}>
              · {checked.length}/{MAX_COMPARE} 선택
            </span>
          </h2>
          {/* 종목 추가 화면은 디자인에 아직 없어 버튼만 둔다. */}
          <button type="button" className="cs-btn is-sm" disabled title="준비 중">
            <Icon name="plus" size={16} />
            종목 추가
          </button>
        </div>

        {isPending && <p className="cs-muted">관심 주식을 불러오는 중입니다.</p>}
        {isError && (
          <div className="cs-notice is-error" role="alert">
            관심 주식을 불러오지 못했습니다. {error.message}
          </div>
        )}
        {!isPending && !isError && stocks.length === 0 && <p className="cs-muted">관심 주식이 없습니다.</p>}

        <div className={styles.grid}>
          {stocks.map((stock) => {
            const s = series.get(stock.code)!
            const index = checked.indexOf(stock.code)
            return (
              <StockCard
                key={stock.code}
                stock={stock}
                price={s[s.length - 1]}
                dayChange={s[s.length - 1] / s[s.length - 2] - 1}
                color={index >= 0 ? LINE_COLORS[index] : null}
                onToggle={() => toggle(stock.code)}
              />
            )
          })}
        </div>
        {limitHit && (
          <p role="status" className={styles.limit}>
            비교는 최대 {MAX_COMPARE}개까지입니다. 다른 종목의 체크를 먼저 해제하세요.
          </p>
        )}
      </section>

      <section aria-labelledby="chart-h" className={styles.chartCard}>
        <div className={styles.sectionHead}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <h2 id="chart-h" className="cs-h2">
              수익률 비교
            </h2>
            <span className="cs-muted" style={{ fontSize: 13 }}>
              기간 시작일 대비 등락률
            </span>
          </div>
          <div role="group" aria-label="기간" className={styles.segment}>
            {PERIODS.map((p) => (
              <button
                key={p.id}
                type="button"
                aria-pressed={p.id === period}
                className={`${styles.segmentButton} ${p.id === period ? styles.segmentOn : ''}`}
                onClick={() => setPeriod(p.id)}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
        <div className={styles.legend}>
          {compared.map((s) => {
            const change = s.returns[s.returns.length - 1]
            return (
              <span key={s.code} className={styles.legendItem}>
                <span className={styles.swatch} style={{ background: s.color }} />
                {s.name}{' '}
                <span className="cs-num" style={{ color: changeColor(change), fontWeight: 500 }}>
                  {formatChange(change)}
                </span>
              </span>
            )
          })}
        </div>
        <ReturnChart stocks={compared} startLabel={`${periodInfo.label} 전`} />
      </section>

      <section aria-labelledby="tbl-h" className={styles.section} style={{ gap: 12 }}>
        <h2 id="tbl-h" className="cs-h2">
          선택한 종목
        </h2>
        <SelectedTable stocks={compared} />
      </section>
    </main>
  )
}
