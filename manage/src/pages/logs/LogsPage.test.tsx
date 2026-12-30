import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ADMIN_ME, makeUser, mockApi, STATS, type MockHandler, type MockReply } from '../../test/mockApi.ts'
import { renderRoute } from '../../test/renderRoute.tsx'
import type { LogRead } from './types.ts'

const PATH = '/operations/logs'
const NETWORK_ERROR = '서버와 통신하지 못했습니다. 잠시 후 다시 시도해 주세요.'

const idOf = (i: number) => String(i).padStart(24, '0')

function makeLog(i: number, extra: Partial<LogRead> = {}): LogRead {
  return {
    id: idOf(i),
    source: 'api',
    level: 'WARNING',
    occurred_at: '2026-12-30T05:03:22.123Z',
    logger: 'app.routers.chat.worker',
    message: `로그 문장 ${i}`,
    location: { file: 'app/routers/chat/worker.py', line: 132, function: 'run' },
    exception: null,
    request: null,
    ...extra,
  }
}

const page = (items: LogRead[], next: string | null = null): MockReply => [200, { items, has_more: next !== null, next_before: next }]

// 두 쪽짜리 목록. 첫 쪽은 9, 8번이고 다음 쪽은 7번이다.
const twoPages: MockHandler = ({ url }) =>
  url.searchParams.get('before') === idOf(8) ? page([makeLog(7)]) : page([makeLog(9), makeLog(8)], idOf(8))

function setup(logs: MockHandler, extra: Record<string, MockHandler> = {}) {
  const handlers: Record<string, MockHandler> = { 'GET /users/me': [200, ADMIN_ME], 'GET /admin/logs': logs, ...extra }
  const { calls } = mockApi(handlers)
  // 로그 요청의 쿼리만 모은다.
  const requests = () => calls.filter((c) => c.path === '/admin/logs').map((c) => Object.fromEntries(c.url.searchParams))
  return { handlers, calls, requests }
}

const logButton = (name: RegExp | string) => screen.findByRole('button', { name: typeof name === 'string' ? new RegExp(name) : name })
const logButtons = () => within(screen.getByRole('list', { name: '로그' })).getAllByRole('button')
const filterForm = () => screen.getByRole('search', { name: '로그 필터' })
const filterReset = () => within(filterForm()).getByRole('button', { name: '초기화' })
const setDate = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })

// 필터를 늦추는 시간(300ms)이 지나도 요청이 더 가지 않는지 볼 때 쓴다.
const waitDebounce = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 450)))

describe('LogsPage', () => {
  it('1. 메뉴의 운영 › 로그로 들어온다', async () => {
    setup(page([]), {
      'GET /admin/users/stats': [200, STATS],
      'GET /admin/users': [200, { items: [makeUser(1)], total: 1, offset: 0, limit: 5 }],
    })
    const { user, router } = renderRoute('/dashboard')
    const link = await screen.findByRole('link', { name: '로그' })
    expect(link.parentElement).toHaveTextContent('운영')
    await user.click(link)
    expect(router.state.location.pathname).toBe(PATH)
    expect(await screen.findByRole('heading', { level: 1, name: '로그' })).toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: '현재 위치' })).toHaveTextContent('홈로그')
  })

  it('2. 한 건에 한국 시각, 수준, 로거 이름, 문장, 예외 종류를 보여준다', async () => {
    const exception = { type: 'httpx.ConnectError', causes: ['OSError'], frames: [], omitted_frames: 0 }
    setup(page([makeLog(1, { level: 'ERROR', exception, message: '가'.repeat(300) })]))
    renderRoute(PATH)
    const button = await logButton('상세 보기')
    for (const text of ['2026-12-30 14:03:22', 'ERROR', 'app.routers.chat.worker', 'httpx.ConnectError']) {
      expect(within(button).getByText(text)).toBeInTheDocument()
    }
    // 문장은 200자까지만 넣고, 원인은 상세에만 있다.
    expect(within(button).getByText(`${'가'.repeat(197)}...`)).toBeInTheDocument()
    expect(within(button).queryByText(/OSError/)).not.toBeInTheDocument()
    expect(screen.getByText('로그 1건을 모두 표시했습니다.')).toHaveAttribute('role', 'status')
  })

  it('3. 수준, 날짜, 검색어를 커서 없이 요청한다', async () => {
    const { requests } = setup(twoPages)
    const { user } = renderRoute(PATH)
    await user.click(await screen.findByRole('button', { name: '더 보기' }))
    await logButton('로그 문장 7')

    await user.selectOptions(screen.getByLabelText('수준'), 'ERROR')
    setDate('시작일', '2026-12-29')
    setDate('종료일', '2026-12-30')
    fireEvent.change(screen.getByLabelText('검색어'), { target: { value: '  .*(  ' } })
    await waitFor(() =>
      expect(requests().at(-1)).toEqual({ level: 'ERROR', date_from: '2026-12-29', date_to: '2026-12-30', q: '.*(', limit: '50' }),
    )
  })

  it('3-2. INFO와 DEBUG도 보여주고 고를 수 있다', async () => {
    const { requests } = setup(page([makeLog(2, { level: 'INFO' }), makeLog(1, { level: 'DEBUG' })]))
    const { user } = renderRoute(PATH)
    expect(within(await logButton('로그 문장 2')).getByText('INFO')).toBeInTheDocument()
    expect(within(await logButton('로그 문장 1')).getByText('DEBUG')).toBeInTheDocument()

    const select = screen.getByLabelText('수준')
    const names = within(select).getAllByRole('option').map((o) => o.textContent)
    expect(names).toEqual(['전체', 'DEBUG', 'INFO', 'WARNING', 'ERROR', 'CRITICAL'])
    await user.selectOptions(select, 'INFO')
    await waitFor(() => expect(requests().at(-1)).toEqual({ level: 'INFO', limit: '50' }))
  })

  it('3-1. 늦게 온 앞 조건의 응답이 새 목록을 덮지 않는다', async () => {
    setup(({ url }) => page([makeLog(url.searchParams.has('level') ? 2 : 1)]))
    // 조건이 없는 첫 요청의 응답만 붙잡아 둔다. 취소 신호도 따르지 않게 한다.
    const reply = globalThis.fetch
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
      const response = await reply(input, init)
      if (input.includes('/admin/logs') && !input.includes('level=')) await held
      return response
    })
    const { user } = renderRoute(PATH)
    await user.selectOptions(await screen.findByLabelText('수준'), 'ERROR')
    await logButton('로그 문장 2')

    release()
    await waitDebounce()
    expect(logButtons()).toHaveLength(1)
    expect(logButtons()[0]).toHaveTextContent('로그 문장 2')
  })

  it('4. 초기화는 모든 칸을 비우고 한 번만 요청한다', async () => {
    const { requests } = setup(page([makeLog(1)]))
    const { user } = renderRoute(PATH)
    await logButton('로그 문장 1')
    await user.selectOptions(screen.getByLabelText('수준'), 'ERROR')
    setDate('시작일', '2026-12-29')
    setDate('종료일', '2026-12-30')
    await user.type(screen.getByLabelText('검색어'), '채팅')
    await waitFor(() => expect(requests().at(-1)).toMatchObject({ level: 'ERROR', q: '채팅' }))
    await logButton('로그 문장 1')

    const before = requests().length
    await user.click(filterReset())
    for (const label of ['수준', '시작일', '종료일', '검색어']) expect(screen.getByLabelText(label)).toHaveValue('')
    expect(filterReset()).toHaveFocus()
    await waitDebounce()
    // 처음 조건으로 돌아와도 전에 받은 것을 쓰지 않고 다시 조회한다.
    expect(requests().slice(before)).toEqual([{ limit: '50' }])
  })

  it('5. 더 보기는 아래에 붙이고 새로 붙은 첫 로그로 초점을 옮긴다', async () => {
    const { requests } = setup(twoPages)
    const { user } = renderRoute(PATH)
    expect(await screen.findByText('로그 2건을 표시했습니다. 더 있습니다.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '더 보기' }))

    const added = await logButton('로그 문장 7')
    await waitFor(() => expect(added).toHaveFocus())
    expect(requests().at(-1)).toEqual({ before: idOf(8), limit: '50' })
    expect(logButtons()).toHaveLength(3)
    expect(logButtons()[2]).toBe(added)
    expect(screen.queryByRole('button', { name: '더 보기' })).not.toBeInTheDocument()
    expect(screen.getByText('로그 3건을 모두 표시했습니다.')).toBeInTheDocument()
  })

  it('6. 새로고침은 필터를 두고 처음 쪽만 다시 조회한다', async () => {
    const { requests } = setup(twoPages)
    const { user } = renderRoute(PATH)
    await user.selectOptions(await screen.findByLabelText('수준'), 'WARNING')
    await waitFor(() => expect(requests().at(-1)).toMatchObject({ level: 'WARNING' }))
    await user.click(await screen.findByRole('button', { name: '더 보기' }))
    await logButton('로그 문장 7')

    const before = requests().length
    await user.click(screen.getByRole('button', { name: '새로고침' }))
    await waitFor(() => expect(logButtons()).toHaveLength(2))
    await waitDebounce()
    expect(requests().slice(before)).toEqual([{ level: 'WARNING', limit: '50' }])
    expect(screen.getByLabelText('수준')).toHaveValue('WARNING')
    expect(screen.getByRole('button', { name: '새로고침' })).toHaveFocus()
  })

  it('7. 상세에 모든 항목을 보여주고, 닫으면 누른 로그로 돌아온다', async () => {
    const full = makeLog(7, {
      level: 'CRITICAL',
      message: '첫 줄\n둘째 줄',
      exception: {
        type: 'httpx.ConnectError',
        causes: ['httpcore.ConnectError', 'OSError'],
        frames: [
          { file: 'app/main.py', line: 10, function: 'call' },
          { file: 'app/core/db.py', line: 20, function: 'fail' },
        ],
        omitted_frames: 3,
      },
      request: { method: 'GET', path: '/api/v1/stocks' },
    })
    const { requests } = setup(({ url }) => (url.searchParams.has('before') ? page([full]) : page([makeLog(9), makeLog(8)], idOf(8))))
    const { user } = renderRoute(PATH)
    await user.selectOptions(await screen.findByLabelText('수준'), 'WARNING')
    await waitFor(() => expect(requests().at(-1)).toMatchObject({ level: 'WARNING' }))
    await user.click(await screen.findByRole('button', { name: '더 보기' }))
    const button = await logButton('첫 줄')
    const before = requests().length

    await user.click(button)
    const dialog = await screen.findByRole('dialog', { name: '로그 상세' })
    expect(within(dialog).getAllByRole('term').map((el) => el.textContent)).toEqual([
      '발생 시각', '수준', '출처', '로거 이름', '문장', '남긴 위치', '요청', '예외 종류', '예외 위치', '로그 ID',
    ])
    const texts = ['2026-12-30 14:03:22.123 (한국 시간)', 'CRITICAL', 'api', 'app.routers.chat.worker', 'app/routers/chat/worker.py:132 (run)']
    texts.push('GET /api/v1/stocks', 'httpx.ConnectError', '원인: httpcore.ConnectError', '원인: OSError', idOf(7), '일부 위치는 줄였습니다.')
    for (const text of texts) expect(within(dialog).getByText(text)).toBeInTheDocument()
    expect(within(dialog).getByText(/첫 줄/).textContent).toBe('첫 줄\n둘째 줄')
    // 예외가 난 곳이 마지막이다.
    expect(within(dialog).getAllByRole('listitem').map((el) => el.textContent)).toEqual(['app/main.py:10 (call)', 'app/core/db.py:20 (fail)'])

    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(button).toHaveFocus()
    expect(logButtons()).toHaveLength(3)
    expect(screen.getByLabelText('수준')).toHaveValue('WARNING')

    // 없는 항목은 이름도 없다. 키보드로도 연다.
    act(() => logButtons()[0].focus())
    await user.keyboard('{Enter}')
    const second = await screen.findByRole('dialog', { name: '로그 상세' })
    for (const name of ['요청', '예외 종류', '예외 위치']) expect(within(second).queryByText(name)).not.toBeInTheDocument()
    await user.click(within(second).getAllByRole('button', { name: '닫기' })[0])
    await waitFor(() => expect(logButtons()[0]).toHaveFocus())
    expect(requests()).toHaveLength(before)
  })

  it('8. 저장된 로그가 없을 때와 필터 결과가 없을 때를 구분한다', async () => {
    setup(page([]))
    const { user } = renderRoute(PATH)
    expect(await screen.findByText('저장된 로그가 없습니다.')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: '초기화' })).toHaveLength(1)

    await user.type(screen.getByLabelText('검색어'), '없는 글')
    expect(await screen.findByText('조건에 맞는 로그가 없습니다.')).toBeInTheDocument()
    const resets = screen.getAllByRole('button', { name: '초기화' })
    expect(resets).toHaveLength(2)
    await user.click(resets[1])
    expect(await screen.findByText('저장된 로그가 없습니다.')).toBeInTheDocument()
    expect(screen.getByLabelText('검색어')).toHaveValue('')
    expect(screen.getByText('로그 목록')).toHaveFocus()
  })

  it('9. 목록 조회에 실패하면 오류를 알리고 다시 시도할 수 있다', async () => {
    const { handlers } = setup([503, { detail: '로그를 불러올 수 없습니다.' }])
    const { user } = renderRoute(PATH)
    expect(await screen.findByRole('alert')).toHaveTextContent('로그를 불러올 수 없습니다.')

    handlers['GET /admin/logs'] = () => {
      throw new TypeError('Failed to fetch')
    }
    await user.click(screen.getByRole('button', { name: '다시 시도' }))
    expect(await screen.findByText(NETWORK_ERROR)).toBeInTheDocument()

    handlers['GET /admin/logs'] = page([makeLog(1)])
    await user.click(screen.getByRole('button', { name: '다시 시도' }))
    expect(await logButton('로그 문장 1')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByText('로그 목록')).toHaveFocus()
  })

  it('10. 더 보기에 실패해도 목록을 두고, 다시 시도하면 이어 붙인다', async () => {
    let fail = true
    const { requests } = setup((req) => (fail && req.url.searchParams.has('before') ? [503, { detail: '일시 오류' }] : (twoPages as (r: typeof req) => MockReply)(req)))
    const { user } = renderRoute(PATH)
    const more = await screen.findByRole('button', { name: '더 보기' })
    await user.click(more)
    expect(await screen.findByRole('alert')).toHaveTextContent('일시 오류')
    expect(logButtons()).toHaveLength(2)
    expect(screen.getByText('로그 2건을 표시했습니다. 더 있습니다.')).toBeInTheDocument()
    // 같은 버튼의 글자만 바뀌어 초점이 남는다.
    expect(screen.getByRole('button', { name: '다시 시도' })).toBe(more)
    expect(more).toHaveFocus()

    fail = false
    await user.click(more)
    await waitFor(() => expect(logButtons()).toHaveLength(3))
    expect(requests().at(-1)).toEqual({ before: idOf(8), limit: '50' })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await waitFor(() => expect(logButtons()[2]).toHaveFocus())
  })

  it('11. 문장의 HTML 태그는 글자로 보여준다', async () => {
    setup(page([makeLog(1, { message: '<img src=x>' })]))
    const { user } = renderRoute(PATH)
    await user.click(await logButton('<img src=x>'))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('<img src=x>')).toBeInTheDocument()
    expect(document.querySelector('img[src="x"]')).toBeNull()
  })

  it('12. 종료일은 고른 날짜 그대로 보내고, 그날 23시 59분의 로그를 보여준다', async () => {
    const { requests } = setup(page([makeLog(1, { occurred_at: '2026-12-30T14:59:00Z' })]))
    renderRoute(PATH)
    await logButton('로그 문장 1')
    setDate('종료일', '2026-12-30')
    await waitFor(() => expect(requests().at(-1)).toEqual({ date_to: '2026-12-30', limit: '50' }))
    expect(await screen.findByText('2026-12-30 23:59:00')).toBeInTheDocument()
  })

  it('13. 시작일이 더 늦으면 조회하지 않고 알리며, 고치면 조회한다', async () => {
    const { requests } = setup(page([makeLog(1)]))
    const { user } = renderRoute(PATH)
    await logButton('로그 문장 1')
    setDate('시작일', '2026-12-30')
    setDate('종료일', '2026-12-29')
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('시작일이 종료일보다 늦습니다. 날짜를 고쳐 주세요.')
    expect(screen.queryByRole('list', { name: '로그' })).not.toBeInTheDocument()
    for (const label of ['시작일', '종료일']) {
      expect(screen.getByLabelText(label)).toBeInvalid()
      expect(screen.getByLabelText(label)).toHaveAttribute('aria-describedby', alert.id)
    }
    const refresh = screen.getByRole('button', { name: '새로고침' })
    expect(refresh).toHaveAttribute('aria-disabled', 'true')
    await user.click(refresh)
    expect(requests()).toHaveLength(1)

    setDate('종료일', '2026-12-31')
    await logButton('로그 문장 1')
    expect(requests().slice(1)).toEqual([{ date_from: '2026-12-30', date_to: '2026-12-31', limit: '50' }])
    expect(screen.getByLabelText('시작일')).toBeValid()
  })

  it('13-1. 날짜를 일부만 입력했거나 연도가 범위 밖이면 조회하지 않고 그 칸만 표시한다', async () => {
    const { requests } = setup(page([makeLog(1)]))
    const { user } = renderRoute(PATH)
    await logButton('로그 문장 1')
    setDate('종료일', '0202-12-30')
    expect(await screen.findByText('날짜를 확인해 주세요.')).toBeInTheDocument()
    expect(screen.getByLabelText('종료일')).toBeInvalid()
    expect(screen.getByLabelText('시작일')).toBeValid()

    // jsdom은 일부만 입력한 날짜를 흉내 내지 못하므로 상태를 직접 바꾼다.
    const from = screen.getByLabelText('시작일')
    Object.defineProperty(from, 'validity', { configurable: true, value: { badInput: true } })
    fireEvent.blur(from)
    expect(await screen.findByText('날짜를 끝까지 입력해 주세요.')).toBeInTheDocument()
    expect(from).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByLabelText('종료일')).not.toHaveAttribute('aria-invalid')
    expect(requests()).toHaveLength(1)

    await user.click(filterReset())
    await logButton('로그 문장 1')
    // 남은 글자를 지우려고 날짜 칸을 새로 그린다.
    expect(screen.getByLabelText('시작일')).not.toBe(from)
    expect(requests().slice(1)).toEqual([{ limit: '50' }])
  })

  it('14. 권한이 없어지면(403) 화면에 남아 서버의 문구를 보여준다', async () => {
    setup([403, { detail: '관리자 권한이 필요합니다.' }])
    const { router } = renderRoute(PATH)
    expect(await screen.findByRole('alert')).toHaveTextContent('관리자 권한이 필요합니다.')
    expect(router.state.location.pathname).toBe(PATH)
  })

  it('14. 로그인이 만료되면(401) 로그인 화면으로 간다', async () => {
    const { handlers } = setup(page([makeLog(1)]))
    const { user, router } = renderRoute(PATH)
    await logButton('로그 문장 1')
    for (const key of ['GET /users/me', 'GET /admin/logs', 'POST /auth/refresh']) handlers[key] = [401]
    await user.click(screen.getByRole('button', { name: '새로고침' }))
    expect(await screen.findByText('로그인이 만료되었습니다. 다시 로그인해 주세요.')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/login')
  })

  it('14. 관리자가 아니면 로그 API를 부르지 않는다', async () => {
    const { requests } = setup(page([]), { 'GET /users/me': [200, { ...ADMIN_ME, role: 'user' }] })
    renderRoute(PATH)
    expect(await screen.findByRole('heading', { name: '관리자 권한이 필요합니다' })).toBeInTheDocument()
    expect(requests()).toHaveLength(0)
  })
})
