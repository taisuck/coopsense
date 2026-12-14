import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { mockApi } from '../../test/mockApi.ts'
import { renderRoute } from '../../test/renderRoute.tsx'

describe('LoginPage', () => {
  it('로고와 Google 로그인 버튼 하나만 보여준다', async () => {
    mockApi({ 'GET /users/me': [401] })
    renderRoute('/login')
    expect(await screen.findByRole('link', { name: 'Google 계정으로 로그인' })).toHaveAttribute('href', '/api/v1/auth/google/login?app=manage')
    expect(screen.getByRole('heading', { level: 1, name: 'coopsense' })).toBeInTheDocument()
    expect(screen.queryByLabelText('이메일')).not.toBeInTheDocument()
    expect(screen.getAllByRole('link')).toHaveLength(1)
  })
})
