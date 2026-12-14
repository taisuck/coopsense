import { useId, useMemo, useState, type FocusEvent, type KeyboardEvent } from 'react'
import { Button, Form, InputGroup, ListGroup } from 'react-bootstrap'
import { Icon } from '../../../shared/components/Icon.tsx'
import { SEARCH_LIMIT, type Stock } from '../types.ts'

// 종목명이나 코드로 종목을 찾아 고르고 관심주식으로 등록한다.
// 이미 등록한 종목은 목록에 "등록됨"으로 보이고 고를 수 없다.
export function StockSearch({
  stocks,
  registered,
  pending,
  onAdd,
}: {
  stocks: Stock[]
  registered: Set<string>
  pending: boolean
  onAdd: (stock: Stock) => Promise<unknown>
}) {
  const listId = useId()
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState<Stock | null>(null)
  const [active, setActive] = useState(-1)

  const options = useMemo(() => {
    const key = query.trim().toLowerCase()
    const found = key ? stocks.filter((s) => `${s.name}${s.code}`.toLowerCase().includes(key)) : stocks
    return found.slice(0, SEARCH_LIMIT)
  }, [stocks, query])

  const pick = (stock: Stock) => {
    if (registered.has(stock.code)) return
    setPicked(stock)
    setQuery(`${stock.name} (${stock.code})`)
    setOpen(false)
  }

  const add = async () => {
    if (!picked) return
    try {
      await onAdd(picked)
      setPicked(null)
      setQuery('')
    } catch {
      // 오류 문구는 화면에서 보여준다. 입력값은 그대로 둬서 다시 시도할 수 있게 한다.
    }
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!open) return setOpen(true)
      const step = e.key === 'ArrowDown' ? 1 : -1
      setActive((i) => (options.length ? (i + step + options.length) % options.length : -1))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (open && options[active]) pick(options[active])
      else void add()
    } else if (e.key === 'Escape') {
      setOpen(false)
    }
  }

  // 입력칸과 열기 버튼 밖으로 초점이 나가면 목록을 닫는다.
  const onBlur = (e: FocusEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false)
  }

  const activeId = open && options[active] ? `${listId}-${active}` : undefined

  return (
    <div className="d-flex flex-wrap gap-2 align-items-start">
      <div className="position-relative flex-grow-1" style={{ maxWidth: 520 }} onBlur={onBlur}>
        <InputGroup>
          <InputGroup.Text className="bg-white">
            <Icon name="search" />
          </InputGroup.Text>
          <Form.Control
            role="combobox"
            aria-label="한국투자증권 종목 검색"
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={activeId}
            placeholder="종목명 또는 종목코드 검색 (한국투자증권)"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setPicked(null)
              setActive(-1)
              setOpen(true)
            }}
            onFocus={() => setOpen(true)}
            onKeyDown={onKeyDown}
          />
          <Button variant="outline-secondary" aria-label="종목 목록 열기" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
            <Icon name="chevron-down" />
          </Button>
        </InputGroup>
        {open && (
          <ListGroup
            as="ul"
            id={listId}
            role="listbox"
            aria-label="검색된 종목"
            className="position-absolute w-100 shadow mt-1"
            style={{ zIndex: 10, maxHeight: 280, overflowY: 'auto' }}
          >
            {options.map((s, i) => {
              const done = registered.has(s.code)
              return (
                <ListGroup.Item
                  as="li"
                  key={s.code}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={picked?.code === s.code}
                  aria-disabled={done}
                  action={!done}
                  active={i === active}
                  disabled={done}
                  className="d-flex align-items-center justify-content-between gap-2"
                  style={{ cursor: done ? 'default' : 'pointer' }}
                  // 입력칸의 초점을 잃지 않도록 마우스를 누를 때 기본 동작을 막는다.
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(s)}
                >
                  <span>
                    <span className="fw-medium">{s.name}</span> <span className="small text-body-secondary num">{s.code}</span>
                  </span>
                  {done && <span className="small text-primary">등록됨</span>}
                </ListGroup.Item>
              )
            })}
            {options.length === 0 && <ListGroup.Item as="li" className="text-body-secondary">검색 결과가 없습니다.</ListGroup.Item>}
          </ListGroup>
        )}
      </div>
      <Button className="d-inline-flex align-items-center gap-2" disabled={!picked || pending} onClick={() => void add()}>
        <Icon name="star-fill" />
        <span>관심주식으로 등록</span>
      </Button>
    </div>
  )
}
