import { screen, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { ME, mockApi } from '../../test/mockApi.ts'
import { renderRoute } from '../../test/renderRoute.tsx'

const WATCHLIST = [
  { id: '1', name: '삼성전자', code: '005930' },
  { id: '2', name: 'SK하이닉스', code: '000660' },
  { id: '3', name: 'NAVER', code: '035420' },
  { id: '4', name: '카카오', code: '035720' },
  { id: '5', name: '현대차', code: '005380' },
]

it('관심 주식을 보여주고 처음 두 종목을 비교한다', async () => {
  mockApi({ 'GET /users/me': [200, ME], 'GET /watchlist/stocks': [200, WATCHLIST] })
  renderRoute('/stocks')

  const samsung = await screen.findByRole('checkbox', { name: /삼성전자/ })
  expect(samsung).toBeChecked()
  expect(screen.getByRole('checkbox', { name: /SK하이닉스/ })).toBeChecked()
  expect(screen.getByRole('checkbox', { name: /NAVER/ })).not.toBeChecked()
  expect(screen.getByText('· 2/4 선택')).toBeInTheDocument()

  const table = screen.getByRole('table')
  expect(within(table).getAllByRole('row')).toHaveLength(3) // 머리줄 + 2종목
})

it('최대 4개까지만 고를 수 있다', async () => {
  mockApi({ 'GET /users/me': [200, ME], 'GET /watchlist/stocks': [200, WATCHLIST] })
  const { user } = renderRoute('/stocks')

  await user.click(await screen.findByRole('checkbox', { name: /NAVER/ }))
  await user.click(screen.getByRole('checkbox', { name: /카카오/ }))
  await user.click(screen.getByRole('checkbox', { name: /현대차/ }))

  expect(screen.getByRole('checkbox', { name: /현대차/ })).not.toBeChecked()
  expect(screen.getByRole('status')).toHaveTextContent('최대 4개까지')
  expect(screen.getByText('· 4/4 선택')).toBeInTheDocument()
})

it('관심 주식이 없으면 안내를 보여준다', async () => {
  mockApi({ 'GET /users/me': [200, ME], 'GET /watchlist/stocks': [200, []] })
  renderRoute('/stocks')
  expect(await screen.findByText('관심 주식이 없습니다.')).toBeInTheDocument()
  expect(screen.getByText('위에서 관심 주식을 체크하세요')).toBeInTheDocument()
})
