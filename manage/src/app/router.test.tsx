import { act, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { authKeys } from '../shared/api/authApi.ts'
import { ADMIN_ME, makeUser, mockApi, STATS, type MockHandler } from '../test/mockApi.ts'
import { renderRoute } from '../test/renderRoute.tsx'

const list = { items: [makeUser(1)], total: 1, offset: 0, limit: 5 }

describe('라우팅과 로그인 확인', () => {
  it('로그인하지 않았으면 로그인 화면으로 보낸다', async () => {
    mockApi({ 'GET /users/me': [401, { detail: '로그인이 필요합니다.' }], 'POST /auth/refresh': [401] })
    const { router } = renderRoute('/dashboard')
    expect(await screen.findByRole('link', { name: 'Google 계정으로 로그인' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/login')
    expect(screen.queryByText(/만료/)).not.toBeInTheDocument()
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

  it('처음 들어올 때 토큰 갱신이 일시 오류면 로그인 화면 대신 오류를 안내하고, 다시 시도하면 화면을 보여준다', async () => {
    const handlers: Record<string, MockHandler> = {
      'GET /users/me': [401],
      'POST /auth/refresh': [503],
      'GET /admin/users/stats': [200, STATS],
      'GET /admin/users': [200, list],
    }
    mockApi(handlers)
    const { user, router } = renderRoute('/dashboard')
    expect(await screen.findByRole('alert')).toHaveTextContent('로그인 정보를 확인하지 못했습니다.')
    expect(router.state.location.pathname).toBe('/dashboard')

    handlers['GET /users/me'] = [200, ADMIN_ME]
    await user.click(screen.getByRole('button', { name: '다시 시도' }))
    expect(await screen.findByRole('heading', { level: 1, name: '대시보드' })).toBeInTheDocument()
  })

  it.each([
    ['일시 오류(503)면 보던 화면을 유지한다', 503, '/dashboard'],
    ['만료(401)면 로그인 화면으로 보낸다', 401, '/login'],
  ])('내 정보를 다시 확인할 때 토큰 갱신이 %s', async (_, status, path) => {
    const handlers: Record<string, MockHandler> = {
      'GET /users/me': [200, ADMIN_ME],
      'GET /admin/users/stats': [200, STATS],
      'GET /admin/users': [200, list],
    }
    const { calls } = mockApi(handlers)
    const { router, queryClient } = renderRoute('/dashboard')
    await screen.findByRole('heading', { level: 1, name: '대시보드' })
    handlers['GET /users/me'] = [401]
    handlers['POST /auth/refresh'] = [status]
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: authKeys.me })
      await new Promise((resolve) => setTimeout(resolve, 20)) // 바뀐 상태로 화면을 다시 그릴 때까지 기다린다.
    })
    expect(calls.some((c) => c.path === '/auth/refresh')).toBe(true)
    expect(router.state.location.pathname).toBe(path)
    expect(screen.queryByRole('heading', { level: 1, name: '대시보드' }) !== null).toBe(path === '/dashboard')
  })

  it('쓰던 중에 로그인이 만료되면 어느 화면이든 로그인 화면으로 보내고 받아 둔 자료를 비운다', async () => {
    const handlers: Record<string, MockHandler> = {
      'GET /users/me': [200, ADMIN_ME],
      'GET /admin/users/stats': [200, STATS],
      'GET /admin/users': [200, list],
    }
    mockApi(handlers)
    const { router, queryClient } = renderRoute('/dashboard')
    await screen.findByRole('heading', { level: 1, name: '대시보드' })
    queryClient.setQueryData(['private'], '자료')
    for (const key of ['GET /users/me', 'GET /stocks', 'GET /watchlist/stocks', 'POST /auth/refresh']) handlers[key] = [401]
    await act(() => router.navigate('/stocks/watchlist'))
    expect(await screen.findByRole('alert')).toHaveTextContent('로그인이 만료되었습니다. 다시 로그인해 주세요.')
    expect(router.state.location.pathname).toBe('/login')
    expect(queryClient.getQueryData(['private'])).toBeUndefined()
  })

  it('쓰던 중 요청이 권한 부족(403)이면 이동하지 않고 그 화면에서 오류를 보여준다', async () => {
    const { calls } = mockApi({
      'GET /users/me': [200, ADMIN_ME],
      'GET /admin/users/stats': [403, { detail: '관리자 권한이 필요합니다.' }],
      'GET /admin/users': [200, list],
    })
    const { router } = renderRoute('/dashboard')
    expect(await screen.findByText('관리자 권한이 필요합니다.')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/dashboard')
    expect(calls.some((c) => c.path === '/auth/refresh')).toBe(false)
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
