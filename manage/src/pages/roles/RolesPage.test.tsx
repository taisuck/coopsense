import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ADMIN_ME, mockApi } from '../../test/mockApi.ts'
import { renderRoute } from '../../test/renderRoute.tsx'

const loginAsAdmin = () => mockApi({ 'GET /users/me': [200, ADMIN_ME] })

describe('RolesPage', () => {
  it('역할을 고르면 그 역할의 권한을 보여주고, 체크를 바꿀 수 있다', async () => {
    loginAsAdmin()
    const { user } = renderRoute('/roles')
    expect(await screen.findByLabelText('사용자 관리 생성')).toBeChecked()

    await user.click(screen.getByRole('button', { name: /^일반/ }))
    const create = screen.getByLabelText('사용자 관리 생성')
    expect(create).not.toBeChecked()

    await user.click(create)
    expect(create).toBeChecked()
  })
})
