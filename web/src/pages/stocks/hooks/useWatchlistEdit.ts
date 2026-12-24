import { useQueryClient } from '@tanstack/react-query'
import { useLayoutEffect, useRef, useState } from 'react'
import { stockPricesKeys } from '../api/stockPricesApi.ts'
import { watchlistApi, watchlistKeys, type Stock } from '../api/watchlistApi.ts'
import { hasStatus } from './useStockPrices.ts'

// done 성공, exists 이미 등록됨(409), missing 없는 종목(404), expired 로그인 만료(401), busy 같은 종목을 요청 중
export type EditResult = 'done' | 'exists' | 'missing' | 'expired' | 'failed' | 'busy'

// 되돌릴 수 있는 종목과 지우기 전의 자리
interface Undo {
  stock: Stock
  index: number
}

interface EditError {
  text: string
  code: string
  from: 'add' | 'remove' | 'restore'
}

// 초점을 옮길 곳. check와 remove는 code의 카드에 있는 체크박스와 삭제 버튼이다.
interface FocusTarget {
  to: 'undo' | 'add' | 'check' | 'remove'
  code?: string
  preventScroll?: boolean
}

export const addErrorText = (stock: Stock, result: EditResult) =>
  result === 'missing'
    ? `추가할 수 없는 종목입니다. (${stock.name})`
    : `${stock.name} 종목을 추가하지 못했습니다. 잠시 후 다시 시도해 주세요.`

function resultOf(error: unknown): EditResult {
  if (hasStatus(error, 401)) return 'expired'
  if (hasStatus(error, 404)) return 'missing'
  if (hasStatus(error, 409)) return 'exists'
  return 'failed'
}

// 관심 종목 추가, 삭제, 되돌리기와 그 안내, 초점 이동.
// onAdd는 추가·되돌리기 요청을 시작할 때, onRemoved는 목록에서 없어졌을 때 부른다.
export function useWatchlistEdit(stocks: Stock[], { onAdd, onRemoved }: { onAdd: (code: string) => void; onRemoved: (code: string) => void }) {
  const client = useQueryClient()
  // state는 다음 렌더링에야 바뀌므로, 같은 틱에 두 번 누르는 것은 ref로 막는다.
  const running = useRef(new Set<string>())
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set())
  const [undo, setUndoState] = useState<Undo | null>(null)
  const undoNow = useRef<Undo | null>(null)
  const [error, setError] = useState<EditError | null>(null)
  const [announcement, setAnnouncement] = useState('')
  // 401 응답을 받은 시각과, 성공한 요청을 시작한 시각. 401 뒤에 시작한 요청이 성공해야 다시 로그인된 것이다.
  const [expiredAt, setExpiredAt] = useState(0)
  const [verifiedAt, setVerifiedAt] = useState(0)

  const [focusTarget, setFocusTarget] = useState<FocusTarget | null>(null)
  const gridRef = useRef<HTMLDivElement>(null)
  const addButtonRef = useRef<HTMLButtonElement>(null)
  const undoButtonRef = useRef<HTMLButtonElement>(null)

  const cardOf = (code: string | undefined) =>
    [...(gridRef.current?.children ?? [])].find((el) => (el as HTMLElement).dataset.code === code)

  // 카드와 안내가 바뀐 바로 그 렌더링 뒤에 초점을 옮긴다. 갈 곳이 없으면 "종목 추가" 버튼이다.
  useLayoutEffect(() => {
    if (!focusTarget) return
    const { to, code, preventScroll } = focusTarget
    let target: HTMLElement | null | undefined
    if (to === 'undo') target = undoButtonRef.current
    else if (to !== 'add') target = cardOf(code)?.querySelector<HTMLElement>(to === 'check' ? 'input' : 'button')
    target ??= addButtonRef.current
    target?.focus({ preventScroll })
  }, [focusTarget])

  // 응답을 기다리는 동안 다른 곳으로 간 초점은 뺏지 않는다. Safari는 버튼을 눌러도 초점이 body에 있다.
  const hasFocus = (area: Element | null | undefined) =>
    document.activeElement === document.body || (area?.contains(document.activeElement) ?? false)

  const showUndo = (next: Undo | null) => {
    undoNow.current = next
    setUndoState(next)
  }

  // 요청을 한 번 보내고, 결과를 관심 목록과 화면에 한꺼번에 반영한다.
  const send = async (
    code: string,
    request: () => Promise<void>,
    settled: EditResult, // 성공처럼 다룰 오류
    patch: (list: Stock[]) => Stock[],
    apply: (result: EditResult) => void,
  ): Promise<EditResult> => {
    if (running.current.has(code)) return 'busy'
    running.current.add(code)
    setBusy(new Set(running.current))
    const startedAt = Date.now()
    const result = await request().then((): EditResult => 'done', resultOf)
    const ok = result === 'done' || result === settled
    // 바뀌기 전의 목록을 읽던 조회가 늦게 끝나 되돌려 놓지 않게 한다.
    if (ok) await client.cancelQueries({ queryKey: watchlistKeys.list })

    // 여기부터는 기다리지 않는다. 한 번에 그려야 초점을 잃지 않는다.
    apply(result)
    if (ok) {
      client.setQueryData<Stock[]>(watchlistKeys.list, (list) => list && patch(list))
      void client.invalidateQueries({ queryKey: watchlistKeys.list })
      // 최근 시세와, 로그인 만료로 멈춘 기간별 시세를 다시 부른다.
      void client.invalidateQueries({
        queryKey: stockPricesKeys.all,
        predicate: (q) => q.queryKey[1] === stockPricesKeys.latest[1] || hasStatus(q.state.error, 401),
      })
      setVerifiedAt((prev) => Math.max(prev, startedAt))
    } else if (result === 'expired') {
      setExpiredAt(Date.now())
    }
    running.current.delete(code)
    setBusy(new Set(running.current))
    return result
  }

  const sendAdd = (stock: Stock, apply: (result: EditResult) => void) =>
    send(
      stock.code,
      () => {
        onAdd(stock.code)
        return watchlistApi.add(stock.code)
      },
      'exists',
      (list) => (list.some((s) => s.code === stock.code) ? list : [...list, stock]),
      (result) => {
        apply(result)
        if (result !== 'done' && result !== 'exists') return
        if (undoNow.current?.stock.code === stock.code) showUndo(null)
        setError((prev) => (prev?.code === stock.code ? null : prev))
      },
    )

  const add = (stock: Stock) => sendAdd(stock, () => {})

  // 추가 창을 닫은 뒤에 온 실패는 목록 위에 알린다.
  const reportAdd = (stock: Stock, result: EditResult) => {
    if (result === 'missing' || result === 'failed') setError({ text: addErrorText(stock, result), code: stock.code, from: 'add' })
  }

  const start = () => {
    setError(null)
    setAnnouncement('')
  }

  const remove = (stock: Stock) => {
    const { code, name } = stock
    if (running.current.has(code)) return
    start()
    const pressedAt = stocks.findIndex((s) => s.code === code)
    void send(
      code,
      () => watchlistApi.remove(code),
      'missing',
      (list) => list.filter((s) => s.code !== code),
      (result) => {
        if (result === 'expired') return
        if (result !== 'done' && result !== 'missing') {
          setError({ text: `${name} 종목을 삭제하지 못했습니다. 잠시 후 다시 시도해 주세요.`, code, from: 'remove' })
          return
        }
        const list = client.getQueryData<Stock[]>(watchlistKeys.list) ?? []
        const found = list.findIndex((s) => s.code === code)
        const index = found < 0 ? pressedAt : found
        const movable = hasFocus(cardOf(code))
        onRemoved(code)
        if (result === 'done') {
          showUndo({ stock, index })
          if (movable) setFocusTarget({ to: 'undo', preventScroll: true })
        } else {
          setAnnouncement('이미 삭제된 종목입니다.')
          if (movable) setFocusTarget({ to: 'check', code: nearest(list.filter((s) => s.code !== code), index) })
        }
      },
    )
  }

  const restore = () => {
    if (!undo || running.current.has(undo.stock.code)) return
    const { stock } = undo
    start()
    void sendAdd(stock, (result) => {
      if (result === 'expired') return
      if (result === 'done' || result === 'exists') {
        setAnnouncement(`${stock.name} 종목을 목록 맨 뒤에 다시 추가했습니다.`)
        // 그사이 다른 종목을 지웠으면 안내는 그 종목의 것이다.
        const mine = undoNow.current?.stock.code === stock.code
        if (hasFocus(mine ? undoButtonRef.current : null)) setFocusTarget({ to: 'check', code: stock.code })
      } else {
        const text =
          result === 'missing' ? addErrorText(stock, result) : `${stock.name} 종목을 되돌리지 못했습니다. 잠시 후 다시 시도해 주세요.`
        setError({ text, code: stock.code, from: 'restore' })
      }
    })
  }

  const closeUndo = () => {
    if (!undo) return
    showUndo(null)
    setFocusTarget({ to: 'check', code: nearest(stocks, undo.index), preventScroll: true })
  }

  const closeError = () => {
    if (!error) return
    setError(null)
    if (error.from === 'remove') setFocusTarget({ to: 'remove', code: error.code })
    else setFocusTarget({ to: error.from === 'restore' ? 'undo' : 'add' })
  }

  return {
    busy,
    undo: undo?.stock ?? null,
    error: error?.text ?? null,
    announcement,
    expiredAt,
    verifiedAt,
    add,
    reportAdd,
    remove,
    restore,
    closeUndo,
    closeError,
    gridRef,
    addButtonRef,
    undoButtonRef,
  }
}

// 지운 카드의 자리에 온 카드, 없으면 바로 앞 카드
const nearest = (list: Stock[], index: number): string | undefined => (list[index] ?? list.at(-1))?.code
