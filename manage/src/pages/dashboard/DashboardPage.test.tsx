import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ADMIN_ME, makeUser, mockApi, STATS } from '../../test/mockApi.ts'
import { renderRoute } from '../../test/renderRoute.tsx'

describe('DashboardPage', () => {
  it('통계와 최근 회원을 API에서 불러와 보여준다', async () => {
    const { calls } = mockApi({
      'GET /users/me': [200, ADMIN_ME],
      'GET /admin/users/stats': [200, { ...STATS, new_today: 7 }],
      'GET /admin/users': [200, { items: [makeUser(1, { name: '김민준' })], total: 1, offset: 0, limit: 5 }],
    })
    renderRoute('/dashboard')
    expect(await screen.findByText('7')).toBeInTheDocument()
    expect(screen.getByText('활성 2 · 비활성 1')).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: '김민준' })).toHaveLength(2)
    const sorts = calls.filter((c) => c.path === '/admin/users').map((c) => c.url.searchParams.get('sort'))
    expect(sorts).toEqual(expect.arrayContaining(['-last_login_at', '-created_at']))
  })
})
