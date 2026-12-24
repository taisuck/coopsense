import type { UseQueryResult } from '@tanstack/react-query'
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import Modal from 'react-bootstrap/Modal'
import type { Stock } from '../api/watchlistApi.ts'
import { addErrorText, type EditResult } from '../hooks/useWatchlistEdit.ts'
import { MAX_RESULTS, searchStocks } from '../stockSearch.ts'
import { LoadingBar } from './parts.tsx'
import styles from '../StocksPage.module.css'

interface PanelProps {
  show: boolean
  titleId: string
  all: UseQueryResult<Stock[]>
  registered: ReadonlySet<string>
  // 요청 중인 종목 코드
  busy: ReadonlySet<string>
  // 응답 전에 창을 닫았으면 null을 준다.
  onAdd: (stock: Stock) => Promise<EditResult | null>
}

interface Props extends Omit<PanelProps, 'titleId'> {
  // 열 때마다 바뀌는 번호. 검색어와 안내를 새로 시작한다.
  session: number
  onClose: () => void
}

// 종목 추가 창. 검색 결과에서 고르면 바로 추가하고, 이어서 추가할 수 있게 열어 둔다.
export function AddStockModal({ session, onClose, ...panel }: Props) {
  const titleId = useId()
  return (
    <Modal show={panel.show} onHide={onClose} fullscreen="sm-down" aria-labelledby={titleId} contentClassName={`border-0 ${styles.addContent}`}>
      <AddPanel key={session} titleId={titleId} {...panel} />
    </Modal>
  )
}

function AddPanel({ show, titleId, all, registered, busy, onAdd }: PanelProps) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(-1) // 고른 행. 없으면 -1
  const [message, setMessage] = useState('')
  const [error, setError] = useState<string | null>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const resultsRef = useRef<HTMLDivElement>(null)
  const listId = useId()
  const optionId = (index: number) => `${listId}-${index}`

  const found = useMemo(() => searchStocks(all.data ?? [], query), [all.data, query])
  const rows = found.slice(0, MAX_RESULTS)
  const loadFailed = all.isError && !all.data

  // 화면 키보드를 뺀 실제 높이. 지원하지 않는 브라우저는 CSS의 100dvh를 쓴다.
  useEffect(() => {
    const viewport = window.visualViewport
    if (!show || !viewport) return
    const sync = () => panelRef.current?.style.setProperty('--add-vh', `${viewport.height}px`)
    sync()
    viewport.addEventListener('resize', sync)
    return () => viewport.removeEventListener('resize', sync)
  }, [show])

  const search = (value: string) => {
    setQuery(value)
    setActive(-1)
    setMessage('')
    setError(null)
    if (resultsRef.current) resultsRef.current.scrollTop = 0
  }

  const choose = async (index: number) => {
    const stock = rows[index]
    // 닫히는 동안에는 창이 아직 보여도 추가하지 않는다.
    if (!show || !stock || registered.has(stock.code) || busy.has(stock.code)) return
    setError(null)
    const result = await onAdd(stock)
    if (result === 'done') setMessage(`${stock.name} 종목을 추가했습니다.`)
    else if (result === 'exists') setMessage('이미 등록된 종목입니다.')
    else if (result === 'missing' || result === 'failed') setError(addErrorText(stock, result))
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    // 한글 조합 중의 키는 글자 입력에만 쓴다. Safari는 조합을 끝내는 Enter에서 isComposing이 거짓이라 229도 본다.
    // 창(Modal)이 document에서 듣는 Esc에도 닿지 않게 한다.
    if (e.nativeEvent.isComposing || e.keyCode === 229) {
      e.stopPropagation()
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      void choose(active)
    } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && rows.length > 0) {
      e.preventDefault()
      const last = rows.length - 1
      const next = e.key === 'ArrowDown' ? (active >= last ? 0 : active + 1) : active <= 0 ? last : active - 1
      setActive(next)
      document.getElementById(optionId(next))?.scrollIntoView?.({ block: 'nearest' })
    }
  }

  let status: string
  if (loadFailed) status = ''
  else if (!all.data) status = '종목 목록을 불러오는 중입니다.'
  else if (message) status = message
  else if (!query.trim()) status = '이름의 일부나 코드를 입력하세요.'
  else if (found.length === 0) status = '검색 결과가 없습니다.'
  else if (found.length > MAX_RESULTS) status = `처음 ${MAX_RESULTS}개만 보여줍니다. 검색어를 더 입력해 좁혀 주세요.`
  else status = `검색 결과 ${found.length}개`

  return (
    <div ref={panelRef} className={styles.addPanel}>
      <Modal.Header closeButton closeLabel="닫기" className={styles.addHead}>
        <Modal.Title as="h2" id={titleId} className="cs-h2" style={{ fontSize: 18 }}>
          종목 추가
        </Modal.Title>
      </Modal.Header>
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        className="cs-input"
        aria-label="종목 이름 또는 코드"
        aria-autocomplete="list"
        aria-expanded={rows.length > 0}
        aria-controls={rows.length > 0 ? listId : undefined}
        aria-activedescendant={active >= 0 && active < rows.length ? optionId(active) : undefined}
        autoComplete="off"
        placeholder="종목 이름 또는 코드"
        value={query}
        onChange={(e) => search(e.target.value)}
        onKeyDown={onKeyDown}
        autoFocus
      />
      <p role="status" className="cs-muted">
        {status}
      </p>
      {error !== null && (
        <div className="cs-notice is-error" role="alert">
          {error}
        </div>
      )}
      {/* tabIndex: 스크롤 영역을 Tab 순서에 넣는 브라우저가 있다. 이동은 검색칸의 화살표로 한다. */}
      <div ref={resultsRef} className={styles.addResults} tabIndex={-1}>
        {/* 어디를 눌러도 초점과 화면 키보드를 검색칸에 둔다. 스크롤 막대는 바깥 요소에 있어 그대로 움직인다. */}
        <div className={styles.addResultsBody} onMouseDown={(e) => e.preventDefault()}>
          {loadFailed ? (
            <div className={`cs-notice is-error ${styles.notice}`}>
              <span role="alert">종목 목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</span>
              <button
                type="button"
                className="cs-btn"
                onClick={() => {
                  inputRef.current?.focus()
                  void all.refetch()
                }}
              >
                다시 시도
              </button>
            </div>
          ) : !all.data ? (
            [180, 130, 160, 120].map((width) => (
              <div key={width} className={styles.option}>
                <LoadingBar width={width} height={14} />
              </div>
            ))
          ) : (
            rows.length > 0 && (
              <ul id={listId} role="listbox" aria-label="검색 결과" className={styles.options}>
                {rows.map((stock, i) => {
                  const isRegistered = registered.has(stock.code)
                  const isBusy = !isRegistered && busy.has(stock.code)
                  return (
                    <li
                      key={stock.id}
                      id={optionId(i)}
                      role="option"
                      aria-selected={i === active}
                      aria-disabled={isRegistered || isBusy || undefined}
                      className={styles.option}
                      onClick={() => {
                        setActive(i)
                        void choose(i)
                      }}
                    >
                      <span className={styles.optionName}>{stock.name}</span>
                      <span className={`cs-mono ${styles.code}`}>{stock.code}</span>
                      {isRegistered && <span className={`cs-badge ${styles.optionEnd}`}>등록됨</span>}
                      {isBusy && <span className={`cs-muted ${styles.optionEnd}`}>추가 중</span>}
                    </li>
                  )
                })}
              </ul>
            )
          )}
        </div>
      </div>
    </div>
  )
}
