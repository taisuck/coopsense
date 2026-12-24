import { useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../../shared/components/Icon.tsx'
import { isPriceCode, type StockPricePeriod } from './api/stockPricesApi.ts'
import { watchlistApi, watchlistKeys, type Stock } from './api/watchlistApi.ts'
import { buildChart } from './chartModel.ts'
import { ChartSection, type ChartStatus } from './components/ChartSection.tsx'
import { AddStockModal } from './components/AddStockModal.tsx'
import { RetryButton } from './components/parts.tsx'
import { QuoteTime } from './components/QuoteTime.tsx'
import { SelectedTable } from './components/SelectedTable.tsx'
import { StockCard } from './components/StockCard.tsx'
import { WatchlistNotice } from './components/WatchlistNotice.tsx'
import { hasStatus, useLatestPrices, usePriceHistory } from './hooks/useStockPrices.ts'
import { useWatchlistEdit } from './hooks/useWatchlistEdit.ts'
import { formatDateTime, toKst } from './kst.ts'
import { DEFAULT_PERIOD, LINE_COLORS, MAX_COMPARE, type ComparedStock, type Quote, type SeriesState } from './types.ts'
import styles from './StocksPage.module.css'

// 비교할 종목과 고른 방법. fallback은 최근 시세를 받지 못해 목록의 처음 두 종목을 고른 것이다.
interface Selection {
  codes: string[]
  by: 'fallback' | 'auto' | 'user'
}

// 주식 화면. 로그인이 만료되면 AppLayout이 로그인 화면으로 보내므로 401을 따로 안내하지 않는다.
// 관심 주식을 체크하면 차트에서 수익률을 겹쳐 비교한다.
export default function StocksPage() {
  const [selection, setSelection] = useState<Selection | null>(null)
  const [period, setPeriod] = useState<StockPricePeriod>(DEFAULT_PERIOD)
  // 차트의 기준일(YYYY-MM-DD). null이면 현재 기준이고, 오늘을 골라도 null이다.
  const [baseDate, setBaseDate] = useState<string | null>(null)
  const [limitHit, setLimitHit] = useState(false)
  const [retrying, setRetrying] = useState(false)
  // 화면에 들어올 때 관심 목록이 비어 있었는지와, 이 화면에서 추가하거나 되돌린 종목
  const [enteredEmpty, setEnteredEmpty] = useState<boolean | null>(null)
  const [added, setAdded] = useState<string[]>([])
  // 관심 종목이 아닌 코드(404)를 조회해 목록을 이미 한 번 다시 불러왔는지
  const [recovered, setRecovered] = useState(false)
  const recoveryRunning = useRef(false)
  // 추가 창. 번호는 열 때마다 바뀐다.
  const [addOpen, setAddOpen] = useState(false)
  const [addSession, setAddSession] = useState(0)
  const openSession = useRef<number | null>(null)

  const watchlist = useQuery({
    queryKey: watchlistKeys.list,
    queryFn: watchlistApi.list,
    retry: 1,
  })
  const latest = useLatestPrices()
  // 전체 종목은 추가 창을 처음 열 때 불러와 새로 고칠 때까지 다시 쓴다.
  const allStocks = useQuery({
    queryKey: watchlistKeys.allStocks,
    queryFn: watchlistApi.allStocks,
    enabled: addOpen,
    staleTime: Infinity,
    gcTime: Infinity,
    retry: false, // 창에 "다시 시도"가 있다.
  })
  const stocks = useMemo(() => watchlist.data ?? [], [watchlist.data])
  const registered = useMemo(() => new Set(stocks.map((s) => s.code)), [stocks])
  const quotes = useMemo(() => new Map(latest.data?.items.map((q) => [q.code, q])), [latest.data])

  // 받은 값이 없는 조회는 다시 부르는 동안 error가 지워진다. 안내가 깜박이지 않게 실패 횟수도 본다.
  const latestFailed = !latest.data && (latest.isError || latest.errorUpdateCount > 0)
  // 최근 시세 응답에 아직 없는 종목. 추가한 직후이거나 다른 탭에서 추가한 것이다.
  const uncovered = latest.data ? stocks.filter((s) => !quotes.has(s.code)).map((s) => s.code) : []
  const uncoveredFailed = latest.isError && !latest.isFetching

  // 처음 한 번만 자동으로 고른다: 시세가 있는 처음 두 종목. 사용자가 체크했으면 바꾸지 않는다.
  // 직접 추가한 종목은 고르지 않는다. 다만 처음부터 빈 목록이었으면 그 종목이 들어 있는 시세를 받은 뒤에 고른다.
  if (watchlist.data && enteredEmpty === null) setEnteredEmpty(watchlist.data.length === 0)
  const candidates = enteredEmpty ? stocks : stocks.filter((s) => !added.includes(s.code))
  if (stocks.length > 0 && (selection === null || selection.by === 'fallback')) {
    if (latest.data && uncovered.length === 0) {
      const priced = candidates.filter((s) => quotes.get(s.code)?.price != null)
      setSelection({ codes: priced.slice(0, 2).map((s) => s.code), by: 'auto' })
    } else if ((latestFailed || (uncovered.length > 0 && uncoveredFailed)) && selection === null) {
      setSelection({ codes: candidates.slice(0, 2).map((s) => s.code), by: 'fallback' })
    }
  }

  const deselect = (code: string) =>
    setSelection((prev) => {
      if (!prev?.codes.includes(code)) return prev
      return { codes: prev.codes.filter((c) => c !== code), by: 'user' }
    })
  const edit = useWatchlistEdit(stocks, {
    onAdd: (code) => {
      setAdded((prev) => [...prev, code])
      deselect(code) // 다른 탭에서 지워 선택에만 남아 있던 종목이 다시 체크되지 않게 한다.
    },
    onRemoved: deselect,
  })

  const checked = (selection?.codes ?? []).filter((code) => stocks.some((s) => s.code === code))
  const requested = checked.filter(isPriceCode)
  const historyEnabled = requested.length > 0
  const history = usePriceHistory(requested, period, baseDate, historyEnabled)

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

  // 다른 탭에서 추가해 목록에만 있는 종목이면 시세를 한 번 더 부른다. 그래도 없으면 60초 갱신을 기다린다.
  const uncoveredKey = uncovered.join()
  const coveredFor = useRef('')
  useEffect(() => {
    if (latest.isFetching || latest.isError || coveredFor.current === uncoveredKey) return
    coveredFor.current = uncoveredKey
    if (uncoveredKey) void refetchLatest()
  }, [uncoveredKey, latest.isFetching, latest.isError, refetchLatest])

  useEffect(() => {
    openSession.current = addOpen ? addSession : null
  }, [addOpen, addSession])

  const openAdd = () => {
    // 창을 닫을 때 돌아올 곳. Safari는 버튼을 눌러도 초점을 주지 않는다.
    edit.addButtonRef.current?.focus()
    setAddSession((n) => n + 1)
    setAddOpen(true)
  }

  const addStock = async (stock: Stock) => {
    const result = await edit.add(stock)
    if (openSession.current === addSession) return result
    edit.reportAdd(stock, result)
    return null
  }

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

  const quoteOf = (code: string): Quote => {
    if (!latest.data) return latestFailed ? 'error' : 'loading'
    const quote = quotes.get(code)
    if (!quote) return uncoveredFailed ? 'error' : 'loading'
    return quote.price !== null ? quote : 'none'
  }

  const canDraw = requested.length > 0 && !historyFailed
  const chart = canDraw && history.data ? buildChart(history.data, checked) : null
  const seriesOf = (code: string): SeriesState => {
    const series = chart?.series.get(code)
    if (series) return series
    return historyFailed || !isPriceCode(code) ? 'error' : 'loading'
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
  // 최근 시세가 없어도 과거 자료는 있을 수 있다. 과거 기준일에 체크한 종목이 있으면 차트 조회의 상태를 따른다.
  const pastChart = baseDate !== null && checked.length > 0
  let chartStatus: ChartStatus = 'ready'
  if (!pastChart && latest.data && stocks.length > 0 && stocks.every((s) => quoteOf(s.code) === 'none')) chartStatus = 'noQuotes'
  else if (undecided) chartStatus = 'loading'
  else if (checked.length === 0) chartStatus = 'unselected'
  else if (requested.length === 0) chartStatus = 'noQuotes'
  else if (historyFailed) chartStatus = 'error'
  else if (!history.data) chartStatus = 'loading'
  const stale = historyEnabled && history.isPlaceholderData && !historyFailed

  // 갱신에 실패해 그대로 보여주는 값의 기준 시각
  const keptTime = latestRefreshFailed ? latest.data?.as_of : historyRefreshFailed ? history.data?.times.at(-1) : null

  return (
    <main className="cs-main">
      <div className={styles.head}>
        <div className="cs-page-head">
          <h1>주식</h1>
          <p>관심 주식을 체크하면 아래 차트에서 수익률을 겹쳐 비교합니다. 최대 {MAX_COMPARE}개까지 고를 수 있습니다.</p>
        </div>
        {/* 첫 종목을 추가한 직후의 빈 응답을 "시세 없음"으로 보이지 않는다. */}
        {latest.data && stocks.length > 0 && (latest.data.as_of !== null || uncovered.length === 0) && <QuoteTime latest={latest.data} past={baseDate !== null} />}
      </div>

      <section aria-labelledby="watch-h" className={styles.section}>
        <div className={styles.sectionHead}>
          <h2 id="watch-h" className="cs-h2">
            관심 주식{' '}
            <span style={{ color: '#3b3b3b', fontWeight: 400 }}>
              · {checked.length}/{MAX_COMPARE} 선택
            </span>
          </h2>
          <button ref={edit.addButtonRef} type="button" className="cs-btn" onClick={openAdd}>
            <Icon name="plus" size={16} />
            종목 추가
          </button>
        </div>

        {latestFailed ? (
          <div className={`cs-notice is-error ${styles.notice}`} role="alert">
            <span>시세를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</span>
            <RetryButton retrying={retrying} onRetry={retry} />
          </div>
        ) : latestRefreshFailed || historyRefreshFailed ? (
          <div className={`cs-notice is-error ${styles.notice}`} role="status">
            <span>
              새 시세를 불러오지 못했습니다.
              {keptTime && `${baseDate === null ? '' : ' 카드는'} ${formatDateTime(toKst(keptTime))} 기준 값을 보여줍니다.`}
            </span>
            <RetryButton retrying={retrying} onRetry={retry} />
          </div>
        ) : null}

        <WatchlistNotice
          error={edit.error}
          onCloseError={edit.closeError}
          undoName={edit.undo?.name ?? null}
          restoring={edit.undo !== null && edit.busy.has(edit.undo.code)}
          onRestore={edit.restore}
          onCloseUndo={edit.closeUndo}
          undoButtonRef={edit.undoButtonRef}
        />
        <p role="status" className="cs-sr-only">
          {edit.announcement}
        </p>

        {watchlist.isPending && <p className="cs-muted">관심 주식을 불러오는 중입니다.</p>}
        {watchlist.isError && !watchlist.data && (
          <div className={`cs-notice is-error ${styles.notice}`} role="alert">
            <span>관심 주식을 불러오지 못했습니다. {watchlist.error.message}</span>
            <RetryButton retrying={watchlist.isFetching} onRetry={() => void watchlist.refetch()} />
          </div>
        )}
        {watchlist.data?.length === 0 && <p className="cs-muted">관심 주식이 없습니다. "종목 추가"를 눌러 첫 종목을 추가하세요.</p>}

        <div ref={edit.gridRef} className={styles.grid}>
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
                removing={edit.busy.has(stock.code)}
                onRemove={() => edit.remove(stock)}
              />
            )
          })}
        </div>
        {limitHit && checked.length >= MAX_COMPARE && (
          <p role="status" className={styles.limit}>
            비교는 최대 {MAX_COMPARE}개까지입니다. 다른 종목의 체크를 먼저 해제하세요.
          </p>
        )}
      </section>

      <ChartSection
        status={chartStatus}
        period={period}
        onPeriod={setPeriod}
        baseDate={baseDate}
        onBaseDate={setBaseDate}
        chart={chart}
        stocks={compared}
        stale={stale}
        quietError={latestFailed && baseDate === null}
        retrying={retrying}
        onRetry={retry}
      />

      <section aria-labelledby="tbl-h" className={styles.section} style={{ gap: 12 }}>
        <h2 id="tbl-h" className="cs-h2">
          선택한 종목
        </h2>
        {/* 열 이름은 고른 기준일이 아니라 보여주는 자료의 기준일을 따른다. */}
        <SelectedTable stocks={compared} stale={stale && chart !== null} past={(chart ? chart.baseDate : baseDate) !== null} />
      </section>

      <AddStockModal
        show={addOpen}
        session={addSession}
        onClose={() => setAddOpen(false)}
        all={allStocks}
        registered={registered}
        busy={edit.busy}
        onAdd={addStock}
      />
    </main>
  )
}
