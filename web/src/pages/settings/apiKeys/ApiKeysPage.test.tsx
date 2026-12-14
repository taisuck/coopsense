import { screen, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { ME, mockApi } from '../../../test/mockApi.ts'
import { renderRoute } from '../../../test/renderRoute.tsx'

const KEY = {
  id: 'b'.repeat(24),
  user_id: ME.id,
  name: '개발용',
  prefix: 'cs_live_ab12',
  scopes: ['stocks:read'],
  status: 'active',
  rate_limit: { per_minute: 60 },
  expires_at: null,
  last_used_at: null,
  created_at: '2026-12-10T00:00:00Z',
  revoked_at: null,
}

it('내 키 목록을 보여준다', async () => {
  const { calls } = mockApi({ 'GET /users/me': [200, ME], 'GET /api-keys': [200, [KEY]] })
  renderRoute('/settings/api-keys')
  const row = (await screen.findByText('개발용')).closest('tr')!
  expect(within(row).getByText('cs_live_ab12••••••••')).toBeInTheDocument()
  expect(within(row).getByText('사용 안 함')).toBeInTheDocument()
  expect(calls.find((c) => c.path === '/api-keys')?.url.searchParams.get('status')).toBe('active')
  // 설정 메뉴에서 현재 화면이 표시된다.
  expect(screen.getByRole('link', { name: /API 키/ })).toHaveAttribute('aria-current', 'page')
})

it('새 키를 만들면 원문 키를 한 번 보여준다', async () => {
  const { calls } = mockApi({
    'GET /users/me': [200, ME],
    'GET /api-keys': [200, []],
    'POST /api-keys': [201, { ...KEY, name: 'n8n', key: 'cs_live_ab12_FULLSECRET' }],
  })
  const { user } = renderRoute('/settings/api-keys')
  await user.click(await screen.findByRole('button', { name: '새 키 만들기' }))
  await user.type(screen.getByLabelText(/키 이름/), 'n8n')
  await user.click(screen.getByRole('button', { name: '만들기' }))

  expect(await screen.findByText('cs_live_ab12_FULLSECRET')).toBeInTheDocument()
  const body = calls.find((c) => c.method === 'POST' && c.path === '/api-keys')?.body
  expect(body).toEqual({ name: 'n8n', scopes: ['stocks:read', 'watchlist:read', 'feed:read'], expires_in_days: null })
})

it('삭제를 확인하면 키를 폐기한다', async () => {
  const { calls } = mockApi({ 'GET /users/me': [200, ME], 'GET /api-keys': [200, [KEY]], [`DELETE /api-keys/${KEY.id}`]: [204] })
  const { user } = renderRoute('/settings/api-keys')
  await user.click(await screen.findByRole('button', { name: '개발용 키 삭제' }))
  await user.click(screen.getByRole('button', { name: '삭제' }))
  await screen.findByText('개발용') // 목록은 다시 불러온다.
  expect(calls.some((c) => c.method === 'DELETE' && c.path === `/api-keys/${KEY.id}`)).toBe(true)
})
