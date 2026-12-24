import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ME, mockApi, type MockHandler, type MockReply } from '../../test/mockApi.ts'
import { renderRoute } from '../../test/renderRoute.tsx'

// 차트의 기준일 (docs/ui/83-stock-chart-date.md). 오늘은 2026-12-24(목)이고 자료는 12/24까지 평일마다 있다.
// 입력 칸 자체의 동작은 components/ChartDateInput.test.tsx에서 확인한다.

const WATCHLIST = [
  { id: '1', name: '삼성전자', code: '005930' },
  { id: '2', name: 'SK하이닉스', code: '000660' },
  { id: '3', name: 'NAVER', code: '035420' },
]
const AS_OF = '2026-12-24T14:20:11+09:00'
const UNAVAILABLE: MockReply = [503, { detail: '서버 원문' }]
const HISTORY = 'GET /stock-prices/history'
const LATEST = 'GET /stock-prices/latest'

const latest = (more: object = {}, price: number | null = 70200): MockReply => [
  200,
  { as_of: AS_OF, delayed: false, items: WATCHLIST.map((s) => ({ code: s.code, price, change_rate: price && 1.23, collected_at: price && AS_OF })), ...more },
]
const NO_QUOTES = latest({ as_of: null }, null)

type Prices = (number | null)[]
// 기준일(없으면 오늘)까지의 자료. 12/19(토)의 1일은 12/18을 준다.
function history(overrides: Record<string, Prices> = {}, { empty = false, partial = false } = {}): MockHandler {
  return ({ url }) => {
    const period = url.searchParams.get('period')
    const base = url.searchParams.get('base_date') ?? '2026-12-24'
    const day = base === '2026-12-19' ? '2026-12-18' : base
    const first = period === '1d' ? day : '2026-12-10'
    const times = empty ? [] : [`${first}T09:00:00+09:00`, `${day}T10:42:00+09:00`, `${day}T14:20:00+09:00`]
    const series = url.searchParams.getAll('codes').map((code) => {
      const prices = empty ? [] : (overrides[code] ?? [50000, 50500, 51000])
      const at = prices.findIndex((p) => p !== null)
      const none = at < 0
      return { code, prices, partial: partial && !none, first_at: none ? null : times[at], last_at: none ? null : times[2], high: none ? null : 52000, low: none ? null : 49000 }
    })
    return [200, { period, times, series }]
  }
}

function open(handlers: Record<string, MockHandler> = {}) {
  const table: Record<string, MockHandler> = {
    'GET /users/me': [200, ME],
    'GET /watchlist/stocks': [200, WATCHLIST],
    [LATEST]: latest(),
    [HISTORY]: history(),
    ...handlers,
  }
  const api = mockApi(table)
  const requests = () => api.calls.filter((c) => c.path === '/stock-prices/history').map((c) => c.url.searchParams)
  const count = (path: string) => api.calls.filter((c) => c.path === path).length

  // 주소에 match가 든 응답을 돌려준 함수를 부를 때까지 늦춘다. 기본은 모든 기간별 시세다.
  const holdHistory = (match = '/history') => {
    let release = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    const original = api.fetchMock.getMockImplementation()!
    api.fetchMock.mockImplementation(async (url, init) => {
      if (String(url).includes(match)) await gate
      return original(url, init)
    })
    return () => act(async () => release())
  }
  return { ...renderRoute('/stocks'), ...api, table, requests, count, holdHistory }
}

const input = () => screen.getByLabelText('기준일')
const pick = (value: string) => {
  fireEvent.change(input(), { target: { value } })
  fireEvent.keyDown(input(), { key: 'Enter' })
}
const chart = (name = /수익률 비교/) => screen.findByRole('img', { name })
const button = (name: string) => screen.getByRole('button', { name })
const card = () => within(screen.getByRole('region', { name: '수익률 비교' }))
const announced = (text: string) => waitFor(() => expect(card().getByRole('status')).toHaveTextContent(new RegExp(`^${text.replace(/[().]/g, '\\$&')}$`)))
const headers = () => screen.getAllByRole('columnheader').map((h) => h.textContent)
const row = (name: RegExp) => screen.getByRole('row', { name })
const passMinute = () => act(() => vi.advanceTimersByTimeAsync(60_500))

const PAST_1W = /^기준일 12\/16 \(수\), 1주 수익률 비교, 12\/10부터 12\/16 14:20까지/
const OTHER_DAY = '12/19 (토)에는 수집된 시세가 없어 12/18 (금) 차트를 보여줍니다.'

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-12-24T14:20:30+09:00') })
})
afterEach(() => {
  vi.useRealTimers()
})

it('현재 기준과 오늘은 기준일을 보내지 않고, 과거 기준일은 기간과 종목을 바꿔도 유지한다', async () => {
  const { user, requests, router } = open()
  await chart()
  expect(input()).toHaveValue('2026-12-24')
  pick('2026-12-24')
  expect(requests()).toHaveLength(1)
  expect(requests()[0].has('base_date')).toBe(false)
  expect(card().getByRole('status')).toBeEmptyDOMElement()

  pick('2026-12-16')
  await chart(PAST_1W)
  await user.click(button('1개월'))
  await chart(/^기준일 12\/16 \(수\), 1개월/)
  await user.click(screen.getByRole('checkbox', { name: /NAVER/ }))
  await chart(/3번 NAVER/)
  expect(requests().slice(1).map((q) => q.get('base_date'))).toEqual(['2026-12-16', '2026-12-16', '2026-12-16'])

  await act(() => router.navigate('/dashboard'))
  await act(() => router.navigate('/stocks'))
  await chart(/^1주/)
  expect(input()).toHaveValue('2026-12-24')
})

it('과거 기준일이면 배지, 부제, 표가 바뀌고 "현재로"로 되돌아온다', async () => {
  // 마지막 칸이 비었거나 0원이면 선 끝인 그 앞의 값을 쓴다.
  const { user } = open({ [HISTORY]: history({ '005930': [50000, 50500, null], '000660': [50000, 51000, 0] }) })
  await chart()
  expect(headers()[1]).toBe('현재가')

  pick('2026-12-16')
  await chart(PAST_1W)
  expect(card().getByText('기준일 12/16 (수) · 기간의 첫 수집 가격 대비 · 12/10 ~ 12/16 14:20')).toBeInTheDocument()
  expect(screen.getByText('현재 시세 12/24 14:20 기준')).toBeInTheDocument()
  expect(screen.getByRole('checkbox', { name: /삼성전자.*70,200원/ })).toBeInTheDocument()
  expect(headers()[1]).toBe('기간 마지막 가격')
  expect(row(/삼성전자/)).toHaveTextContent('50,500원▲ 1.00%52,000원49,000원12/10')
  expect(row(/SK하이닉스/)).toHaveTextContent('51,000원▲ 2.00%')
  await announced('기준일 12/16 (수) 차트입니다.')

  await user.click(button('현재로'))
  expect(input()).toHaveFocus()
  await chart(/^1주/)
  expect(headers()[1]).toBe('현재가')
  expect(screen.getByText('12/24 14:20 기준')).toBeInTheDocument()
  await announced('현재 기준 차트입니다.')
})

it.each(['1일', '1주'])('과거의 %s 차트는 자동으로 다시 부르지 않고, 현재로 돌아오면 다시 갱신한다', async (period) => {
  const { user, requests: all, count } = open()
  const requests = () => all().filter((q) => q.get('period') === (period === '1일' ? '1d' : '1w'))
  await chart()
  await user.click(button(period))
  await chart(new RegExp(`^${period}`))
  pick('2026-12-16')
  await chart(new RegExp(`^기준일 12/16 \\(수\\), ${period}`))
  await passMinute()
  act(() => void window.dispatchEvent(new Event('visibilitychange')))
  await waitFor(() => expect(count('/stock-prices/latest')).toBe(2))
  expect(requests()).toHaveLength(2)

  await user.click(button('현재로'))
  await waitFor(() => expect(requests()).toHaveLength(3)) // 60초가 지난 이전 자료를 새로 받는다.
  await passMinute()
  await waitFor(() => expect(requests()).toHaveLength(4))
  expect(requests()[3].has('base_date')).toBe(false)
})

it('새 기준일의 응답이 오기 전에는 부제, 안내, 표가 이전 자료를 가리킨다', async () => {
  const { user, holdHistory, queryClient } = open()
  await chart()
  await user.click(button('1일'))
  await chart(/^1일/)

  let release = holdHistory()
  pick('2026-12-19')
  expect(button('현재로')).toBeInTheDocument()
  expect(screen.getByText('현재 시세 12/24 14:20 기준')).toBeInTheDocument()
  expect(card().getByText('첫 수집 가격 대비 · 12/24 (목)')).toBeInTheDocument()
  expect((await chart(/^1일/)).closest('[aria-busy="true"]')).not.toBeNull()
  expect(screen.queryByText(OTHER_DAY)).not.toBeInTheDocument()
  expect(headers()[1]).toBe('현재가')
  expect(card().getByRole('status')).toBeEmptyDOMElement()

  await release()
  await chart(/^기준일 12\/19 \(토\), 1일/)
  expect(card().getByText('기준일 12/19 (토) · 첫 수집 가격 대비 · 12/18 (금)')).toBeInTheDocument()
  expect(card().getByText(OTHER_DAY)).toBeInTheDocument()
  expect(headers()[1]).toBe('기간 마지막 가격')
  await announced(`기준일 12/19 (토). ${OTHER_DAY}`)

  // 현재로 돌아올 때도 같다. 받아 둔 현재 자료는 지워 새로 기다리게 한다.
  queryClient.removeQueries({ queryKey: ['stock-prices', 'history'], type: 'inactive' })
  release = holdHistory()
  await user.click(button('현재로'))
  expect(screen.getByText('12/24 14:20 기준')).toBeInTheDocument()
  expect(card().getByText(OTHER_DAY)).toBeInTheDocument()
  expect(headers()[1]).toBe('기간 마지막 가격')
  await release()
  await chart(/^1일/)
  expect(screen.queryByText(OTHER_DAY)).not.toBeInTheDocument()
  expect(headers()[1]).toBe('현재가')
})

it('자료가 없던 기준일의 범례가 새 기준일을 기다리는 동안 남지 않는다', async () => {
  const { table, holdHistory } = open()
  await chart()
  table[HISTORY] = history({ '000660': [null, null, 51000], '005930': [null, null, null] })
  pick('2026-12-15')
  expect(await screen.findByText('· 이 기간에 자료 없음')).toBeInTheDocument()
  expect(screen.getByText('· 자료 부족')).toBeInTheDocument()

  table[HISTORY] = history()
  const release = holdHistory()
  pick('2026-12-16')
  expect(card().getByText(/^기준일 12\/16 \(수\) · /)).toBeInTheDocument()
  expect(screen.getByText('차트를 불러오는 중입니다.')).toBeInTheDocument()
  expect(screen.queryByText('· 이 기간에 자료 없음')).not.toBeInTheDocument()
  expect(screen.queryByText('· 자료 부족')).not.toBeInTheDocument()
  await release()
  await chart(PAST_1W)
})

it('먼저 고른 기준일의 응답이 늦게 와도 나중에 고른 기준일의 차트를 바꾸지 않는다', async () => {
  const { requests, holdHistory, queryClient } = open()
  await chart()
  const release = holdHistory('base_date=2026-12-16')
  pick('2026-12-16')
  pick('2026-12-15')
  const shown = () => ({
    chart: card().getByRole('img').getAttribute('aria-label'),
    subtitle: card().getByText(/^기준일 .* · /).textContent,
    table: screen.getByRole('table').textContent,
  })
  await chart(/^기준일 12\/15 \(화\)/)
  const before = shown()
  expect(before.subtitle).toBe('기준일 12/15 (화) · 기간의 첫 수집 가격 대비 · 12/10 ~ 12/15 14:20')

  await release()
  await waitFor(() => expect(queryClient.isFetching()).toBe(0))
  expect(requests().at(-1)!.get('base_date')).toBe('2026-12-16') // 늦은 응답이 실제로 왔다.
  expect(shown()).toEqual(before)
})

it('다른 날 안내는 자료가 짧다는 안내보다 먼저 나오고, 기준일에 자료가 있으면 없다', async () => {
  const late: Prices = [null, 50500, 51000]
  const { user } = open({ [HISTORY]: history({ '005930': late, '000660': late }, { partial: true }) })
  await chart()
  await user.click(button('1일'))
  pick('2026-12-19')
  const other = await screen.findByText(OTHER_DAY)
  const short = screen.getByText('10:42부터 수집된 자료입니다.')
  expect(other.compareDocumentPosition(short) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

  pick('2026-12-16')
  await chart(/^기준일 12\/16 \(수\), 1일/)
  expect(screen.queryByText(/에는 수집된 시세가 없어/)).not.toBeInTheDocument()
  expect(screen.getByText('10:42부터 수집된 자료입니다.')).toBeInTheDocument()
})

it('과거 기준일에 자료가 없거나 부족하면 오류가 아니라 안내로 알린다', async () => {
  const { user, table } = open()
  await chart()
  table[HISTORY] = history({}, { empty: true })
  pick('2025-03-05')
  await announced('이 기간에 수집된 자료가 없습니다.')
  expect(card().getByText('기준일 2025/3/5 (수) · 기간의 첫 수집 가격 대비')).toBeInTheDocument()
  expect(row(/삼성전자/)).toHaveTextContent('자료 없음—값 없음')
  await user.click(button('1일'))
  await announced('이 기간에 수집된 자료가 없습니다. 다른 날짜를 골라 보세요.')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()

  // 지점이 하나뿐이어도 다른 날의 자료임을 알린다.
  const one: Prices = [null, null, 51000]
  table[HISTORY] = history({ '005930': one, '000660': one })
  pick('2026-12-19')
  await announced(`${OTHER_DAY} 차트를 그릴 자료가 부족합니다. 다른 날짜를 골라 보세요.`)
  expect(row(/삼성전자/)).toHaveTextContent('51,000원—값 없음')
})

it('입력 오류가 있어도 적용 중인 차트는 그대로다', async () => {
  const { user, requests } = open()
  await chart()
  pick('2026-12-16')
  const img = await chart(PAST_1W)
  pick('2026-12-30')
  expect(screen.getByRole('alert')).toHaveTextContent('아직 오지 않은 날짜입니다.')
  expect(img).toBeInTheDocument()
  expect(img.closest('[aria-busy="true"]')).toBeNull()
  expect(card().getByText(/^기준일 12\/16 \(수\) · /)).toBeInTheDocument()
  expect(requests()).toHaveLength(2)
  await user.click(button('1개월'))
  await chart(/^기준일 12\/16 \(수\), 1개월/)
  expect(requests()[2].get('base_date')).toBe('2026-12-16')
})

it('모든 종목에 최근 시세가 없어도 체크한 종목의 과거 차트는 조회 상태를 따른다', async () => {
  const { user, table, holdHistory } = open({ [LATEST]: NO_QUOTES, [HISTORY]: history({}, { empty: true }) })
  const noQuotes = '아직 수집되지 않는 종목이라 보여줄 시세가 없습니다.'
  await screen.findByText(noQuotes)
  pick('2026-12-16')
  expect(screen.getByText(noQuotes)).toBeInTheDocument() // 체크한 종목이 없다.

  table[HISTORY] = history()
  const release = holdHistory()
  await user.click(screen.getByRole('checkbox', { name: /삼성전자/ }))
  expect(screen.getByText('차트를 불러오는 중입니다.')).toBeInTheDocument()
  expect(screen.queryByText('· 수집된 시세 없음')).not.toBeInTheDocument()
  await release()
  await chart(PAST_1W)
  expect(row(/삼성전자/)).toHaveTextContent('51,000원▲ 2.00%')

  table[HISTORY] = UNAVAILABLE
  pick('2026-12-15')
  expect(await screen.findByRole('alert')).toHaveTextContent('차트를 불러오지 못했습니다.')
})

it('최근 시세가 503이어도 과거 차트와 표가 나오고, 차트 오류는 따로 알린다', async () => {
  const { table, user, requests } = open({ [LATEST]: UNAVAILABLE })
  await chart()
  pick('2026-12-16')
  await chart(PAST_1W)
  expect(row(/삼성전자/)).toHaveTextContent('51,000원▲ 2.00%')

  table[HISTORY] = UNAVAILABLE
  pick('2026-12-15')
  await screen.findByText('차트를 불러오지 못했습니다.')
  expect(screen.getAllByRole('alert')).toHaveLength(2)
  expect(screen.queryByRole('img', { name: /수익률 비교/ })).not.toBeInTheDocument()
  table[HISTORY] = history()
  await user.click(card().getByRole('button', { name: '다시 시도' }))
  await chart(/^기준일 12\/15 \(화\)/)
  expect(requests().at(-1)!.get('base_date')).toBe('2026-12-15')
})

it('최근 시세의 갱신이 실패하면 카드의 값임을 밝힌다', async () => {
  const { table } = open()
  await chart()
  pick('2026-12-16')
  await chart(PAST_1W)
  table[LATEST] = UNAVAILABLE
  await passMinute()
  expect(await screen.findByText('새 시세를 불러오지 못했습니다. 카드는 12/24 14:20 기준 값을 보여줍니다.')).toBeInTheDocument()
})

it('다른 탭에서 지운 종목이 선택에서 빠져도 기준일을 유지한다', async () => {
  let list = WATCHLIST
  const { table, requests } = open({ 'GET /watchlist/stocks': () => [200, list] })
  await chart()
  table[HISTORY] = (req) => {
    if (!req.url.searchParams.getAll('codes').includes('000660')) return (history() as (r: typeof req) => MockReply)(req)
    list = WATCHLIST.filter((s) => s.code !== '000660')
    return [404, { detail: '관심 주식에 등록되지 않은 종목입니다.' }]
  }
  pick('2026-12-16')
  await waitFor(() => expect(requests()).toHaveLength(3))
  expect(requests()[2].getAll('codes')).toEqual(['005930'])
  expect(requests()[2].get('base_date')).toBe('2026-12-16')
  await chart(PAST_1W)
})

it('화면을 연 채 자정이 지나면 현재 기준은 새 날짜를 따라가고 고른 기준일은 그대로다', async () => {
  vi.setSystemTime(new Date('2026-12-24T23:59:30+09:00'))
  const { user, requests } = open()
  await chart()
  await passMinute()
  await waitFor(() => expect(input()).toHaveValue('2026-12-25'))
  expect(requests().every((q) => !q.has('base_date'))).toBe(true)

  vi.setSystemTime(new Date('2026-12-25T23:59:30+09:00'))
  pick('2026-12-16')
  await chart(PAST_1W)
  await passMinute()
  await waitFor(() => expect(input()).toHaveAttribute('max', '2026-12-26'))
  expect(input()).toHaveValue('2026-12-16')
  await user.click(button('현재로'))
  expect(input()).toHaveValue('2026-12-26')
})
