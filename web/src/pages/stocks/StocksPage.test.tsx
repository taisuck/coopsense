import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ME, mockApi, type MockHandler, type MockReply } from '../../test/mockApi.ts'
import { renderRoute } from '../../test/renderRoute.tsx'

const WATCHLIST = [
  { id: '1', name: '삼성전자', code: '005930' },
  { id: '2', name: 'SK하이닉스', code: '000660' },
  { id: '3', name: 'NAVER', code: '035420' },
  { id: '4', name: '카카오', code: '035720' },
  { id: '5', name: '현대차', code: '005380' },
]
const AS_OF = '2026-12-23T14:20:11.482+09:00'
const TIMES = ['2026-12-18T15:20:00+09:00', '2026-12-18T15:30:00+09:00', '2026-12-21T09:10:00+09:00', '2026-12-21T09:20:00+09:00', AS_OF]
const UNAVAILABLE: MockReply = [503, { detail: '서버 원문' }]

type Item = { price: number | null; change_rate: number | null; collected_at: string | null }
const NONE: Item = { price: null, change_rate: null, collected_at: null }

function latest(overrides: Record<string, Partial<Item>> = {}, more: object = {}): MockReply {
  const items = WATCHLIST.map((s) => ({ code: s.code, price: 70200, change_rate: 1.23, collected_at: AS_OF, ...overrides[s.code] }))
  return [200, { as_of: AS_OF, delayed: false, items, ...more }]
}

type Series = { prices?: (number | null)[]; partial?: boolean }
// 요청한 종목과 기간에 맞는 응답. 따로 정하지 않은 종목은 5개 지점이 모두 있다.
function history(overrides: Record<string, Series> = {}): MockHandler {
  return ({ url }) => {
    const series = url.searchParams.getAll('codes').map((code) => {
      const { prices = [100, 101, 102, 103, 110], partial = false } = overrides[code] ?? {}
      const first = prices.findIndex((p) => p !== null)
      const none = first < 0
      return { code, prices, partial, first_at: none ? null : TIMES[first], last_at: none ? null : AS_OF, high: none ? null : 12345, low: none ? null : 90 }
    })
    return [200, { period: url.searchParams.get('period'), times: TIMES, series }]
  }
}

function open(handlers: Record<string, MockHandler> = {}) {
  const table: Record<string, MockHandler> = {
    'GET /users/me': [200, ME],
    'GET /watchlist/stocks': [200, WATCHLIST],
    'GET /stock-prices/latest': latest(),
    'GET /stock-prices/history': history(),
    ...handlers,
  }
  const api = mockApi(table)
  const count = (path: string) => api.calls.filter((c) => c.path === path).length
  // table을 바꾸면 다음 요청부터 새 응답을 준다.
  return { ...renderRoute('/stocks'), ...api, table, count }
}

const box = (name: RegExp) => screen.findByRole('checkbox', { name })
const chart = () => screen.findByRole('img', { name: /수익률 비교/ })
const lines = (img: HTMLElement, code: string) => [...img.querySelectorAll(`[data-code="${code}"] polyline`)].map((p) => p.getAttribute('points')!)
const row = (name: RegExp) => within(screen.getByRole('table')).getByRole('row', { name })
const passMinute = () => act(() => vi.advanceTimersByTimeAsync(60_500))

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-12-23T14:20:30+09:00') })
})
afterEach(() => {
  vi.useRealTimers()
})

it('1주를 기본으로 실제 시세를 카드, 차트, 표에 보여준다', async () => {
  const { calls } = open()
  expect(await chart()).toHaveAccessibleName(
    '1주 수익률 비교, 12/18부터 12/23 14:20까지. 1번 삼성전자 10.00% 상승, 2번 SK하이닉스 10.00% 상승. 자세한 값은 아래 표에 있습니다.',
  )
  expect(screen.getByRole('button', { name: '1주' })).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByText('12/23 14:20 기준')).toBeInTheDocument()
  expect(screen.queryByText(/예시 데이터/)).not.toBeInTheDocument()
  expect(await box(/삼성전자.*70,200원.*전일 대비 ▲ 1.23%/)).toBeChecked()
  expect(row(/삼성전자/)).toHaveTextContent('70,200원▲ 10.00%12,345원90원12/18')
  const request = calls.find((c) => c.path === '/stock-prices/history')!
  expect(request.url.searchParams.getAll('codes').toSorted()).toEqual(['000660', '005930'])
  expect(request.url.searchParams.get('period')).toBe('1w')
})

it('시세가 있는 처음 두 종목을 자동으로 고른다', async () => {
  open({ 'GET /stock-prices/latest': latest({ '005930': NONE }) })
  await chart()
  expect(await box(/삼성전자.*아직 수집되지 않는 종목/)).not.toBeChecked()
  expect(await box(/SK하이닉스/)).toBeChecked()
  expect(await box(/NAVER/)).toBeChecked()
  expect(screen.getByText('· 2/4 선택')).toBeInTheDocument()
})

it('최대 4개까지만 고를 수 있다', async () => {
  const { user } = open()
  await chart()
  for (const name of [/NAVER/, /카카오/, /현대차/]) await user.click(await box(name))
  expect(await box(/현대차/)).not.toBeChecked()
  expect(screen.getByText(/비교는 최대 4개까지입니다/)).toHaveAttribute('role', 'status')
  expect(screen.getByText('· 4/4 선택')).toBeInTheDocument()
})

it('시세 없는 종목을 체크해도 다른 종목의 선은 그대로다', async () => {
  const { user } = open({
    'GET /stock-prices/latest': latest({ '000660': NONE }),
    'GET /stock-prices/history': history({ '000660': { prices: [null, null, null, null, null] } }),
  })
  const before = lines(await chart(), '005930')
  await user.click(await box(/SK하이닉스/))
  await waitFor(() => expect(screen.getByRole('img', { name: /3번 SK하이닉스 수집된 시세 없음/ })).toBeInTheDocument())
  expect(lines(await chart(), '005930')).toEqual(before)
  expect(screen.getByText('· 수집된 시세 없음')).toBeInTheDocument()
  expect(row(/SK하이닉스/)).toHaveTextContent('수집된 시세 없음')
})

it('누락 구간에서 선을 나누고 같은 시각은 같은 가로 위치에 그린다', async () => {
  open({
    'GET /stock-prices/history': history({
      '005930': { prices: [100, 101, null, 103, 110] },
      '000660': { prices: [null, null, null, 200, 210], partial: true },
    }),
  })
  const img = await chart()
  const [first, second] = lines(img, '005930')
  expect(first.split(' ')).toHaveLength(2)
  const xs = (points: string) => points.split(' ').map((p) => p.split(',')[0])
  expect(xs(second)).toEqual(xs(lines(img, '000660')[0]))
  expect(screen.getByText('· 12/21부터')).toBeInTheDocument()
  expect(screen.getByText(/종목마다 수집 시작일이 다릅니다/)).toBeInTheDocument()
})

it('지점이 1개면 부족 안내를 보여준다', async () => {
  const one = { prices: [null, null, null, null, 100] }
  const { user } = open({ 'GET /stock-prices/history': history({ '005930': one, '000660': one }) })
  expect(await screen.findByText('차트를 그릴 자료가 부족합니다. 더 짧은 기간을 골라 보세요.')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: '1일' }))
  expect(await screen.findByText('차트를 그릴 자료가 부족합니다.')).toBeInTheDocument()
})

it('이 기간에만 자료가 없는 경우와 모든 종목에 시세가 없는 경우를 구분한다', async () => {
  const empty: MockHandler = ({ url }) => [
    200,
    {
      period: url.searchParams.get('period'),
      times: [],
      series: url.searchParams.getAll('codes').map((code) => ({ code, prices: [], first_at: null, last_at: null, high: null, low: null, partial: false })),
    },
  ]
  const { unmount } = open({ 'GET /stock-prices/history': empty })
  expect(await screen.findByText('이 기간에 수집된 자료가 없습니다.')).toBeInTheDocument()
  unmount()

  const none = Object.fromEntries(WATCHLIST.map((s) => [s.code, NONE]))
  const { count } = open({ 'GET /stock-prices/latest': latest(none, { as_of: null }) })
  expect(await screen.findByText('아직 수집되지 않는 종목이라 보여줄 시세가 없습니다.')).toBeInTheDocument()
  expect(screen.getByText('· 0/4 선택')).toBeInTheDocument()
  expect(count('/stock-prices/history')).toBe(0)
})

it('첫 조회가 503이면 안내하고, 다시 시도하면 모두 다시 불러온다', async () => {
  const { user, table, count } = open({ 'GET /stock-prices/latest': UNAVAILABLE, 'GET /stock-prices/history': UNAVAILABLE })
  expect(await screen.findByText('차트를 불러오지 못했습니다.')).toBeInTheDocument()
  expect(screen.getAllByRole('alert')).toHaveLength(1)
  expect(screen.getByRole('alert')).toHaveTextContent('시세를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.')
  expect(screen.queryByText(/서버 원문/)).not.toBeInTheDocument()
  expect(await box(/삼성전자/)).toBeChecked() // 목록의 처음 두 종목
  expect(count('/stock-prices/latest')).toBe(1)

  table['GET /stock-prices/latest'] = latest({ '005930': NONE })
  table['GET /stock-prices/history'] = history()
  await user.click(screen.getAllByRole('button', { name: '다시 시도' })[0])
  await chart()
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
  // 사용자가 체크를 바꾸지 않았으므로 시세가 있는 종목으로 다시 고른다.
  expect(await box(/삼성전자/)).not.toBeChecked()
  expect(await box(/NAVER/)).toBeChecked()
})

it('60초 갱신이 실패해도 값, 선택, 기간, 포커스를 유지한다', async () => {
  const { user, table, count } = open()
  await chart()
  await user.click(await box(/NAVER/))
  await screen.findByRole('img', { name: /3번 NAVER 10.00%/ })
  const before = count('/stock-prices/history')
  table['GET /stock-prices/latest'] = UNAVAILABLE
  table['GET /stock-prices/history'] = UNAVAILABLE

  await passMinute()
  expect(await screen.findByText(/새 시세를 불러오지 못했습니다. 12\/23 14:20 기준 값을 보여줍니다./)).toBeInTheDocument()
  expect(count('/stock-prices/latest')).toBe(2)
  expect(count('/stock-prices/history')).toBe(before + 1)
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(await box(/NAVER.*70,200원/)).toBeChecked()
  expect(await box(/NAVER/)).toHaveFocus()
  expect(await chart()).toBeInTheDocument()
  expect(screen.getByRole('button', { name: '1주' })).toHaveAttribute('aria-pressed', 'true')
})

it('1개월 이상은 자동으로 갱신하지 않는다', async () => {
  const { user, count } = open()
  await chart()
  await user.click(screen.getByRole('button', { name: '1개월' }))
  await screen.findByRole('img', { name: /^1개월 수익률 비교/ })
  const before = count('/stock-prices/history')
  await passMinute()
  await waitFor(() => expect(count('/stock-prices/latest')).toBe(2))
  expect(count('/stock-prices/history')).toBe(before)
})

it('탭이 가려지면 갱신을 멈추고 다시 보이면 바로 불러온다', async () => {
  const { count } = open()
  await chart()
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
  document.dispatchEvent(new Event('visibilitychange'))
  await passMinute()
  await passMinute()
  expect(count('/stock-prices/latest')).toBe(1)
  visibility.mockRestore()
  act(() => void window.dispatchEvent(new Event('visibilitychange')))
  await waitFor(() => expect(count('/stock-prices/latest')).toBe(2))
  expect(count('/stock-prices/history')).toBe(2)
})

it('수집 지연은 서버가 알려 줄 때만 표시한다', async () => {
  const old = { as_of: '2026-12-18T15:29:40+09:00' }
  const { unmount } = open({ 'GET /stock-prices/latest': latest({}, old) })
  expect(await screen.findByText('12/18 15:29 기준')).toBeInTheDocument()
  expect(screen.queryByText(/수집 지연/)).not.toBeInTheDocument()
  unmount()
  open({ 'GET /stock-prices/latest': latest({}, { delayed: true }) })
  expect(await screen.findByText(/수집 지연 · 12\/23 14:20 기준/)).toBeInTheDocument()
})

it('오래된 종목에는 수집 시각을 덧붙이고, 전일 대비율만 없으면 가격만 보여준다', async () => {
  open({ 'GET /stock-prices/latest': latest({ '005930': { change_rate: null, collected_at: '2026-12-18T15:29:40+09:00' } }) })
  const card = await box(/삼성전자.*70,200원.*12\/18 15:29 기준/)
  expect(card.closest('label')).not.toHaveTextContent('전일 대비')
})

it('토큰을 갱신해도 401이면 로그인을 안내하고 자동 갱신을 멈춘다', async () => {
  const { user, table, router, count } = open()
  await chart()
  table['GET /stock-prices/latest'] = [401]
  table['GET /stock-prices/history'] = [401]
  table['POST /auth/refresh'] = [401]
  await passMinute()
  expect(await screen.findByRole('alert')).toHaveTextContent('로그인이 만료되었습니다. 다시 로그인해 주세요.')
  const before = count('/stock-prices/latest')
  await passMinute()
  expect(count('/stock-prices/latest')).toBe(before)

  table['GET /users/me'] = [401]
  await user.click(screen.getByRole('button', { name: '다시 로그인' }))
  await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
})

it.each(['503', '네트워크 오류'])('토큰 갱신이 일시 오류(%s)면 만료로 안내하지 않고 다음 60초에 다시 부른다', async (kind) => {
  const { table, count } = open()
  await chart()
  let broken = true
  const expiring = (ok: MockHandler): MockHandler => (req) => (broken ? [401] : typeof ok === 'function' ? ok(req) : ok)
  table['GET /stock-prices/latest'] = expiring(latest({ '005930': { price: 71000 } }))
  table['GET /stock-prices/history'] = expiring(history())
  table['POST /auth/refresh'] = () => {
    if (kind === '503') return UNAVAILABLE
    throw new TypeError('Failed to fetch')
  }
  await passMinute()
  expect(count('/auth/refresh')).toBeGreaterThan(0)
  expect(await screen.findByText(/새 시세를 불러오지 못했습니다/)).toBeInTheDocument()
  expect(screen.queryByText(/로그인이 만료되었습니다/)).not.toBeInTheDocument()
  expect(lines(await chart(), '005930')).toHaveLength(1)

  broken = false
  const before = count('/stock-prices/latest')
  await passMinute()
  expect(count('/stock-prices/latest')).toBe(before + 1)
  expect(await box(/삼성전자.*71,000원/)).toBeInTheDocument()
  expect(screen.queryByText(/새 시세를 불러오지 못했습니다/)).not.toBeInTheDocument()
})

it('다른 탭에서 지운 종목이면 목록을 다시 불러와 선택에서 뺀다', async () => {
  let list = WATCHLIST
  const { count } = open({
    'GET /watchlist/stocks': () => [200, list],
    'GET /stock-prices/history': (req) => {
      if (!req.url.searchParams.getAll('codes').includes('000660')) return (history() as (r: typeof req) => MockReply)(req)
      list = WATCHLIST.filter((s) => s.code !== '000660')
      return [404, { detail: '관심 주식에 등록되지 않은 종목입니다.' }]
    },
  })
  expect(await chart()).toHaveAccessibleName(/1번 삼성전자/)
  expect(screen.queryByRole('checkbox', { name: /SK하이닉스/ })).not.toBeInTheDocument()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(count('/watchlist/stocks')).toBe(2)
})

it('목록을 다시 불러와도 404면 차트 오류로 보여준다', async () => {
  const { count } = open({ 'GET /stock-prices/history': [404, { detail: '없음' }] })
  expect(await screen.findByRole('alert')).toHaveTextContent('차트를 불러오지 못했습니다.')
  expect(count('/watchlist/stocks')).toBe(2)
})

it('시각 선택을 옮기면 그 시각의 값을 보여주고, 갱신해도 같은 시각을 가리킨다', async () => {
  const { table } = open({ 'GET /stock-prices/history': history({ '000660': { prices: [null, null, 200, 210, 220] } }) })
  await chart()
  const slider = screen.getByRole('slider', { name: '시각 선택' })
  act(() => slider.focus())
  fireEvent.change(slider, { target: { value: '1' } })
  expect(slider).toHaveAttribute('aria-valuetext', '12/18 (금) 15:30, 삼성전자 101원 ▲ 1.00%, SK하이닉스 자료 없음')

  // 새 응답에서는 맨 앞 칸이 없어져 순번이 하나 당겨진다.
  table['GET /stock-prices/history'] = (req) => {
    const [status, body] = (history() as (r: typeof req) => MockReply)(req)
    const data = body as { times: string[]; series: { prices: number[] }[] }
    return [status, { ...data, times: data.times.slice(1), series: data.series.map((s) => ({ ...s, prices: s.prices.slice(1) })) }]
  }
  await passMinute()
  await waitFor(() => expect(slider).toHaveValue('0'))
  expect(slider).toHaveFocus()
  expect(slider.getAttribute('aria-valuetext')).toMatch(/^12\/18 \(금\) 15:30, /)
})

it('기간을 바꾸는 동안 이전 차트를 흐리게 두고 버튼은 바로 바뀐다', async () => {
  const { user, fetchMock } = open()
  await chart()
  let release = () => {}
  const original = fetchMock.getMockImplementation()!
  fetchMock.mockImplementation(async (input, init) => {
    if (String(input).includes('period=3m')) await new Promise<void>((resolve) => (release = resolve))
    return original(input, init)
  })
  await user.click(screen.getByRole('button', { name: '3개월' }))
  expect(screen.getByRole('button', { name: '3개월' })).toHaveAttribute('aria-pressed', 'true')
  expect((await chart()).closest('[aria-busy="true"]')).not.toBeNull()
  expect(await chart()).toHaveAccessibleName(/^1주/)

  // 체크를 푼 종목의 선은 바로 없앤다.
  await user.click(await box(/삼성전자/))
  expect(lines(await chart(), '005930')).toHaveLength(0)
  await act(async () => release())
  await waitFor(() => expect(screen.getByRole('img', { name: /^3개월/ }).closest('[aria-busy="true"]')).toBeNull())
})

it('관심 주식이 없으면 안내를 보여준다', async () => {
  open({ 'GET /watchlist/stocks': [200, []], 'GET /stock-prices/latest': [200, { as_of: null, delayed: false, items: [] }] })
  expect(await screen.findByText('관심 주식이 없습니다. "종목 추가"를 눌러 첫 종목을 추가하세요.')).toBeInTheDocument()
  expect(screen.getByText('위에서 관심 주식을 체크하세요')).toBeInTheDocument()
})

it('access 쿠키가 없으면 토큰을 갱신해 내 목록을 받는다', async () => {
  let loggedIn = true
  const mine = WATCHLIST.slice(0, 2)
  const { user, router, table } = open({
    'GET /users/me': () => (loggedIn ? [200, ME] : [401]),
    'GET /watchlist/stocks': () => (loggedIn ? [200, mine] : [401]),
    'GET /stock-prices/latest': () => (loggedIn ? latest() : [401]) as MockReply,
    'POST /auth/refresh': () => {
      loggedIn = true
      return [200, {}]
    },
  })
  await chart()
  await user.click(screen.getByRole('link', { name: '대시보드' }))
  await waitFor(() => expect(router.state.location.pathname).toBe('/dashboard'))
  loggedIn = false
  table['GET /watchlist/stocks'] = () => (loggedIn ? [200, WATCHLIST.slice(0, 3)] : [401])
  await act(() => router.navigate('/stocks'))
  expect(await box(/NAVER/)).toBeInTheDocument()
})

it('토큰 갱신도 실패하면 관심 목록 대신 로그인을 안내한다', async () => {
  const { router, table, queryClient } = open()
  await chart()
  await act(() => router.navigate('/dashboard'))
  // 로그인 정보만 캐시에 남은 채 쿠키가 만료된 상태
  queryClient.removeQueries({ queryKey: ['watchlist'] })
  queryClient.removeQueries({ queryKey: ['stock-prices'] })
  for (const key of ['GET /users/me', 'GET /watchlist/stocks', 'POST /auth/refresh', 'GET /stock-prices/latest', 'GET /stock-prices/history']) table[key] = [401]
  await act(() => router.navigate('/stocks'))
  expect(await screen.findByRole('alert')).toHaveTextContent('로그인이 만료되었습니다.')
  await waitFor(() => expect(screen.queryByText(/불러오는 중/)).not.toBeInTheDocument())
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
})

it('갱신 중 로그인이 만료되어도 받은 차트와 표를 유지한다', async () => {
  const { user, table, count } = open()
  await chart()
  for (const key of ['GET /stock-prices/latest', 'GET /stock-prices/history', 'POST /auth/refresh']) table[key] = [401]
  await passMinute()
  expect(await screen.findByRole('alert')).toHaveTextContent('로그인이 만료되었습니다.')
  expect(lines(await chart(), '005930')).toHaveLength(1)
  expect(row(/삼성전자/)).toHaveTextContent('70,200원▲ 10.00%')
  expect(screen.queryByText(/불러오는 중/)).not.toBeInTheDocument()

  // 체크를 풀어도 남은 종목의 차트는 그대로 있다.
  await user.click(await box(/삼성전자/))
  expect(lines(await chart(), '000660')).toHaveLength(1)
  expect(lines(await chart(), '005930')).toHaveLength(0)
  // 받지 않은 기간은 이전 차트로 대신하지 않는다.
  const before = count('/stock-prices/history')
  await user.click(screen.getByRole('button', { name: '1년' }))
  expect(await screen.findByText('차트를 불러오지 못했습니다.')).toBeInTheDocument()
  expect(count('/stock-prices/history')).toBe(before)
})

it.each([
  ['기간', () => screen.getByRole('button', { name: '1개월' })],
  ['종목', () => screen.getByRole('checkbox', { name: /NAVER/ })],
])('%s을 바꾼 뒤 조회에 실패하면 이전 차트 대신 오류를 보여준다', async (_, target) => {
  const { user, table } = open()
  await chart()
  table['GET /stock-prices/history'] = UNAVAILABLE
  await user.click(target())
  expect(await screen.findByRole('alert')).toHaveTextContent('차트를 불러오지 못했습니다.')
  expect(screen.queryByRole('img', { name: /수익률 비교/ })).not.toBeInTheDocument()
})

it('기간별 시세만 503이면 카드는 그대로 두고 차트만 다시 부른다', async () => {
  const { user, table, count } = open({ 'GET /stock-prices/history': UNAVAILABLE })
  expect(await screen.findByRole('alert')).toHaveTextContent('차트를 불러오지 못했습니다.')
  expect(await box(/삼성전자.*70,200원/)).toBeChecked()
  expect(row(/삼성전자/)).toHaveTextContent('70,200원—값 없음')
  table['GET /stock-prices/history'] = history()
  await user.click(screen.getByRole('button', { name: '다시 시도' }))
  expect(await chart()).toBeInTheDocument()
  expect(count('/stock-prices/latest')).toBe(1)
})

it('형식이 틀린 코드는 요청에서 빼고 나머지 종목을 그린다', async () => {
  const { calls } = open({
    'GET /watchlist/stocks': [200, [{ id: '9', name: '이상한종목', code: 'abc' }, ...WATCHLIST]],
    // 최근 시세 조회가 실패해 목록의 처음 두 종목이 선택된다.
    'GET /stock-prices/latest': UNAVAILABLE,
  })
  expect(await chart()).toHaveAccessibleName(/1번 이상한종목 자료를 불러오지 못함, 2번 삼성전자 10.00% 상승/)
  expect(lines(await chart(), '005930')).toHaveLength(1)
  for (const call of calls.filter((c) => c.path === '/stock-prices/history')) {
    expect(call.url.searchParams.getAll('codes')).not.toContain('abc')
  }
})

it('1일 차트도 60초마다 갱신한다', async () => {
  const { user, table, count } = open()
  await chart()
  await user.click(screen.getByRole('button', { name: '1일' }))
  await screen.findByRole('img', { name: /^1일 수익률 비교.*삼성전자 10.00% 상승/ })
  const before = count('/stock-prices/history')
  table['GET /stock-prices/history'] = history({ '005930': { prices: [100, 101, 102, 103, 120] } })
  await passMinute()
  expect(await screen.findByRole('img', { name: /^1일 수익률 비교.*삼성전자 20.00% 상승/ })).toBeInTheDocument()
  expect(count('/stock-prices/history')).toBe(before + 1)
})

it('첫 가격이 0이어도 차트가 깨지지 않는다', async () => {
  open({ 'GET /stock-prices/history': history({ '005930': { prices: [0, 100, 101, 102, 110] } }) })
  const img = await chart()
  expect(img).toHaveAccessibleName(/1번 삼성전자 10.00% 상승/)
  expect(img.innerHTML).not.toMatch(/NaN|Infinity/)
})
