// 모든 테스트 전에 실행된다. toBeInTheDocument() 같은 DOM 검사 함수를 추가한다.
import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

afterEach(() => {
  cleanup()
})
