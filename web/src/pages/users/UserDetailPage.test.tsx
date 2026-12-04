import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ADMIN_ME, makeUser, mockApi } from '../../test/mockApi.ts'
import { renderRoute } from '../../test/renderRoute.tsx'

const USER = {
  ...makeUser(5, { name: '정도윤' }),
  identities: [{ id: 'i'.repeat(24), provider: 'google', provider_user_id: 'g-1', email: 'user5@example.com', created_at: '2026-12-01T00:00:00Z', last_login_at: null }],
  active_session_count: 2,
  disabled_reason: null,
  updated_at: '2026-12-02T00:00:00Z',
}
const PATH = `/admin/users/${USER.id}`

describe('UserDetailPage', () => {
  it('회원 정보를 보여주고, 바뀐 값만 저장한다', async () => {
    const { calls } = mockApi({
      'GET /users/me': [200, ADMIN_ME],
      [`GET ${PATH}`]: [200, USER],
      [`PATCH ${PATH}`]: ({ body }) => [200, { ...USER, ...(body as object) }],
      [`PATCH ${PATH}/status`]: ({ body }) => [200, { ...USER, ...(body as object) }],
    })
    const { user } = renderRoute(`/users/${USER.id}`)
    expect(await screen.findByRole('heading', { level: 1, name: '정도윤' })).toBeInTheDocument()
    expect(screen.getByText('2개')).toBeInTheDocument()
    expect(screen.getByText('Google')).toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText('역할'), 'admin')
    await user.selectOptions(screen.getByLabelText('상태'), 'disabled')
    await user.type(screen.getByLabelText('비활성화 사유'), '퇴사')
    await user.click(screen.getByRole('button', { name: '저장' }))

    expect(await screen.findByText('저장했습니다.')).toBeInTheDocument()
    expect(calls.find((c) => c.method === 'PATCH' && c.path === PATH)?.body).toEqual({ role: 'admin' })
    expect(calls.find((c) => c.path === `${PATH}/status`)?.body).toEqual({ status: 'disabled', reason: '퇴사' })
  })

  it('저장이 거절되면 서버가 보낸 사유를 보여준다', async () => {
    mockApi({
      'GET /users/me': [200, ADMIN_ME],
      [`GET ${PATH}`]: [200, USER],
      [`PATCH ${PATH}`]: [409, { detail: '마지막 관리자는 변경할 수 없습니다.' }],
    })
    const { user } = renderRoute(`/users/${USER.id}`)
    const name = await screen.findByLabelText('이름')
    await user.clear(name)
    await user.type(name, '새이름')
    await user.click(screen.getByRole('button', { name: '저장' }))
    expect(await screen.findByText('마지막 관리자는 변경할 수 없습니다.')).toBeInTheDocument()
  })

  it('본인 계정은 역할과 상태를 바꾸지 못하게 한다', async () => {
    mockApi({ 'GET /users/me': [200, ADMIN_ME], [`GET /admin/users/${ADMIN_ME.id}`]: [200, { ...USER, id: ADMIN_ME.id }] })
    renderRoute(`/users/${ADMIN_ME.id}`)
    expect(await screen.findByLabelText('역할')).toBeDisabled()
    expect(screen.getByRole('button', { name: '회원 삭제' })).toBeDisabled()
  })

  it('강제 로그아웃과 회원 삭제를 한다', async () => {
    const { calls } = mockApi({
      'GET /users/me': [200, ADMIN_ME],
      [`GET ${PATH}`]: [200, USER],
      [`POST ${PATH}/revoke-tokens`]: [200, { revoked_count: 2 }],
      [`DELETE ${PATH}`]: [204],
      'GET /admin/users': [200, { items: [], total: 0, offset: 0, limit: 20 }],
      'GET /admin/users/stats': [200, { total: 0, active: 0, disabled: 0, admin_count: 0, new_today: 0, new_last_7_days: 0 }],
    })
    const { user, router } = renderRoute(`/users/${USER.id}`)
    await user.click(await screen.findByRole('button', { name: '모든 세션 로그아웃' }))
    expect(await screen.findByText('세션 2개를 로그아웃했습니다.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '회원 삭제' }))
    await user.click(await screen.findByRole('button', { name: '삭제' }))
    expect(await screen.findByRole('heading', { level: 1, name: '사용자 관리' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/users')
    expect(calls.some((c) => c.method === 'DELETE' && c.path === PATH)).toBe(true)
  })

  it('없는 회원이면 안내 문구를 보여준다', async () => {
    mockApi({ 'GET /users/me': [200, ADMIN_ME], 'GET /admin/users/nope': [404, { detail: '사용자를 찾을 수 없습니다.' }] })
    renderRoute('/users/nope')
    expect(await screen.findByText('사용자를 찾을 수 없습니다.')).toBeInTheDocument()
  })
})
