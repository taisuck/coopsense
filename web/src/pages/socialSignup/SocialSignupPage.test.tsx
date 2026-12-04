import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderRoute } from '../../test/renderRoute.tsx'

describe('SocialSignupPage', () => {
  it('약관에 동의해야 가입 승인 요청 버튼이 켜진다', async () => {
    const { user } = renderRoute('/social/signup')
    const submit = screen.getByRole('button', { name: '가입 승인 요청' })
    expect(submit).toBeDisabled()

    await user.click(screen.getByLabelText(/이용약관/))
    expect(submit).toBeEnabled()
  })
})
