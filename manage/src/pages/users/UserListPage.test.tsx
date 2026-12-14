import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { ADMIN_ME, makeUser, mockApi, STATS } from '../../test/mockApi.ts'
import { renderRoute } from '../../test/renderRoute.tsx'
import { useUserFilterStore } from './stores/useUserFilterStore.ts'

const USERS = [makeUser(1, { name: '김민준' }), makeUser(2, { name: '이서연', status: 'disabled' }), makeUser(3, { name: '박지훈', role: 'admin' })]

// 백엔드처럼 status, role, q로 거른다.
function setup(extra: Parameters<typeof mockApi>[0] = {}) {
  return mockApi({
    'GET /users/me': [200, ADMIN_ME],
    'GET /admin/users/stats': [200, STATS],
    'GET /admin/users': ({ url }) => {
      const p = url.searchParams
      const items = USERS.filter(
        (u) =>
          (!p.get('status') || u.status === p.get('status')) &&
          (!p.get('role') || u.role === p.get('role')) &&
          (!p.get('q') || `${u.name}${u.email}`.includes(p.get('q')!)),
      )
      return [200, { items, total: items.length, offset: 0, limit: 20 }]
    },
    ...extra,
  })
}

function bodyRows() {
  const [, body] = screen.getAllByRole('rowgroup')
  return within(body).queryAllByRole('row')
}

describe('UserListPage', () => {
  afterEach(() => {
    useUserFilterStore.getState().reset()
  })

  it('목록과 통계를 불러오고, 상태 탭으로 거른다', async () => {
    const { calls } = setup()
    const { user } = renderRoute('/users')
    expect(await screen.findByText('김민준')).toBeInTheDocument()
    expect(bodyRows()).toHaveLength(3)

    await user.click(screen.getByRole('button', { name: /^비활성/ }))
    await waitFor(() => expect(bodyRows()).toHaveLength(1))
    expect(calls.at(-1)?.url.searchParams.get('status')).toBe('disabled')
  })

  it('검색어와 역할로 거르고, 맞는 사람이 없으면 안내 문구를 보여준다', async () => {
    const { calls } = setup()
    const { user } = renderRoute('/users')
    await screen.findByText('김민준')
    await user.selectOptions(screen.getByLabelText('역할 필터'), 'admin')
    await waitFor(() => expect(bodyRows()).toHaveLength(1))

    await user.type(screen.getByLabelText('사용자 검색'), '없는사람')
    expect(await screen.findByText('조건에 맞는 사용자가 없습니다.')).toBeInTheDocument()
    expect(calls.at(-1)?.url.searchParams.get('q')).toBe('없는사람')
  })

  it('선택한 회원을 일괄 비활성화하고, 실패한 사유를 보여준다', async () => {
    const { calls } = setup({
      'POST /admin/users/bulk-status': ({ body }) => {
        const ids = (body as { user_ids: string[] }).user_ids
        return [200, { updated: ids.slice(1), failed: [{ user_id: ids[0], reason: '본인 계정은 변경할 수 없습니다.' }] }]
      },
    })
    const { user } = renderRoute('/users')
    await screen.findByText('김민준')
    await user.click(screen.getByLabelText('전체 선택'))
    expect(screen.getByText('3명 선택')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '비활성화' }))
    expect(await screen.findByText(/1명은 바꾸지 못했습니다: 본인 계정은 변경할 수 없습니다/)).toBeInTheDocument()
    const bulk = calls.find((c) => c.path === '/admin/users/bulk-status')
    expect(bulk?.body).toEqual({ user_ids: USERS.map((u) => u.id), status: 'disabled' })
  })

  it('목록을 불러오지 못하면 오류를 보여준다', async () => {
    mockApi({ 'GET /users/me': [200, ADMIN_ME], 'GET /admin/users/stats': [200, STATS], 'GET /admin/users': [500, { detail: '서버 오류' }] })
    renderRoute('/users')
    expect(await screen.findByText('서버 오류')).toBeInTheDocument()
  })
})
