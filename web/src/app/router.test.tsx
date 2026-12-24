import { act, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { authKeys } from '../shared/api/authApi.ts'
import { ME, mockApi, type MockHandler } from '../test/mockApi.ts'
import { renderRoute } from '../test/renderRoute.tsx'

describe('router', () => {
  it('로그인하지 않았으면 로그인 화면으로 보낸다', async () => {
    mockApi({ 'GET /users/me': [401, { detail: '로그인이 필요합니다.' }], 'POST /auth/refresh': [401] })
    const { router } = renderRoute('/dashboard')
    expect(await screen.findByRole('link', { name: /Google로 계속하기/ })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/login')
    expect(screen.queryByText(/만료/)).not.toBeInTheDocument()
  })

  it('로그인했으면 첫 화면은 대시보드이고 상단에 내 정보가 보인다', async () => {
    mockApi({ 'GET /users/me': [200, ME] })
    const { router } = renderRoute('/')
    expect(await screen.findByRole('heading', { name: '대시보드' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/dashboard')
    expect(screen.getByText('me@example.com')).toBeInTheDocument()
  })

  it('쓰던 중에 로그인이 만료되면 어느 화면이든 로그인 화면으로 보내고 받아 둔 자료를 비운다', async () => {
    const handlers: Record<string, MockHandler> = { 'GET /users/me': [200, ME], 'GET /api-keys': [200, []] }
    mockApi(handlers)
    const { router, queryClient } = renderRoute('/dashboard')
    await screen.findByRole('heading', { name: '대시보드' })
    queryClient.setQueryData(['private'], '자료')
    for (const key of ['GET /users/me', 'GET /api-keys', 'POST /auth/refresh']) handlers[key] = [401]
    await act(() => router.navigate('/settings/api-keys'))
    expect(await screen.findByRole('alert')).toHaveTextContent('로그인이 만료되었습니다. 다시 로그인해 주세요.')
    expect(router.state.location.pathname).toBe('/login')
    expect(queryClient.getQueryData(['private'])).toBeUndefined()
  })

  it('내 정보를 다시 확인할 때 토큰 갱신이 일시 오류면 로그인 화면으로 보내지 않고 보던 화면을 유지한다', async () => {
    const handlers: Record<string, MockHandler> = { 'GET /users/me': [200, ME] }
    const { calls } = mockApi(handlers)
    const { router, queryClient } = renderRoute('/dashboard')
    await screen.findByRole('heading', { name: '대시보드' })
    handlers['GET /users/me'] = [401]
    handlers['POST /auth/refresh'] = [503]
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: authKeys.me })
      await new Promise((resolve) => setTimeout(resolve, 20)) // 바뀐 상태로 화면을 다시 그릴 때까지 기다린다.
    })
    expect(calls.some((c) => c.path === '/auth/refresh')).toBe(true)
    expect(queryClient.getQueryState(authKeys.me)?.status).toBe('error')
    expect(router.state.location.pathname).toBe('/dashboard')
    expect(screen.getByRole('heading', { name: '대시보드' })).toBeInTheDocument()
  })

  it('프로필 메뉴에서 로그아웃하면 로그인 화면으로 간다', async () => {
    let loggedIn = true
    const { calls } = mockApi({
      'GET /users/me': () => (loggedIn ? [200, ME] : [401]),
      'POST /auth/refresh': [401],
      'POST /auth/logout': () => {
        loggedIn = false
        return [204]
      },
    })
    const { user, router } = renderRoute('/dashboard')
    await user.click(await screen.findByRole('button', { name: '프로필 메뉴' }))
    await user.click(screen.getByRole('menuitem', { name: '로그아웃' }))
    expect(calls.some((c) => c.method === 'POST' && c.path === '/auth/logout')).toBe(true)
    await screen.findByRole('link', { name: /Google로 계속하기/ })
    expect(router.state.location.pathname).toBe('/login')
  })
})
