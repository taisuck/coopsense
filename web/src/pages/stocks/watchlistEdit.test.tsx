import { act, createEvent, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ME, mockApi, type MockHandler, type MockReply } from '../../test/mockApi.ts'
import { renderRoute } from '../../test/renderRoute.tsx'

// 관심 종목 추가, 삭제, 되돌리기 (#73). 서버의 관심 목록을 흉내 내 요청에 따라 바꾼다.

const stock = (name: string, code: string) => ({ id: `s-${code}`, name, code })
const SAMSUNG = stock('삼성전자', '005930')
const HYNIX = stock('SK하이닉스', '000660')
const NAVER = stock('NAVER', '035420')
const KAKAO = stock('카카오', '035720')
const ELECTRO = stock('삼성전기', '009150')
const CT = stock('삼성물산', '028260')
const ALL = [SAMSUNG, HYNIX, NAVER, KAKAO, ELECTRO, CT]
const AS_OF = '2026-12-23T14:20:11.482+09:00'
const FAIL: MockReply = [503, { detail: '서버 원문' }]

type Stock = typeof SAMSUNG
type Reply = (req: { url: URL; body: unknown }) => MockReply

function open(initial: Stock[] = [SAMSUNG, HYNIX, NAVER, KAKAO], handlers: Record<string, MockHandler> = {}) {
  const server = { list: initial, unpriced: new Set<string>() }
  const removeReply =
    (code: string): Reply =>
    () => {
      if (!server.list.some((s) => s.code === code)) return [404, { detail: '서버 원문' }]
      server.list = server.list.filter((s) => s.code !== code)
      return [204]
    }
  const table: Record<string, MockHandler> = {
    'GET /users/me': [200, ME],
    'GET /stocks': [200, ALL],
    'GET /watchlist/stocks': () => [200, server.list],
    'POST /watchlist/stocks': ({ body }) => {
      const { code } = body as { code: string }
      if (server.list.some((s) => s.code === code)) return [409, { detail: '서버 원문' }]
      server.list = [...server.list, ALL.find((s) => s.code === code)!]
      return [204]
    },
    'GET /stock-prices/latest': () => [
      200,
      {
        as_of: server.list.length ? AS_OF : null,
        delayed: false,
        items: server.list.map(({ code }) =>
          server.unpriced.has(code)
            ? { code, price: null, change_rate: null, collected_at: null }
            : { code, price: 70200, change_rate: 1.23, collected_at: AS_OF },
        ),
      },
    ],
    'GET /stock-prices/history': ({ url }) => {
      const codes = url.searchParams.getAll('codes')
      if (codes.some((code) => !server.list.some((s) => s.code === code))) return [404, { detail: '서버 원문' }]
      const times = ['2026-12-21T09:10:00+09:00', AS_OF]
      const series = codes.map((code) => ({ code, prices: [100, 110], first_at: times[0], last_at: AS_OF, high: 110, low: 100, partial: false }))
      return [200, { period: url.searchParams.get('period'), times, series }]
    },
    ...Object.fromEntries(ALL.map((s) => [`DELETE /watchlist/stocks/${s.code}`, removeReply(s.code)])),
    ...handlers,
  }
  const api = mockApi(table)
  const count = (key: string) => api.calls.filter((c) => `${c.method} ${c.path}` === key).length

  // 이 요청의 응답을 놓아줄 때까지 붙잡는다. once면 다음 한 번만 붙잡는다.
  const hold = (key: string, once = false) => {
    let held = 0
    let release = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    const original = api.fetchMock.getMockImplementation()!
    api.fetchMock.mockImplementation(async (input, init) => {
      const response = await original(input, init)
      const path = new URL(String(input), 'http://localhost').pathname.replace('/api/v1', '')
      if (`${init?.method ?? 'GET'} ${path}` === key && (!once || held++ === 0)) await gate
      return response
    })
    return () => act(async () => release())
  }
  return { ...renderRoute('/stocks'), ...api, table, count, hold, server }
}

const box = (name: string) => screen.findByRole('checkbox', { name: new RegExp(`^${name}`) })
const noBox = (name: string) => expect(screen.queryByRole('checkbox', { name: new RegExp(`^${name}`) })).not.toBeInTheDocument()
const cards = () => screen.getAllByRole('checkbox').map((el) => el.closest<HTMLElement>('[data-code]')!.dataset.code)
const removeButton = (name: string) => screen.findByRole('button', { name: `${name} 삭제` })
const addButton = () => screen.getByRole('button', { name: '종목 추가', hidden: true })
const undoButton = () => screen.findByRole('button', { name: '되돌리기' })
const chart = () => screen.findByRole('img', { name: /수익률 비교/ })
const search = () => screen.findByRole('combobox', { name: '종목 이름 또는 코드' })
const option = (name: string) => screen.findByRole('option', { name: new RegExp(`^${name}`) })
const dialogStatus = () => within(screen.getByRole('dialog')).getByRole('status')
const dialogGone = () => waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
const passMinute = () => act(() => vi.advanceTimersByTimeAsync(60_500))

type App = ReturnType<typeof open>
async function openAdd({ user }: App, query?: string) {
  await user.click(addButton())
  const input = await search()
  if (query) await user.type(input, query)
  return input
}
const historyCodes = ({ calls }: App) => calls.filter((c) => c.path === '/stock-prices/history').map((c) => c.url.searchParams.getAll('codes'))

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-12-23T14:20:30+09:00') })
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it('전체 종목은 추가 창을 처음 열 때 한 번만 부른다', async () => {
  const app = open()
  await chart()
  expect(app.count('GET /stocks')).toBe(0)
  const input = await openAdd(app)
  expect(input).toHaveFocus()
  expect(screen.getByRole('dialog')).toHaveAccessibleName('종목 추가')
  await waitFor(() => expect(dialogStatus()).toHaveTextContent('이름의 일부나 코드를 입력하세요.'))
  await app.user.type(input, '삼성')
  expect(dialogStatus()).toHaveTextContent('검색 결과 3개')
  await app.user.keyboard('{Escape}')
  await dialogGone()
  expect(addButton()).toHaveFocus()

  // 다시 열면 검색어는 비어 있고 목록은 다시 부르지 않는다.
  expect(await openAdd(app)).toHaveValue('')
  await app.user.type(await search(), '035420')
  expect(await option('NAVER')).toHaveTextContent('등록됨')
  await app.user.clear(await search())
  await app.user.type(await search(), '없는종목')
  expect(dialogStatus()).toHaveTextContent('검색 결과가 없습니다.')
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  expect(app.count('GET /stocks')).toBe(1)
})

it('불러오는 동안 입력한 말로 다 받으면 바로 찾고, 50개까지만 보여준다', async () => {
  const many = Array.from({ length: 60 }, (_, i) => stock(`예시${i}`, String(100000 + i)))
  const app = open(undefined, { 'GET /stocks': [200, many] })
  await chart()
  const release = app.hold('GET /stocks')
  await openAdd(app, '예시')
  expect(dialogStatus()).toHaveTextContent('종목 목록을 불러오는 중입니다.')
  await release()
  await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(50))
  expect(dialogStatus()).toHaveTextContent('처음 50개만 보여줍니다. 검색어를 더 입력해 좁혀 주세요.')
})

it('고르면 한 번 추가하고 창을 연 채 맨 뒤에 카드를 만든다. 선택은 바뀌지 않는다', async () => {
  const app = open()
  await chart()
  const releasePost = app.hold('POST /watchlist/stocks')
  const releaseLatest = app.hold('GET /stock-prices/latest')
  const input = await openAdd(app, '삼성')
  const target = await option('삼성전기')
  // 같은 틱에 두 번 눌러도 요청은 한 번이다.
  act(() => {
    target.click()
    target.click()
  })
  expect(target).toHaveTextContent('추가 중')
  expect(target).toHaveAttribute('aria-disabled', 'true')
  await app.user.click(target)
  expect(app.calls.filter((c) => c.method === 'POST').map((c) => c.body)).toEqual([{ code: '009150' }])

  const before = [app.count('GET /watchlist/stocks'), app.count('GET /stock-prices/latest')]
  await releasePost()
  expect(await screen.findByText('삼성전기 종목을 추가했습니다.')).toHaveAttribute('role', 'status')
  expect(target).toHaveTextContent('등록됨')
  expect(input).toHaveFocus()
  expect(input).toHaveValue('삼성')
  expect([app.count('GET /watchlist/stocks'), app.count('GET /stock-prices/latest')]).toEqual(before.map((n) => n + 1))
  await app.user.click(target)
  expect(app.count('POST /watchlist/stocks')).toBe(1)

  // 시세를 받기 전에는 "없음"이 아니다.
  await app.user.keyboard('{Escape}')
  await dialogGone()
  expect(cards()).toEqual(['005930', '000660', '035420', '035720', '009150'])
  expect((await box('삼성전기')).closest('label')).toHaveTextContent(/^삼성전기009150$/)
  await releaseLatest()
  await waitFor(async () => expect(await box('삼성전기')).toHaveAccessibleName(/70,200원/))
  expect(await box('삼성전기')).not.toBeChecked()
  expect(screen.getByText('· 2/4 선택')).toBeInTheDocument()
})

it('여러 종목을 동시에 추가하면 요청 중 표시를 따로 한다', async () => {
  const app = open()
  await chart()
  const release = app.hold('POST /watchlist/stocks')
  await openAdd(app, '삼성')
  await app.user.click(await option('삼성전기'))
  await app.user.click(await option('삼성물산'))
  expect(await option('삼성전기')).toHaveTextContent('추가 중')
  expect(await option('삼성물산')).toHaveTextContent('추가 중')
  await release()
  await waitFor(async () => expect(await option('삼성전기')).toHaveTextContent('등록됨'))
  expect(await option('삼성물산')).toHaveTextContent('등록됨')
  expect(app.count('POST /watchlist/stocks')).toBe(2)
})

it('빈 목록에 첫 종목을 추가하면 새 시세를 받은 뒤 한 번만 자동으로 고른다', async () => {
  const app = open([])
  await screen.findByText(/"종목 추가"를 눌러 첫 종목을 추가하세요/)
  await waitFor(() => expect(app.count('GET /stock-prices/latest')).toBe(1))
  const release = app.hold('GET /stock-prices/latest')
  await openAdd(app, '삼성')
  await app.user.click(await option('삼성전기'))
  await waitFor(async () => expect(await option('삼성전기')).toHaveTextContent('등록됨'))
  expect(screen.getByRole('checkbox', { name: /^삼성전기/, hidden: true })).not.toBeChecked()
  expect(screen.queryByText(/수집된 시세 없음|수집되지 않는/)).not.toBeInTheDocument()
  await release()
  await waitFor(() => expect(screen.getByRole('checkbox', { name: /^삼성전기/, hidden: true })).toBeChecked())

  await app.user.click(await option('삼성물산'))
  await waitFor(() => expect(screen.getByRole('checkbox', { name: /^삼성물산.*70,200원/, hidden: true })).not.toBeChecked())
  expect(screen.getByText('· 1/4 선택')).toBeInTheDocument()
})

it('추가한 뒤 시세 갱신이 실패하면 —로 보이고, 빈 목록이었으면 기존 규칙으로 고른다', async () => {
  const app = open([])
  await screen.findByText(/첫 종목을 추가하세요/)
  await waitFor(() => expect(app.count('GET /stock-prices/latest')).toBe(1))
  app.table['GET /stock-prices/latest'] = FAIL
  await openAdd(app, '009150')
  await app.user.keyboard('{ArrowDown}{Enter}{Escape}')
  await dialogGone()
  await waitFor(async () => expect((await box('삼성전기')).closest('label')).toHaveTextContent('—'))
  expect(await box('삼성전기')).toBeChecked()
  expect(screen.getByText(/새 시세를 불러오지 못했습니다/)).toBeInTheDocument()
  expect(screen.queryByText(/수집된 시세 없음|수집되지 않는/)).not.toBeInTheDocument()
})

it('다른 탭에서 추가해 시세 응답에 없는 종목은 시세를 한 번 더 부른다', async () => {
  const app = open()
  await chart()
  app.server.list = [...app.server.list, CT]
  const before = app.count('GET /stock-prices/latest')
  await act(() => app.queryClient.refetchQueries({ queryKey: ['watchlist', 'stocks'] }))
  await waitFor(async () => expect(await box('삼성물산')).toHaveAccessibleName(/70,200원/))
  expect(app.count('GET /stock-prices/latest')).toBe(before + 1)
})

it('시세가 없는 종목만 있으면 약속 없이 수집되지 않는다고 안내한다', async () => {
  const app = open([])
  app.server.unpriced.add('009150')
  await screen.findByText(/첫 종목을 추가하세요/)
  await openAdd(app, '009150')
  await app.user.keyboard('{ArrowDown}{Enter}{Escape}')
  await dialogGone()
  expect(await box('삼성전기')).toHaveAccessibleName(/아직 수집되지 않는 종목/)
  expect(screen.getByText('아직 수집되지 않는 종목이라 보여줄 시세가 없습니다.')).toBeInTheDocument()
  expect(screen.queryByText(/수집되면/)).not.toBeInTheDocument()
})

it('화살표로 끝에서 반대쪽으로 돌고, 등록됨과 고르지 않은 상태의 Enter는 요청하지 않는다', async () => {
  const app = open()
  await chart()
  const input = await openAdd(app, '삼성')
  expect(input).toHaveAttribute('aria-expanded', 'true')
  await app.user.keyboard('{Enter}')
  expect(input).not.toHaveAttribute('aria-activedescendant')
  const active = () => document.getElementById(input.getAttribute('aria-activedescendant')!)
  await app.user.keyboard('{ArrowDown}')
  expect(active()).toHaveTextContent('삼성전자005930등록됨')
  expect(active()).toHaveAttribute('aria-selected', 'true')
  await app.user.keyboard('{Enter}')
  expect(app.count('POST /watchlist/stocks')).toBe(0)
  await app.user.keyboard('{ArrowUp}')
  expect(active()).toHaveTextContent('삼성물산')
  await app.user.keyboard('{ArrowDown}{ArrowDown}{Enter}')
  expect(await screen.findByText('삼성전기 종목을 추가했습니다.')).toBeInTheDocument()
  expect(active()).toHaveTextContent('삼성전기')
  await app.user.type(input, '전')
  expect(input).not.toHaveAttribute('aria-activedescendant')
})

it('한글 조합 중의 화살표, Enter, Esc는 처리하지 않는다', async () => {
  const app = open()
  await chart()
  const input = await openAdd(app, '삼성전기')
  fireEvent.keyDown(input, { key: 'ArrowDown', isComposing: true })
  expect(input).not.toHaveAttribute('aria-activedescendant')
  await app.user.keyboard('{ArrowDown}')
  fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
  fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 }) // Safari
  fireEvent.keyDown(input, { key: 'Escape', code: 'Escape', isComposing: true })
  fireEvent.keyDown(input, { key: 'Process', code: 'Escape', keyCode: 229 })
  await act(() => vi.advanceTimersByTimeAsync(1000))
  expect(screen.getByRole('dialog')).toBeInTheDocument()
  expect(app.count('POST /watchlist/stocks')).toBe(0)
  const down = createEvent.mouseDown(await option('삼성전기'))
  fireEvent(await option('삼성전기'), down)
  expect(down.defaultPrevented).toBe(true)
})

it('추가 실패는 창 안에 알리고 다시 고를 수 있다. 409는 오류가 아니다', async () => {
  const app = open()
  await chart()
  const post = app.table['POST /watchlist/stocks']
  app.table['POST /watchlist/stocks'] = FAIL
  await openAdd(app, '삼성')
  await app.user.click(await option('삼성전기'))
  expect(await screen.findByRole('alert')).toHaveTextContent('삼성전기 종목을 추가하지 못했습니다. 잠시 후 다시 시도해 주세요.')
  expect(await search()).toHaveValue('삼성')
  app.table['POST /watchlist/stocks'] = [404, { detail: '서버 원문' }]
  await app.user.click(await option('삼성전기'))
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('추가할 수 없는 종목입니다. (삼성전기)'))
  expect(screen.queryByText(/서버 원문/)).not.toBeInTheDocument()

  app.table['POST /watchlist/stocks'] = post
  app.server.list = [...app.server.list, ELECTRO] // 다른 탭에서 이미 추가했다.
  await app.user.click(await option('삼성전기'))
  expect(await screen.findByText('이미 등록된 종목입니다.')).toBeInTheDocument()
  expect(await option('삼성전기')).toHaveTextContent('등록됨')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

it('응답 전에 창을 닫으면 실패를 목록 위에 알린다', async () => {
  const app = open(undefined, { 'POST /watchlist/stocks': FAIL })
  await chart()
  const release = app.hold('POST /watchlist/stocks')
  await openAdd(app, '삼성')
  await app.user.click(await option('삼성전기'))
  await app.user.click(screen.getByRole('button', { name: '닫기' }))
  await dialogGone()
  await release()
  expect(await screen.findByRole('alert')).toHaveTextContent('삼성전기 종목을 추가하지 못했습니다.')
  await app.user.click(screen.getByRole('button', { name: '닫기' }))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(addButton()).toHaveFocus()
})

it('종목 목록을 불러오지 못하면 다시 시도할 수 있다', async () => {
  const app = open(undefined, { 'GET /stocks': FAIL })
  await chart()
  const input = await openAdd(app, '삼성')
  expect(await screen.findByRole('alert')).toHaveTextContent('종목 목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.')
  expect(dialogStatus()).toBeEmptyDOMElement()
  app.table['GET /stocks'] = [200, ALL]
  await app.user.click(screen.getByRole('button', { name: '다시 시도' }))
  expect(input).toHaveFocus()
  expect(await option('삼성전기')).toBeInTheDocument()
})

it('비교 중인 종목을 지우면 선택, 차트, 표에서 빠지고 되돌려도 선택되지 않는다', async () => {
  const app = open()
  await chart()
  for (const name of ['NAVER', '카카오']) await app.user.click(await box(name))
  expect(screen.getByText('· 4/4 선택')).toBeInTheDocument()
  await screen.findByRole('img', { name: /4번 카카오 10.00%/ })
  const release = app.hold('DELETE /watchlist/stocks/000660')
  const button = await removeButton('SK하이닉스')
  act(() => {
    button.click()
    button.click()
  })
  expect(button).toHaveAttribute('aria-disabled', 'true')
  await app.user.click(button)
  expect(app.count('DELETE /watchlist/stocks/000660')).toBe(1)
  expect(await box('SK하이닉스')).toBeChecked()
  const before = [app.count('GET /watchlist/stocks'), app.count('GET /stock-prices/latest')]
  const sent = historyCodes(app).length
  await release()

  expect(await undoButton()).toHaveFocus()
  expect(await undoButton()).toHaveAccessibleDescription('SK하이닉스 종목을 삭제했습니다.')
  expect(screen.getByText('SK하이닉스 종목을 삭제했습니다.')).toHaveAttribute('role', 'status')
  noBox('SK하이닉스')
  expect(screen.getByText('· 3/4 선택')).toBeInTheDocument()
  expect(within(screen.getByRole('table')).queryByText('SK하이닉스')).not.toBeInTheDocument()
  expect(await screen.findByRole('img', { name: /1번 삼성전자 .*2번 NAVER .*3번 카카오 / })).not.toHaveAccessibleName(/하이닉스/)
  expect([app.count('GET /watchlist/stocks'), app.count('GET /stock-prices/latest')]).toEqual(before.map((n) => n + 1))
  await passMinute()
  const later = historyCodes(app).slice(sent)
  expect(later.length).toBeGreaterThan(1)
  expect(later.flat()).not.toContain('000660')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()

  await app.user.click(await undoButton())
  expect(await box('SK하이닉스')).toHaveFocus()
  expect(cards()).toEqual(['005930', '035420', '035720', '000660'])
  expect(screen.getByText('SK하이닉스 종목을 목록 맨 뒤에 다시 추가했습니다.')).toHaveAttribute('role', 'status')
  expect(screen.queryByRole('button', { name: '되돌리기' })).not.toBeInTheDocument()
  await waitFor(async () => expect(await box('SK하이닉스')).toHaveAccessibleName(/70,200원/))
  await passMinute()
  expect(await box('SK하이닉스')).not.toBeChecked()
  expect(screen.getByText('· 3/4 선택')).toBeInTheDocument()
})

it('시세를 못 받아 임시로 고른 종목도 지웠다 되돌리면 다시 선택하지 않는다', async () => {
  const app = open([SAMSUNG], { 'GET /stock-prices/latest': FAIL })
  expect(await box('삼성전자')).toBeInTheDocument()
  await waitFor(async () => expect(await box('삼성전자')).toBeChecked())
  await app.user.click(await removeButton('삼성전자'))
  await app.user.click(await undoButton())
  expect(await box('삼성전자')).not.toBeChecked()
  app.table['GET /stock-prices/latest'] = [200, { as_of: AS_OF, delayed: false, items: [{ code: '005930', price: 1, change_rate: 1, collected_at: AS_OF }] }]
  await passMinute()
  expect(await box('삼성전자')).toHaveAccessibleName(/1원/)
  expect(await box('삼성전자')).not.toBeChecked()
})

it('이어서 지우면 나중 것만 되돌릴 수 있고, 닫으면 가까운 카드로 간다', async () => {
  const app = open()
  await chart()
  await app.user.click(await removeButton('NAVER'))
  expect(await undoButton()).toHaveAccessibleDescription(/NAVER/)
  await app.user.click(await removeButton('카카오'))
  await waitFor(async () => expect(await undoButton()).toHaveAccessibleDescription('카카오 종목을 삭제했습니다.'))
  expect(screen.queryByText('NAVER 종목을 삭제했습니다.')).not.toBeInTheDocument()
  await app.user.click(screen.getByRole('button', { name: '닫기' }))
  expect(await box('SK하이닉스')).toHaveFocus()
  expect(screen.queryByRole('button', { name: '되돌리기' })).not.toBeInTheDocument()

  await app.user.click(await removeButton('삼성전자'))
  await undoButton()
  await app.user.click(await removeButton('SK하이닉스'))
  expect(await screen.findByText('SK하이닉스 종목을 삭제했습니다.')).toBeInTheDocument()
  await app.user.click(screen.getByRole('button', { name: '닫기' }))
  expect(addButton()).toHaveFocus()
})

it('지운 종목을 추가 창에서 다시 추가하면 되돌리기 안내를 없앤다', async () => {
  const app = open()
  await chart()
  await app.user.click(await removeButton('NAVER'))
  await undoButton()
  await openAdd(app, 'naver')
  await app.user.click(await option('NAVER'))
  await waitFor(() => expect(screen.queryByText('NAVER 종목을 삭제했습니다.')).not.toBeInTheDocument())
})

it('삭제 404는 오류 없이 카드를 없애고, 떠 있던 되돌리기는 유지한다', async () => {
  const app = open()
  await chart()
  await app.user.click(await removeButton('삼성전자'))
  await undoButton()
  app.server.list = app.server.list.filter((s) => s.code !== '035420')
  await app.user.click(await removeButton('NAVER'))
  expect(await screen.findByText('이미 삭제된 종목입니다.')).toHaveAttribute('role', 'status')
  noBox('NAVER')
  expect(await box('카카오')).toHaveFocus()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(await undoButton()).toHaveAccessibleDescription(/삼성전자/)
})

it('삭제와 되돌리기가 실패하면 목록 위에 알리고 다시 할 수 있다', async () => {
  const app = open()
  await chart()
  const del = app.table['DELETE /watchlist/stocks/035420']
  app.table['DELETE /watchlist/stocks/035420'] = FAIL
  await app.user.click(await removeButton('NAVER'))
  expect(await screen.findByRole('alert')).toHaveTextContent('NAVER 종목을 삭제하지 못했습니다. 잠시 후 다시 시도해 주세요.')
  expect(await removeButton('NAVER')).toHaveFocus()
  await app.user.click(screen.getByRole('button', { name: '닫기' }))
  expect(await removeButton('NAVER')).toHaveFocus()

  app.table['DELETE /watchlist/stocks/035420'] = del
  await app.user.click(await removeButton('NAVER'))
  const post = app.table['POST /watchlist/stocks']
  app.table['POST /watchlist/stocks'] = () => {
    throw new TypeError('Failed to fetch')
  }
  await app.user.click(await undoButton())
  expect(await screen.findByRole('alert')).toHaveTextContent('NAVER 종목을 되돌리지 못했습니다. 잠시 후 다시 시도해 주세요.')
  expect(await undoButton()).toHaveFocus()

  app.table['POST /watchlist/stocks'] = post
  const release = app.hold('POST /watchlist/stocks')
  const before = app.count('POST /watchlist/stocks')
  await app.user.click(await undoButton())
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  const pending = screen.getByRole('button', { name: '되돌리는 중' })
  expect(pending).toHaveAttribute('aria-disabled', 'true')
  await app.user.click(pending)
  await release()
  expect(await box('NAVER')).toHaveFocus()
  expect(app.count('POST /watchlist/stocks')).toBe(before + 1)
})

it('삭제를 기다리는 동안 옮긴 초점은 뺏지 않는다', async () => {
  const app = open()
  await chart()
  const release = app.hold('DELETE /watchlist/stocks/035420')
  await app.user.click(await removeButton('NAVER'))
  const period = screen.getByRole('button', { name: '1개월' })
  await app.user.click(period)
  await release()
  expect(await undoButton()).toBeInTheDocument()
  expect(period).toHaveFocus()
})

const EXPIRED = '로그인이 만료되었습니다. 다시 로그인해 주세요.'

it.each(['GET /stocks', 'POST /watchlist/stocks', 'GET /stock-prices/latest'])('창이 열려 있을 때 %s가 401이면 창을 닫고 안내한다', async (key) => {
  const app = open()
  await chart()
  if (key === 'GET /stocks') app.table[key] = [401]
  await openAdd(app)
  if (key !== 'GET /stocks') {
    await app.user.type(await search(), '009150')
    await option('삼성전기')
    app.table[key] = [401]
    if (key.startsWith('POST')) await app.user.keyboard('{ArrowDown}{Enter}')
    else await passMinute()
  }
  await dialogGone()
  expect(screen.getAllByRole('alert')).toHaveLength(1)
  expect(screen.getByRole('alert')).toHaveTextContent(EXPIRED)
  expect(addButton()).toHaveFocus()
  await app.user.tab()
  const login = screen.getByRole('button', { name: '다시 로그인' })
  expect(login).toHaveFocus()
  // 만료된 동안에는 창 대신 로그인으로 안내한다.
  await app.user.click(addButton())
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(login).toHaveFocus()
  expect(await chart()).toBeInTheDocument()
})

it('삭제와 되돌리기의 401도 로그인을 안내하고, 다시 로그인되어 있으면 안내를 거둔다', async () => {
  const app = open()
  await chart()
  app.table['DELETE /watchlist/stocks/035420'] = [401]
  await app.user.click(await removeButton('NAVER'))
  expect(await screen.findByRole('alert')).toHaveTextContent(EXPIRED)
  expect(await box('NAVER')).toBeInTheDocument()
  await passMinute()
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())

  await app.user.click(await removeButton('카카오'))
  app.table['POST /watchlist/stocks'] = [401]
  await app.user.click(await undoButton())
  expect(await screen.findByRole('alert')).toHaveTextContent(EXPIRED)
  expect(await undoButton()).toBeInTheDocument()
})

it('창이 닫히거나 화면을 떠나면 visualViewport 듣기를 그만둔다', async () => {
  const viewport = Object.assign(new EventTarget(), { height: 340 })
  vi.stubGlobal('visualViewport', viewport)
  const added = vi.spyOn(viewport, 'addEventListener')
  const removed = vi.spyOn(viewport, 'removeEventListener')
  const app = open()
  await chart()
  const input = await openAdd(app)
  const panel = input.parentElement!
  expect(panel.style.getPropertyValue('--add-vh')).toBe('340px')
  viewport.height = 300
  viewport.dispatchEvent(new Event('resize'))
  expect(panel.style.getPropertyValue('--add-vh')).toBe('300px')
  await app.user.keyboard('{Escape}')
  await dialogGone()
  expect(removed).toHaveBeenCalledTimes(added.mock.calls.length)

  await openAdd(app)
  app.unmount()
  expect(removed.mock.calls).toEqual(added.mock.calls)
})

it('화면을 떠난 뒤 온 응답은 오류 없이 목록에만 반영한다', async () => {
  const consoleError = vi.spyOn(console, 'error')
  const app = open()
  await chart()
  const releaseDelete = app.hold('DELETE /watchlist/stocks/005930')
  const releasePost = app.hold('POST /watchlist/stocks')
  await app.user.click(await removeButton('삼성전자'))
  await openAdd(app, '009150')
  await app.user.keyboard('{ArrowDown}{Enter}')
  await act(() => app.router.navigate('/dashboard'))
  await releaseDelete()
  await releasePost()
  await act(() => app.router.navigate('/stocks'))
  await chart()
  await waitFor(async () => expect(await box('삼성전기')).toHaveAccessibleName(/70,200원/))
  expect(cards()).toEqual(['000660', '035420', '035720', '009150'])
  expect(screen.queryByText(/삭제했습니다/)).not.toBeInTheDocument()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(consoleError).not.toHaveBeenCalled()
})

// 최근 시세 응답. 정하지 않은 종목은 응답에 없다.
const prices = (items: Record<string, number | null>): MockReply => [
  200,
  {
    as_of: AS_OF,
    delayed: false,
    items: Object.entries(items).map(([code, price]) => ({ code, price, change_rate: price && 1, collected_at: price && AS_OF })),
  },
]
const passTime = () => act(() => vi.advanceTimersByTimeAsync(1000))

it('시세를 못 받아 임시로 고른 동안 추가한 종목은 나중에도 자동으로 고르지 않는다', async () => {
  const app = open([SAMSUNG], { 'GET /stock-prices/latest': FAIL })
  await waitFor(async () => expect(await box('삼성전자')).toBeChecked())
  app.table['GET /stock-prices/latest'] = prices({ '005930': 100, '009150': 200 })
  await openAdd(app, '009150')
  await app.user.keyboard('{ArrowDown}{Enter}{Escape}')
  await dialogGone()
  expect(await box('삼성전기.*200원')).not.toBeChecked()
  expect(await box('삼성전자.*100원')).toBeChecked()
})

it('임시로 고른 동안 지웠다 되돌린 종목은 나중에도 자동으로 고르지 않는다', async () => {
  const app = open([SAMSUNG, HYNIX, NAVER], { 'GET /stock-prices/latest': FAIL })
  await waitFor(async () => expect(await box('SK하이닉스')).toBeChecked())
  await app.user.click(await removeButton('NAVER'))
  await app.user.click(await undoButton())
  await box('NAVER')
  app.table['GET /stock-prices/latest'] = prices({ '005930': null, '000660': 100, '035420': 200 })
  await passMinute()
  expect(await box('NAVER.*200원')).not.toBeChecked()
  expect(await box('SK하이닉스')).toBeChecked()
  expect(screen.getByText('· 1/4 선택')).toBeInTheDocument()
})

it('첫 시세를 기다리는 동안 지웠다 되돌린 종목은 자동으로 고르지 않는다', async () => {
  const app = open([SAMSUNG])
  const release = app.hold('GET /stock-prices/latest')
  await app.user.click(await removeButton('삼성전자'))
  await app.user.click(await undoButton())
  await box('삼성전자')
  await release()
  expect(await box('삼성전자.*70,200원')).not.toBeChecked()
})

it('되돌리기 409는 성공으로, 404는 추가할 수 없다고 알린다', async () => {
  const app = open()
  await chart()
  await app.user.click(await removeButton('NAVER'))
  const post = app.table['POST /watchlist/stocks']
  app.table['POST /watchlist/stocks'] = [404, { detail: '서버 원문' }]
  await app.user.click(await undoButton())
  expect(await screen.findByRole('alert')).toHaveTextContent('추가할 수 없는 종목입니다. (NAVER)')
  expect(await undoButton()).toHaveFocus()
  await app.user.click(screen.getAllByRole('button', { name: '닫기' })[0])
  expect(await undoButton()).toHaveFocus()

  app.table['POST /watchlist/stocks'] = post
  app.server.list = [...app.server.list, NAVER] // 다른 탭에서 이미 되돌렸다.
  await app.user.click(await undoButton())
  expect(await box('NAVER')).toHaveFocus()
  expect(screen.getByText('NAVER 종목을 목록 맨 뒤에 다시 추가했습니다.')).toHaveAttribute('role', 'status')
  expect(screen.queryByRole('button', { name: '되돌리기' })).not.toBeInTheDocument()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(cards()).toEqual(['005930', '000660', '035720', '035420'])
})

it('시세 응답에 종목이 계속 없어도 추가 조회는 한 번만 한다', async () => {
  const app = open([SAMSUNG, HYNIX])
  await chart()
  app.table['GET /stock-prices/latest'] = prices({ '005930': 100, '000660': 100 })
  app.server.list = [...app.server.list, CT]
  const before = app.count('GET /stock-prices/latest')
  await act(() => app.queryClient.refetchQueries({ queryKey: ['watchlist', 'stocks'] }))
  await waitFor(() => expect(app.count('GET /stock-prices/latest')).toBe(before + 1))
  for (let i = 0; i < 5; i++) await passTime()
  expect(app.count('GET /stock-prices/latest')).toBe(before + 1)
  expect((await box('삼성물산')).closest('label')).toHaveTextContent(/^삼성물산028260$/)
})

it('지우기 전의 목록이 삭제 성공 뒤에 와도 종목이 되살아나지 않는다', async () => {
  const app = open()
  await chart()
  const releaseOld = app.hold('GET /watchlist/stocks', true)
  act(() => void app.queryClient.refetchQueries({ queryKey: ['watchlist', 'stocks'] }))
  const releaseNew = app.hold('GET /watchlist/stocks')
  await app.user.click(await removeButton('NAVER'))
  await undoButton()
  await releaseOld()
  await passTime()
  noBox('NAVER')
  await releaseNew()
  await passTime()
  expect(cards()).toEqual(['005930', '000660', '035720'])
})

it.each([
  ['추가', ['POST /watchlist/stocks', 'DELETE /watchlist/stocks/035420']],
  ['삭제', ['DELETE /watchlist/stocks/035420', 'POST /watchlist/stocks']],
])('추가와 삭제가 겹치고 %s 응답이 먼저 와도 둘 다 반영한다', async (_, order) => {
  const app = open()
  await chart()
  const releases = order.map((key) => app.hold(key))
  await app.user.click(await removeButton('NAVER'))
  await openAdd(app, '009150')
  await app.user.keyboard('{ArrowDown}{Enter}{Escape}')
  await dialogGone()
  for (const release of releases) {
    await release()
    await passTime()
  }
  expect(cards()).toEqual(['005930', '000660', '035720', '009150'])
  expect(await undoButton()).toHaveAccessibleDescription(/NAVER/)
  expect(await box('삼성전기.*70,200원')).not.toBeChecked()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

it.each([
  ['최근 시세와 기간별 시세가 모두', ['GET /stock-prices/latest', 'GET /stock-prices/history']],
  ['기간별 시세만', ['GET /stock-prices/history']],
])('%s 401이 된 뒤 다시 로그인해 삭제에 성공하면 안내를 거두고 갱신을 이어 간다', async (_, expired) => {
  const app = open()
  await chart()
  const keys = ['GET /stock-prices/latest', 'GET /stock-prices/history']
  const working = keys.map((key) => app.table[key])
  for (const key of expired) app.table[key] = [401]
  await passMinute()
  expect(await screen.findByRole('alert')).toHaveTextContent(EXPIRED)

  keys.forEach((key, i) => (app.table[key] = working[i]))
  await app.user.click(await removeButton('카카오'))
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
  const before = keys.map(app.count)
  await passMinute()
  await waitFor(() => expect(keys.map(app.count)).toEqual(before.map((n) => n + 1)))
})

it('401보다 먼저 시작한 요청이 늦게 성공해도 만료 안내를 유지한다', async () => {
  const app = open()
  await chart()
  const remove = app.table['DELETE /watchlist/stocks/035420']
  const releaseLatest = app.hold('GET /stock-prices/latest', true)
  const releaseDelete = app.hold('DELETE /watchlist/stocks/035720')
  act(() => void app.queryClient.refetchQueries({ queryKey: ['stock-prices', 'latest'] }))
  await app.user.click(await removeButton('카카오'))
  app.table['DELETE /watchlist/stocks/035420'] = [401]
  await app.user.click(await removeButton('NAVER'))
  expect(await screen.findByRole('alert')).toHaveTextContent(EXPIRED)
  await passTime()
  await releaseLatest()
  await passTime()
  expect(screen.getByRole('alert')).toHaveTextContent(EXPIRED)

  // 늦게 성공한 삭제도 마찬가지다. 뒤이어 부르는 시세는 붙잡아 둔다.
  const releaseNext = app.hold('GET /stock-prices/latest')
  await releaseDelete()
  await undoButton()
  await passTime()
  expect(screen.getByRole('alert')).toHaveTextContent(EXPIRED)

  // 401 뒤에 시작한 요청이 성공하면 시세를 기다리지 않고 거둔다.
  app.table['DELETE /watchlist/stocks/035420'] = remove
  await app.user.click(await removeButton('NAVER'))
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
  await releaseNext()
})

it('추가 창의 결과 영역 빈 곳을 눌러도 초점은 검색칸에 있다', async () => {
  const app = open()
  await chart()
  const input = await openAdd(app, '삼성')
  await app.user.click((await screen.findByRole('listbox')).parentElement!)
  expect(input).toHaveFocus()
})
