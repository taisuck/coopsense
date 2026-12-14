import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ADMIN_ME, mockApi } from '../../test/mockApi.ts'
import { renderRoute } from '../../test/renderRoute.tsx'

const loginAsAdmin = () => mockApi({ 'GET /users/me': [200, ADMIN_ME] })

describe('SocialProvidersPage', () => {
  it('Google 연동 정보만 보여준다', async () => {
    loginAsAdmin()
    renderRoute('/settings/social')
    expect(await screen.findByRole('heading', { name: 'Google 연동 정보' })).toBeInTheDocument()
    expect(screen.getByLabelText('Redirect URI')).toHaveValue('https://admin.example.com/auth/callback/google')
    expect(screen.queryByLabelText('카카오 로그인 사용')).not.toBeInTheDocument()
  })

  it('스위치로 Google 로그인 사용 여부를 바꾼다', async () => {
    loginAsAdmin()
    const { user } = renderRoute('/settings/social')
    const google = await screen.findByLabelText('Google 로그인 사용')
    expect(google).toBeChecked()
    await user.click(google)
    expect(google).not.toBeChecked()
    expect(screen.getByText('사용 안 함')).toBeInTheDocument()
  })
})
