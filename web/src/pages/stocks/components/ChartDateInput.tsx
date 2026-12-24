import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { formatDay, kstToday, parseKstDate } from '../kst.ts'
import styles from '../StocksPage.module.css'

const MIN_DATE = '2000-01-01'
const APPLY_DELAY = 600 // 날짜를 입력하는 도중의 값으로 조회하지 않게 기다리는 시간(ms)

// 입력에 든 값의 오류. min과 max를 무시하는 브라우저가 있어 범위를 직접 확인한다.
function errorOf({ value, validity }: HTMLInputElement): string | null {
  if (value === '' && !validity.badInput) return null // 비우면 현재 기준
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return '날짜를 확인해 주세요. 일부만 입력했거나 없는 날짜입니다.'
  if (value < MIN_DATE) return '2000/1/1부터 고를 수 있습니다.'
  const today = kstToday()
  if (value > today) return `아직 오지 않은 날짜입니다. ${formatDay(parseKstDate(today))}까지 고를 수 있습니다.`
  return null
}

interface Props {
  baseDate: string | null // 적용 중인 기준일. 현재 기준이면 null
  onChange: (date: string | null) => void
}

// 차트의 기준일 입력. 현재 기준이면 KST 오늘 날짜를 보여준다.
export function ChartDateInput({ baseDate, onChange }: Props) {
  const id = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const resetRef = useRef<HTMLButtonElement>(null)
  const returnFocus = useRef(false)
  const timer = useRef<number>(undefined)
  // 입력 중이라 아직 적용하지 않은 값
  const [draft, setDraft] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const today = kstToday()

  useEffect(() => () => window.clearTimeout(timer.current), [])

  // Tab으로 "현재로"에 가는 순간 현재 기준이 적용되면 버튼이 사라진다. 초점을 잃지 않게 입력으로 되돌린다.
  useLayoutEffect(() => {
    if (returnFocus.current && baseDate === null) inputRef.current?.focus()
    returnFocus.current = false
  }, [baseDate])

  const apply = (value: string) => {
    window.clearTimeout(timer.current)
    onChange(value === '' || value === kstToday() ? null : value)
    // 비운 입력은 벗어날 때까지 빈 채로 둔다.
    if (value !== '') setDraft(null)
  }

  const change = (value: string) => {
    setDraft(value)
    setError(null)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      // 비운 뒤 일부만 다시 입력하면 change가 오지 않으므로 이때의 입력을 다시 읽는다.
      const input = inputRef.current
      if (input && errorOf(input) === null) apply(input.value)
    }, APPLY_DELAY)
  }

  // Enter를 누르거나 입력을 벗어나면 기다리지 않고 적용한다. 고를 수 없는 값이면 이유를 알린다.
  const commit = (input: HTMLInputElement) => {
    if (draft === null) return false
    const problem = errorOf(input)
    setError(problem)
    if (problem === null) apply(input.value)
    else window.clearTimeout(timer.current)
    return problem === null
  }

  const reset = () => {
    window.clearTimeout(timer.current)
    setDraft(null)
    setError(null)
    onChange(null)
    inputRef.current?.focus() // 버튼이 사라지므로 초점을 옮긴다.
  }

  return (
    <>
      <div className={styles.dateRow}>
        <label htmlFor={id} className={styles.dateLabel}>
          기준일
        </label>
        <input
          ref={inputRef}
          id={id}
          type="date"
          className={`cs-input ${styles.dateInput}`}
          min={MIN_DATE}
          max={today}
          value={draft ?? baseDate ?? today}
          aria-invalid={error !== null}
          aria-describedby={error === null ? undefined : `${id}-error`}
          onChange={(e) => change(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit(e.currentTarget)
          }}
          onBlur={(e) => {
            returnFocus.current = resetRef.current !== null && e.relatedTarget === resetRef.current
            if (commit(e.currentTarget)) setDraft(null)
          }}
        />
        {baseDate !== null && (
          <button
            ref={resetRef}
            type="button"
            className="cs-btn"
            // 누를 때 입력의 blur가 먼저 와서 입력 중이던 값을 적용하지 않게 한다.
            onMouseDown={(e) => e.preventDefault()}
            onClick={reset}
          >
            현재로
          </button>
        )}
      </div>
      {error && (
        <div id={`${id}-error`} role="alert" className="cs-notice is-error cs-num">
          {error}
        </div>
      )}
    </>
  )
}
