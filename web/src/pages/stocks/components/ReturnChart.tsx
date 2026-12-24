import { useCallback, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react'
import { buildTicks, formatPoint, xRatio } from '../axis.ts'
import { formatStart, isDrawable, returnRange, splitSegments, spreadLabels, type ChartData, type SeriesView } from '../chartModel.ts'
import { formatAxis, formatChange, formatPercent, formatPrice, isFlat } from '../format.ts'
import { formatDate, formatDateTime, formatDay, formatTime, parseKstDate } from '../kst.ts'
import { periodLabel, type ComparedStock } from '../types.ts'
import { LineNo } from './parts.tsx'
import styles from '../StocksPage.module.css'

const W = 800
const H = 280
const TIP_SIDE_MIN = 480 // 이보다 좁으면 툴팁을 세로선 옆이 아니라 차트 폭 안에 맞춘다.

type DrawnStock = ComparedStock & { series: SeriesView }

// 차트 대신 보여주는 안내. 차트와 높이가 같다.
export function ChartMessage({ role, children }: { role?: 'status' | 'alert'; children: ReactNode }) {
  return (
    <>
      <div className={styles.chartRow}>
        <div aria-hidden="true" className={styles.yAxis} />
        <div className={styles.plot}>
          <div className={styles.chartEmpty} role={role}>
            {children}
          </div>
        </div>
      </div>
      <div aria-hidden="true" className={styles.xAxis} />
    </>
  )
}

function chartSummary(chart: ChartData, stocks: ComparedStock[]): string {
  const { period, baseDate, times } = chart
  const base = baseDate === null ? '' : `기준일 ${formatDay(parseKstDate(baseDate))}, `
  const first = times[0]
  const last = times[times.length - 1]
  const range = period === '1d' ? `${formatDay(first)} ${formatTime(first)}부터 ${formatTime(last)}까지` : `${formatDate(first)}부터 ${formatDateTime(last)}까지`
  const items = stocks.map(({ no, name, series: s, quote }) => {
    const head = `${no}번 ${name}`
    if (s === 'loading') return `${head} 불러오는 중`
    if (s === 'error') return `${head} ${quote === 'none' ? '수집된 시세 없음' : '자료를 불러오지 못함'}`
    if (s.change === null) return `${head} ${s.firstAt ? '자료 부족' : quote === 'none' ? '수집된 시세 없음' : '이 기간에 자료 없음'}`
    const change = isFlat(s.change) ? '변동 없음' : `${formatPercent(s.change)} ${s.change > 0 ? '상승' : '하락'}`
    return `${head} ${change}${s.partial ? `, ${formatStart(s.firstAt!, period)}부터 수집` : ''}`
  })
  return `${base}${periodLabel(period)} 수익률 비교, ${range}. ${items.join(', ')}. 자세한 값은 아래 표에 있습니다.`
}

// 그려진 크기(px). 눈금 간격과 선 끝 번호 간격을 계산할 때 쓴다.
function usePlotSize() {
  const [size, setSize] = useState({ width: W, height: H })
  const ref = useCallback((el: HTMLDivElement | null) => {
    if (!el) return
    const measure = () => {
      // 크기를 잴 수 없는 환경(jsdom)에서는 기본값을 쓴다.
      if (el.clientWidth > 0) setSize({ width: el.clientWidth, height: el.clientHeight })
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return [ref, size] as const
}

// 선택한 종목의 기간 수익률을 겹친 꺾은선 차트. 그릴 수 있는 종목이 하나 이상일 때만 쓴다.
export function ReturnChart({ chart, stocks }: { chart: ChartData; stocks: ComparedStock[] }) {
  const [plotRef, size] = usePlotSize()
  const rangeRef = useRef<HTMLInputElement>(null)
  // 툴팁은 순번이 아니라 시각으로 기억한다. 갱신으로 축이 길어져도 같은 시각을 가리킨다.
  const [activeMs, setActiveMs] = useState<number | null>(null)
  const [hover, setHover] = useState(false)
  const [focused, setFocused] = useState(false)

  const { times, period } = chart
  const n = times.length
  const withData = stocks.filter((s): s is DrawnStock => typeof s.series !== 'string')
  const drawn = withData.filter((s) => isDrawable(s.series))
  const { lo, hi } = returnRange(drawn.map((s) => s.series))
  const x = (i: number) => (xRatio(i, n) * W).toFixed(1)
  const y = (v: number) => (1 - (v - lo) / (hi - lo)) * H
  const point = (p: { index: number; value: number }) => `${x(p.index)},${y(p.value).toFixed(1)}`
  const ticks = buildTicks(times, period, size.width)

  const lastIndexes = drawn.map((s) => s.series.returns.findLastIndex((r) => r !== null))
  const endTops = spreadLabels(
    drawn.map((s, k) => (y(s.series.returns[lastIndexes[k]]!) / H) * size.height),
    size.height,
  )

  // 진행 중인 마지막 칸은 갱신되면 시각이 뒤로 밀리므로, 기억한 시각이 속한 칸(그 시각 이후의 첫 칸)을 찾는다.
  const found = activeMs === null ? -1 : times.findIndex((t) => t.ms >= activeMs)
  const active = found < 0 ? n - 1 : found
  const at = formatPoint(times[active], period)
  const rows = withData.map((s) => {
    const price = s.series.prices[active]
    const change = s.series.returns[active]
    const text = price === null ? '자료 없음' : change === null ? formatPrice(price) : `${formatPrice(price)} ${formatChange(change)}`
    return { code: s.code, no: s.no, name: s.name, text }
  })
  const showTip = hover || focused

  const moveTo = (e: PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    if (rect.width === 0) return
    const ratio = Math.min(Math.max((e.clientX - rect.left) / rect.width, 0), 1)
    setActiveMs(times[Math.round(ratio * (n - 1))].ms)
    setHover(true)
  }

  const pos = xRatio(active, n) * 100
  let tipStyle: CSSProperties
  if (size.width < TIP_SIDE_MIN) tipStyle = { left: `${pos}%`, transform: `translateX(-${pos}%)` }
  else if (pos < 50) tipStyle = { left: `calc(${pos}% + 10px)` }
  else tipStyle = { right: `calc(${100 - pos}% + 10px)` }

  return (
    <>
      <div className={styles.chartRow}>
        <div aria-hidden="true" className={`cs-num ${styles.yAxis}`}>
          <span>{formatAxis(hi)}</span>
          <span>{formatAxis((hi + lo) / 2)}</span>
          <span>{formatAxis(lo)}</span>
        </div>
        <div
          ref={plotRef}
          className={`${styles.plot} ${styles.plotActive}`}
          onPointerMove={moveTo}
          onPointerDown={(e) => {
            // 포커스를 옮겨 두면 터치로 연 툴팁이 남고, 이어서 화살표 키로 옮길 수 있다.
            e.preventDefault()
            moveTo(e)
            rangeRef.current?.focus({ preventScroll: true })
          }}
          onPointerLeave={() => setHover(false)}
          onPointerCancel={() => setHover(false)}
          onMouseDown={(e) => e.preventDefault()}
        >
          <svg role="img" aria-label={chartSummary(chart, stocks)} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className={styles.svg}>
            {[0, H / 2, H].map((ly) => (
              <line key={ly} x1="0" y1={ly} x2={W} y2={ly} stroke="#ececec" strokeWidth="1" vectorEffect="non-scaling-stroke" />
            ))}
            {ticks.lines.map((i) => (
              <line key={`v${i}`} x1={x(i)} y1="0" x2={x(i)} y2={H} stroke="#ececec" strokeWidth="1" vectorEffect="non-scaling-stroke" />
            ))}
            <line x1="0" y1={y(0)} x2={W} y2={y(0)} stroke="#8c8c8c" strokeWidth="1" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
            {drawn.map((s) => (
              <g key={s.code} data-code={s.code} fill="none" stroke={s.color} strokeLinejoin="round" strokeLinecap="round">
                {splitSegments(s.series.returns).map((seg) =>
                  seg.length === 1 ? (
                    <path key={seg[0].index} d={`M${point(seg[0])}h0`} strokeWidth="5" vectorEffect="non-scaling-stroke" />
                  ) : (
                    <polyline key={seg[0].index} points={seg.map(point).join(' ')} strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
                  ),
                )}
              </g>
            ))}
          </svg>
          {drawn.map((s, k) => (
            <LineNo key={s.code} no={s.no} color={s.color} className={styles.endNo} style={{ left: `${xRatio(lastIndexes[k], n) * 100}%`, top: endTops[k] }} />
          ))}
          {showTip && (
            <>
              <div className={styles.cursor} style={{ left: `${pos}%` }} />
              <div aria-hidden="true" className={`cs-num ${styles.tip}`} style={tipStyle}>
                <strong>{at}</strong>
                {rows.map((r) => (
                  <div key={r.code}>
                    {r.no} {r.name} {r.text}
                  </div>
                ))}
              </div>
            </>
          )}
          <input
            ref={rangeRef}
            type="range"
            className={styles.range}
            aria-label="시각 선택"
            aria-valuetext={`${at}, ${rows.map((r) => `${r.name} ${r.text}`).join(', ')}`}
            min={0}
            max={n - 1}
            step={1}
            value={active}
            onChange={(e) => setActiveMs(times[Number(e.target.value)].ms)}
            onFocus={() => {
              setFocused(true)
              setActiveMs((ms) => ms ?? times[n - 1].ms)
            }}
            onBlur={() => setFocused(false)}
          />
        </div>
      </div>
      <div aria-hidden="true" className={`cs-num ${styles.xAxis}`}>
        {ticks.labels.map((t) => (
          <span
            key={t.edge ?? t.index}
            style={t.edge === 'left' ? { left: 0 } : t.edge === 'right' ? { right: 0 } : { left: `${xRatio(t.index, n) * 100}%`, transform: 'translateX(-50%)' }}
          >
            {t.label}
          </span>
        ))}
      </div>
    </>
  )
}
