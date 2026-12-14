import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ADMIN_ME, makeUser, mockApi, STATS } from '../test/mockApi.ts'
import { renderRoute } from '../test/renderRoute.tsx'

const list = { items: [makeUser(1)], total: 1, offset: 0, limit: 5 }

describe('라우팅과 로그인 확인', () => {
  it('로그인하지 않았으면 로그인 화면으로 보낸다', async () => {
    mockApi({ 'GET /users/me': [401, { detail: '로그인이 필요합니다.' }], 'POST /auth/refresh': [401] })
    const { router } = renderRoute('/dashboard')
    expect(await screen.findByRole('link', { name: 'Google 계정으로 로그인' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/login')
  })

  it('access 토큰이 만료되면 refresh 후 다시 요청한다', async () => {
    let meCalls = 0
    const { calls } = mockApi({
      'GET /users/me': () => (++meCalls === 1 ? [401, { detail: '만료' }] : [200, ADMIN_ME]),
      'POST /auth/refresh': [204],
      'GET /admin/users/stats': [200, STATS],
      'GET /admin/users': [200, list],
    })
    renderRoute('/dashboard')
    expect(await screen.findByRole('heading', { level: 1, name: '대시보드' })).toBeInTheDocument()
    expect(calls.filter((c) => c.path === '/auth/refresh')).toHaveLength(1)
  })

  it('관리자가 아니면 권한 안내를 보여준다', async () => {
    mockApi({ 'GET /users/me': [200, { ...ADMIN_ME, role: 'user' }] })
    renderRoute('/dashboard')
    expect(await screen.findByRole('heading', { name: '관리자 권한이 필요합니다' })).toBeInTheDocument()
  })

  it('관리자는 대시보드를 보고, 사이드바에 내 정보와 현재 메뉴를 표시한다', async () => {
    mockApi({ 'GET /users/me': [200, ADMIN_ME], 'GET /admin/users/stats': [200, STATS], 'GET /admin/users': [200, list] })
    const { router } = renderRoute('/')
    expect(await screen.findByRole('heading', { level: 1, name: '대시보드' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/dashboard')
    expect(screen.getByRole('link', { name: '대시보드' })).toHaveClass('active')
    expect(screen.getByText('admin@example.com')).toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: '현재 위치' })).toHaveTextContent('대시보드')
  })

  it('로그아웃하면 서버에 알리고 로그인 화면으로 간다', async () => {
    let loggedIn = true
    const { calls } = mockApi({
      'GET /users/me': () => (loggedIn ? [200, ADMIN_ME] : [401]),
      'POST /auth/refresh': [401],
      'POST /auth/logout': () => {
        loggedIn = false
        return [204]
      },
      'GET /admin/users/stats': [200, STATS],
      'GET /admin/users': [200, list],
    })
    const { user, router } = renderRoute('/dashboard')
    await user.click(await screen.findByRole('button', { name: '로그아웃' }))
    expect(await screen.findByRole('link', { name: 'Google 계정으로 로그인' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/login')
    expect(calls.some((c) => c.method === 'POST' && c.path === '/auth/logout')).toBe(true)
  })
})
