import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Icon } from '../../shared/components/Icon.tsx'
import { ROUTES } from '../../shared/constants/routes.ts'
import { isPriceCode, type StockPricePeriod } from './api/stockPricesApi.ts'
import { watchlistApi, watchlistKeys } from './api/watchlistApi.ts'
import { buildChart } from './chartModel.ts'
import { ChartSection, type ChartStatus } from './components/ChartSection.tsx'
import { RetryButton } from './components/parts.tsx'
import { QuoteTime } from './components/QuoteTime.tsx'
import { SelectedTable } from './components/SelectedTable.tsx'
import { StockCard } from './components/StockCard.tsx'
import { hasStatus, useLatestPrices, usePriceHistory } from './hooks/useStockPrices.ts'
import { formatDateTime, toKst } from './kst.ts'
import { DEFAULT_PERIOD, LINE_COLORS, MAX_COMPARE, type ComparedStock, type Quote, type SeriesState } from './types.ts'
import styles from './StocksPage.module.css'

// 비교할 종목과 고른 방법. fallback은 최근 시세를 받지 못해 목록의 처음 두 종목을 고른 것이다.
interface Selection {
  codes: string[]
  by: 'fallback' | 'auto' | 'user'
}

// 주식 화면. 관심 주식을 체크하면 차트에서 수익률을 겹쳐 비교한다.
export default function StocksPage() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [selection, setSelection] = useState<Selection | null>(null)
  const [period, setPeriod] = useState<StockPricePeriod>(DEFAULT_PERIOD)
  const [limitHit, setLimitHit] = useState(false)
  const [retrying, setRetrying] = useState(false)
  // 관심 종목이 아닌 코드(404)를 조회해 목록을 이미 한 번 다시 불러왔는지
  const [recovered, setRecovered] = useState(false)
  const recoveryRunning = useRef(false)

  const watchlist = useQuery({
    queryKey: watchlistKeys.list,
    queryFn: watchlistApi.list,
    // 로그인이 만료된 것이면 다시 불러도 같으므로 바로 안내한다.
    retry: (count, error) => !hasStatus(error, 401) && count < 1,
  })
  const latest = useLatestPrices()
  const stocks = useMemo(() => watchlist.data ?? [], [watchlist.data])
  const quotes = useMemo(() => new Map(latest.data?.items.map((q) => [q.code, q])), [latest.data])

  // 받은 값이 없는 조회는 다시 부르는 동안 error가 지워진다. 안내가 깜박이지 않게 실패 횟수도 본다.
  const latestFailed = !latest.data && (latest.isError || latest.errorUpdateCount > 0)

  // 처음 한 번만 자동으로 고른다: 시세가 있는 처음 두 종목. 사용자가 체크했으면 바꾸지 않는다.
  if (stocks.length > 0 && (selection === null || selection.by === 'fallback')) {
    if (latest.data) {
      const priced = stocks.filter((s) => quotes.get(s.code)?.price != null)
      setSelection({ codes: priced.slice(0, 2).map((s) => s.code), by: 'auto' })
    } else if (latestFailed && selection === null) {
      setSelection({ codes: stocks.slice(0, 2).map((s) => s.code), by: 'fallback' })
    }
  }

  const checked = (selection?.codes ?? []).filter((code) => stocks.some((s) => s.code === code))
  const requested = checked.filter(isPriceCode)
  const latestExpired = hasStatus(latest.error, 401)
  const historyEnabled = requested.length > 0 && !latestExpired
  const history = usePriceHistory(requested, period, historyEnabled)

  const expired = latestExpired || hasStatus(history.error, 401) || hasStatus(watchlist.error, 401)
  const hasHistory = history.data !== undefined && !history.isPlaceholderData
  const notFound = hasStatus(history.error, 404)
  const recovering = notFound && !recovered
  const historyFailed = historyEnabled && !hasHistory && !recovering && (history.isError || history.errorUpdateCount > 0)
  const latestRefreshFailed = latest.data !== undefined && latest.isError
  const historyRefreshFailed = hasHistory && history.isError && !recovering

  const { refetch: refetchWatchlist } = watchlist
  const { refetch: refetchLatest } = latest
  useEffect(() => {
    if (!recovering || recoveryRunning.current) return
    recoveryRunning.current = true
    void Promise.all([refetchWatchlist(), refetchLatest()]).then(([list]) => {
      recoveryRunning.current = false
      // 다른 탭에서 지운 종목을 선택에서 뺀다. 빠진 종목이 없으면 차트 오류로 보여준다.
      const codes = list.data?.map((s) => s.code) ?? []
      setSelection((prev) => prev && { ...prev, codes: prev.codes.filter((c) => codes.includes(c)) })
      setRecovered(true)
    })
  }, [recovering, refetchWatchlist, refetchLatest])
  if (recovered && hasHistory && !history.isError) setRecovered(false)

  const toggle = (code: string) => {
    if (checked.includes(code)) {
      setSelection({ codes: checked.filter((c) => c !== code), by: 'user' })
      setLimitHit(false)
    } else if (checked.length >= MAX_COMPARE) {
      setLimitHit(true)
    } else {
      setSelection({ codes: [...checked, code], by: 'user' })
      setLimitHit(false)
    }
  }

  // 실패한 조회를 모두 다시 부른다.
  const retry = async () => {
    setRetrying(true)
    await Promise.all([
      latestFailed || latestRefreshFailed ? latest.refetch() : null,
      historyFailed || historyRefreshFailed ? history.refetch() : null,
    ])
    setRetrying(false)
  }

  const login = () => {
    queryClient.clear()
    navigate(ROUTES.login, { replace: true })
  }

  const quoteOf = (code: string): Quote => {
    if (!latest.data) return latestFailed ? 'error' : 'loading'
    const quote = quotes.get(code)
    return quote && quote.price !== null ? quote : 'none'
  }

  // 로그인이 만료되면 조회는 멈추지만 이미 받은 차트는 유지한다. 새 응답이 올 수 없으므로 다른 기간의 차트는 남기지 않는다.
  const canDraw = requested.length > 0 && !historyFailed && (!expired || history.data?.period === period)
  const chart = canDraw && history.data ? buildChart(history.data, checked) : null
  const seriesOf = (code: string): SeriesState => {
    const series = chart?.series.get(code)
    if (series) return series
    return historyFailed || expired || !isPriceCode(code) ? 'error' : 'loading'
  }
  const compared: ComparedStock[] = checked.map((code, i) => ({
    code,
    name: stocks.find((s) => s.code === code)!.name,
    color: LINE_COLORS[i],
    no: i + 1,
    quote: quoteOf(code),
    series: seriesOf(code),
  }))

  const undecided = watchlist.isPending || (stocks.length > 0 && selection === null)
  let chartStatus: ChartStatus = 'ready'
  if (expired && !hasHistory) chartStatus = 'expired'
  else if (latest.data && stocks.length > 0 && stocks.every((s) => quoteOf(s.code) === 'none')) chartStatus = 'noQuotes'
  else if (undecided) chartStatus = 'loading'
  else if (checked.length === 0) chartStatus = 'unselected'
  else if (requested.length === 0) chartStatus = 'noQuotes'
  else if (historyFailed) chartStatus = 'error'
  else if (!history.data) chartStatus = 'loading'
  const stale = historyEnabled && !expired && history.isPlaceholderData && !historyFailed

  // 갱신에 실패해 그대로 보여주는 값의 기준 시각
  const keptTime = latestRefreshFailed ? latest.data?.as_of : historyRefreshFailed ? history.data?.times.at(-1) : null

  return (
    <main className="cs-main">
      <div className={styles.head}>
        <div className="cs-page-head">
          <h1>주식</h1>
          <p>관심 주식을 체크하면 아래 차트에서 수익률을 겹쳐 비교합니다. 최대 {MAX_COMPARE}개까지 고를 수 있습니다.</p>
        </div>
        {latest.data && stocks.length > 0 && <QuoteTime latest={latest.data} />}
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

        {expired ? (
          <div className={`cs-notice is-error ${styles.notice}`} role="alert">
            <span>로그인이 만료되었습니다. 다시 로그인해 주세요.</span>
            <button type="button" className="cs-btn is-sm is-dark" onClick={login}>
              다시 로그인
            </button>
          </div>
        ) : latestFailed ? (
          <div className={`cs-notice is-error ${styles.notice}`} role="alert">
            <span>시세를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</span>
            <RetryButton retrying={retrying} onRetry={retry} />
          </div>
        ) : latestRefreshFailed || historyRefreshFailed ? (
          <div className={`cs-notice is-error ${styles.notice}`} role="status">
            <span>
              새 시세를 불러오지 못했습니다.
              {keptTime && ` ${formatDateTime(toKst(keptTime))} 기준 값을 보여줍니다.`}
            </span>
            <RetryButton retrying={retrying} onRetry={retry} />
          </div>
        ) : null}

        {watchlist.isPending && <p className="cs-muted">관심 주식을 불러오는 중입니다.</p>}
        {watchlist.isError && !watchlist.data && !expired && (
          <div className={`cs-notice is-error ${styles.notice}`} role="alert">
            <span>관심 주식을 불러오지 못했습니다. {watchlist.error.message}</span>
            <RetryButton retrying={watchlist.isFetching} onRetry={() => void watchlist.refetch()} />
          </div>
        )}
        {watchlist.data?.length === 0 && <p className="cs-muted">관심 주식이 없습니다.</p>}

        <div className={styles.grid}>
          {stocks.map((stock) => {
            const line = compared.find((s) => s.code === stock.code) ?? null
            return (
              <StockCard
                key={stock.code}
                stock={stock}
                quote={quoteOf(stock.code)}
                asOf={latest.data?.as_of ?? null}
                line={line}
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

      <ChartSection
        status={chartStatus}
        period={period}
        onPeriod={setPeriod}
        chart={chart}
        stocks={compared}
        stale={stale}
        quietError={latestFailed}
        retrying={retrying}
        onRetry={retry}
      />

      <section aria-labelledby="tbl-h" className={styles.section} style={{ gap: 12 }}>
        <h2 id="tbl-h" className="cs-h2">
          선택한 종목
        </h2>
        <SelectedTable stocks={compared} stale={stale && chart !== null} />
      </section>
    </main>
  )
}
