import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ADMIN_ME, mockApi, type MockHandler } from '../../test/mockApi.ts'
import { renderRoute } from '../../test/renderRoute.tsx'
import type { ApiKey } from './types.ts'

const DAY = 86_400_000
const iso = (offsetDays: number) => new Date(Date.now() + offsetDays * DAY).toISOString()

function makeKey(i: number, extra: Partial<ApiKey> = {}): ApiKey {
  return {
    id: String(i).padStart(24, '0'),
    user_id: ADMIN_ME.id,
    name: `키${i}`,
    prefix: `cs_live_00${i}a`,
    scopes: ['stocks:read', 'watchlist:read', 'feed:read'],
    status: 'active',
    rate_limit: { per_minute: 60 },
    expires_at: null,
    last_used_at: null,
    last_used_ip: null,
    created_at: '2026-12-01T00:00:00Z',
    revoked_at: null,
    ...extra,
  }
}

// 백엔드처럼 내 키를 기억한다. 발급하면 맨 앞에 붙고, 폐기하면 상태가 바뀐다.
function setup(initial: ApiKey[] = [], extra: Record<string, MockHandler> = {}) {
  let keys = [...initial]
  const api = mockApi({
    'GET /users/me': [200, ADMIN_ME],
    'GET /api-keys': () => [200, keys],
    'POST /api-keys': ({ body }) => {
      const { name, scopes, expires_in_days } = body as { name: string; scopes: ApiKey['scopes']; expires_in_days: number | null }
      const created = makeKey(keys.length + 1, { name, scopes, expires_at: expires_in_days ? iso(expires_in_days) : null })
      keys = [created, ...keys]
      return [201, { ...created, key: 'cs_live_SECRET_FULL_KEY' }]
    },
    ...extra,
  })
  return {
    ...api,
    revokeHandler: (id: string): [number] => {
      keys = keys.map((k) => (k.id === id ? { ...k, status: 'revoked' as const, revoked_at: iso(0) } : k))
      return [204]
    },
  }
}

function bodyRows() {
  const table = screen.getByRole('table')
  const [, body] = within(table).getAllByRole('rowgroup')
  return within(body).queryAllByRole('row')
}

describe('ApiKeysPage', () => {
  it('사이드바의 API 키 관리 메뉴로 들어온다', async () => {
    setup()
    const { user, router } = renderRoute('/dashboard')
    await user.click(await screen.findByRole('link', { name: 'API 키 관리' }))
    expect(router.state.location.pathname).toBe('/settings/api-keys')
    expect(await screen.findByRole('heading', { level: 1, name: 'API 키 관리' })).toBeInTheDocument()
    expect(await screen.findByText(/발급한 API 키가 없습니다/)).toBeInTheDocument()
  })

  it('내 키 목록과 요약을 보여준다', async () => {
    setup([
      makeKey(1, { last_used_at: iso(-1), expires_at: iso(10) }),
      makeKey(2, { status: 'revoked', revoked_at: iso(-2) }),
      makeKey(3, { expires_at: iso(-1) }),
      makeKey(4, { scopes: ['stocks:read', 'watchlist:read', 'feed:read', 'feed:write', 'agent:use'] }),
    ])
    renderRoute('/settings/api-keys')
    await waitFor(() => expect(bodyRows()).toHaveLength(4))

    const stat = (label: string) => screen.getByText(label).nextElementSibling?.textContent
    expect(stat('활성 키')).toBe('2')
    expect(stat('폐기된 키')).toBe('1')
    expect(stat('최근 사용')).toBe('1')
    expect(stat('만료 임박')).toBe('1')

    const [first, revoked, expired, full] = bodyRows()
    expect(within(first).getByText('cs_live_001a••••••••••••')).toBeInTheDocument()
    expect(within(first).getByText('읽기 전용')).toBeInTheDocument()
    expect(within(revoked).getByText('폐기됨')).toBeInTheDocument()
    expect(within(revoked).getByRole('button', { name: '키2 폐기' })).toBeDisabled()
    expect(within(expired).getByText('만료됨')).toBeInTheDocument()
    expect(within(full).getByText('전체 권한')).toBeInTheDocument()
    expect(within(full).getByText('만료 없음')).toBeInTheDocument()
  })

  it('키를 발급하면 원문 키를 한 번만 보여준다', async () => {
    const { calls } = setup()
    const { user } = renderRoute('/settings/api-keys')
    await user.click(await screen.findByRole('button', { name: 'API 키 생성' }))
    const submit = screen.getByRole('button', { name: '키 생성' })
    expect(submit).toBeDisabled()

    await user.type(screen.getByLabelText('이름'), '  운영 서버 ')
    await user.selectOptions(screen.getByLabelText('권한'), '읽기 · 쓰기')
    await user.selectOptions(screen.getByLabelText('만료'), '만료 없음')
    await user.click(submit)

    expect(await screen.findByLabelText('새 API 키')).toHaveValue('cs_live_SECRET_FULL_KEY')
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      name: '운영 서버',
      scopes: ['stocks:read', 'watchlist:read', 'feed:read', 'feed:write'],
      expires_in_days: null,
    })
    await waitFor(() => expect(bodyRows()).toHaveLength(1))
    expect(screen.queryByRole('button', { name: '키 생성' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '닫기' }))
    expect(screen.queryByLabelText('새 API 키')).not.toBeInTheDocument()
  })

  it('발급이 거절되면 사유를 보여준다', async () => {
    setup([], { 'POST /api-keys': [409, { detail: '활성 API 키는 최대 20개까지 발급할 수 있습니다.' }] })
    const { user } = renderRoute('/settings/api-keys')
    await user.click(await screen.findByRole('button', { name: 'API 키 생성' }))
    await user.type(screen.getByLabelText('이름'), '봇')
    await user.click(screen.getByRole('button', { name: '키 생성' }))
    expect(await screen.findByText('활성 API 키는 최대 20개까지 발급할 수 있습니다.')).toBeInTheDocument()
  })

  it('확인을 받은 뒤 내 키를 폐기한다', async () => {
    const holder: { revoke?: (id: string) => [number] } = {}
    const api = setup([makeKey(1)], { 'DELETE /api-keys/000000000000000000000001': () => holder.revoke!('000000000000000000000001') })
    holder.revoke = api.revokeHandler
    const { user } = renderRoute('/settings/api-keys')
    await user.click(await screen.findByRole('button', { name: '키1 폐기' }))
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveTextContent('키1')
    await user.click(within(dialog).getByRole('button', { name: '폐기' }))
    expect(await within(bodyRows()[0]).findByText('폐기됨')).toBeInTheDocument()
    expect(api.calls.some((c) => c.method === 'DELETE')).toBe(true)
  })

  it('관리자는 전체 사용자 키를 보고 강제 폐기한다', async () => {
    const other = makeKey(7, { user_id: 'b'.repeat(24), name: '다른 사람 키' })
    const { calls } = setup([], {
      'GET /admin/api-keys': [200, { items: [other], total: 1, offset: 0, limit: 20 }],
      'POST /admin/api-keys/000000000000000000000007/revoke': [204],
    })
    const { user } = renderRoute('/settings/api-keys')
    await user.click(await screen.findByRole('button', { name: '전체 사용자 키' }))
    expect(await screen.findByText(`사용자 ${'b'.repeat(24)}`)).toBeInTheDocument()
    expect(calls.find((c) => c.path === '/admin/api-keys')?.url.search).toBe('?offset=0&limit=20')

    await user.click(screen.getByRole('button', { name: '다른 사람 키 폐기' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '폐기' }))
    await waitFor(() => expect(calls.some((c) => c.path === '/admin/api-keys/000000000000000000000007/revoke')).toBe(true))
  })
})
