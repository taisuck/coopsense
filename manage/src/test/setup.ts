// 모든 테스트 전에 실행된다. toBeInTheDocument() 같은 DOM 검사 함수를 추가한다.
import '@testing-library/jest-dom/vitest'
import { cleanup, configure } from '@testing-library/react'
import { afterEach, vi } from 'vitest'

// 첫 화면을 그릴 때 모듈을 읽느라 1초를 넘길 수 있어 기다리는 시간을 늘린다.
configure({ asyncUtilTimeout: 3000 })

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
