import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ADMIN_ME, mockApi, type MockHandler } from '../../test/mockApi.ts'
import { renderRoute } from '../../test/renderRoute.tsx'

const stock = (i: number, name: string, code: string) => ({ id: String(i).padStart(24, '0'), name, code })

const STOCKS = [
  stock(1, '삼성전자', '005930'),
  stock(2, '삼성전자우', '005935'),
  stock(3, 'SK하이닉스', '000660'),
  stock(4, '에코프로', '086520'),
  stock(5, '에코프로비엠', '247540'),
  stock(6, '카카오', '035720'),
  stock(7, 'NAVER', '035420'),
]

// 백엔드처럼 관심주식을 기억하고, 같은 코드는 409로 막는다.
function setup(initial: string[] = [], extra: Record<string, MockHandler> = {}) {
  const codes = [...initial]
  const api = mockApi({
    'GET /users/me': [200, ADMIN_ME],
    'GET /stocks': [200, STOCKS],
    'GET /watchlist/stocks': () => [200, codes.map((c) => STOCKS.find((s) => s.code === c))],
    'POST /watchlist/stocks': ({ body }) => {
      const { code } = body as { code: string }
      if (codes.includes(code)) return [409, { detail: '이미 관심 주식에 등록된 종목입니다.' }]
      codes.push(code)
      return [204]
    },
    ...Object.fromEntries(
      STOCKS.map((s) => [
        `DELETE /watchlist/stocks/${s.code}`,
        (): [number, unknown?] => {
          const i = codes.indexOf(s.code)
          if (i < 0) return [404, { detail: '관심 주식에 등록되지 않은 종목입니다.' }]
          codes.splice(i, 1)
          return [204]
        },
      ]),
    ),
    ...extra,
  })
  return { ...api, codes }
}

function bodyRows() {
  const [, body] = screen.getAllByRole('rowgroup')
  return within(body).queryAllByRole('row')
}

describe('WatchlistPage', () => {
  it('사이드바의 주식 › 관심주식 메뉴로 들어온다', async () => {
    setup()
    const { user, router } = renderRoute('/dashboard')
    await user.click(await screen.findByRole('link', { name: '관심주식' }))
    expect(router.state.location.pathname).toBe('/stocks/watchlist')
    expect(await screen.findByRole('heading', { level: 1, name: '관심주식' })).toBeInTheDocument()
  })

  it('등록된 종목이 없으면 안내 문구를 보여준다', async () => {
    setup()
    renderRoute('/stocks/watchlist')
    expect(await screen.findByText(/등록된 관심주식이 없습니다/)).toBeInTheDocument()
  })

  it('최근 등록한 종목부터 5개씩 나눠 보여준다', async () => {
    setup(['005930', '000660', '086520', '247540', '035720', '035420'])
    const { user } = renderRoute('/stocks/watchlist')
    expect(await screen.findByText('1–5 / 전체 6종목')).toBeInTheDocument()
    expect(within(bodyRows()[0]).getByText('NAVER')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '2' }))
    expect(screen.getByText('6–6 / 전체 6종목')).toBeInTheDocument()
    expect(bodyRows()).toHaveLength(1)
    expect(within(bodyRows()[0]).getByText('삼성전자')).toBeInTheDocument()
  })

  it('종목을 검색해 고르고 관심주식으로 등록한다', async () => {
    const { calls } = setup(['005930'])
    const { user } = renderRoute('/stocks/watchlist')
    const search = await screen.findByRole('combobox', { name: '한국투자증권 종목 검색' })
    const addButton = screen.getByRole('button', { name: '관심주식으로 등록' })
    expect(addButton).toBeDisabled()

    await user.type(search, '삼성')
    const listbox = screen.getByRole('listbox')
    // 이미 등록한 종목은 고를 수 없다.
    expect(within(listbox).getByRole('option', { name: /삼성전자 005930/ })).toHaveAttribute('aria-disabled', 'true')
    expect(within(listbox).getAllByRole('option')).toHaveLength(2)

    await user.click(within(listbox).getByRole('option', { name: /삼성전자우/ }))
    expect(search).toHaveValue('삼성전자우 (005935)')
    await user.click(addButton)

    expect(await screen.findByText('삼성전자우을(를) 관심주식으로 등록했습니다.')).toBeInTheDocument()
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ code: '005935' })
    await waitFor(() => expect(bodyRows()).toHaveLength(2))
    expect(within(bodyRows()[0]).getByText('삼성전자우')).toBeInTheDocument()
    expect(search).toHaveValue('')
  })

  it('코드로도 찾고, 키보드로 골라 등록한다', async () => {
    setup()
    const { user } = renderRoute('/stocks/watchlist')
    const search = await screen.findByRole('combobox', { name: '한국투자증권 종목 검색' })
    await user.type(search, '0006')
    await user.keyboard('{ArrowDown}{Enter}')
    expect(search).toHaveValue('SK하이닉스 (000660)')
    await user.keyboard('{Enter}')
    expect(await screen.findByText('SK하이닉스을(를) 관심주식으로 등록했습니다.')).toBeInTheDocument()
  })

  it('검색 결과가 없으면 알려준다', async () => {
    setup()
    const { user } = renderRoute('/stocks/watchlist')
    await user.type(await screen.findByRole('combobox', { name: '한국투자증권 종목 검색' }), '없는종목')
    expect(screen.getByText('검색 결과가 없습니다.')).toBeInTheDocument()
  })

  it('서버가 등록을 거절하면 사유를 보여준다', async () => {
    setup([], { 'POST /watchlist/stocks': [404, { detail: '주식을 찾을 수 없습니다.' }] })
    const { user } = renderRoute('/stocks/watchlist')
    await user.type(await screen.findByRole('combobox', { name: '한국투자증권 종목 검색' }), '카카오')
    await user.click(screen.getByRole('option', { name: /카카오/ }))
    await user.click(screen.getByRole('button', { name: '관심주식으로 등록' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('주식을 찾을 수 없습니다.')
    expect(screen.getByRole('combobox', { name: '한국투자증권 종목 검색' })).toHaveValue('카카오 (035720)')
  })

  it('목록에서 종목을 삭제한다', async () => {
    const { calls, codes } = setup(['005930', '000660'])
    const { user } = renderRoute('/stocks/watchlist')
    await user.click(await screen.findByRole('button', { name: 'SK하이닉스 삭제' }))

    expect(await screen.findByText('SK하이닉스을(를) 관심주식에서 삭제했습니다.')).toBeInTheDocument()
    expect(calls.some((c) => c.method === 'DELETE' && c.path === '/watchlist/stocks/000660')).toBe(true)
    await waitFor(() => expect(bodyRows()).toHaveLength(1))
    expect(within(bodyRows()[0]).getByText('삼성전자')).toBeInTheDocument()
    expect(codes).toEqual(['005930'])
  })

  it('마지막 종목을 삭제하면 안내 문구를 보여준다', async () => {
    setup(['005930'])
    const { user } = renderRoute('/stocks/watchlist')
    await user.click(await screen.findByRole('button', { name: '삼성전자 삭제' }))
    expect(await screen.findByText(/등록된 관심주식이 없습니다/)).toBeInTheDocument()
  })

  it('서버가 삭제를 거절하면 사유를 보여준다', async () => {
    setup(['005930'], { 'DELETE /watchlist/stocks/005930': [404, { detail: '관심 주식에 등록되지 않은 종목입니다.' }] })
    const { user } = renderRoute('/stocks/watchlist')
    await user.click(await screen.findByRole('button', { name: '삼성전자 삭제' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('관심 주식에 등록되지 않은 종목입니다.')
  })
})
