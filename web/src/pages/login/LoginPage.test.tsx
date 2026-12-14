import { screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { mockApi } from '../../test/mockApi.ts'
import { renderRoute } from '../../test/renderRoute.tsx'

it('Google 버튼은 백엔드의 구글 로그인 주소로 이동한다', async () => {
  mockApi({ 'GET /users/me': [401], 'POST /auth/refresh': [401] })
  renderRoute('/login')
  const link = await screen.findByRole('link', { name: /Google로 계속하기/ })
  expect(link).toHaveAttribute('href', '/api/v1/auth/google/login?app=web')
})
