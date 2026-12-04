import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import HomePage from './HomePage.tsx'

describe('HomePage', () => {
  it('서비스 이름을 보여준다', () => {
    render(<HomePage />)
    expect(screen.getByRole('heading', { name: 'coopsense' })).toBeInTheDocument()
  })
})
