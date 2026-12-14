import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ME, mockApi } from '../test/mockApi.ts'
import { renderRoute } from '../test/renderRoute.tsx'

describe('router', () => {
  it('로그인하지 않았으면 로그인 화면으로 보낸다', async () => {
    mockApi({ 'GET /users/me': [401, { detail: '로그인이 필요합니다.' }], 'POST /auth/refresh': [401] })
    const { router } = renderRoute('/dashboard')
    expect(await screen.findByRole('link', { name: /Google로 계속하기/ })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/login')
  })

  it('로그인했으면 첫 화면은 대시보드이고 상단에 내 정보가 보인다', async () => {
    mockApi({ 'GET /users/me': [200, ME] })
    const { router } = renderRoute('/')
    expect(await screen.findByRole('heading', { name: '대시보드' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/dashboard')
    expect(screen.getByText('me@example.com')).toBeInTheDocument()
  })

  it('프로필 메뉴에서 로그아웃하면 로그인 화면으로 간다', async () => {
    const { calls } = mockApi({ 'GET /users/me': [200, ME], 'POST /auth/logout': [204] })
    const { user, router } = renderRoute('/dashboard')
    await user.click(await screen.findByRole('button', { name: '프로필 메뉴' }))
    await user.click(screen.getByRole('menuitem', { name: '로그아웃' }))
    expect(calls.some((c) => c.method === 'POST' && c.path === '/auth/logout')).toBe(true)
    await screen.findByRole('link', { name: /Google로 계속하기/ })
    expect(router.state.location.pathname).toBe('/login')
  })
})
