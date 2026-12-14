import { expect, it } from 'vitest'
import { formatLastUsed } from './format.ts'

it('마지막 사용 시각을 사람이 읽는 말로 바꾼다', () => {
  const now = new Date('2026-12-14T12:00:00Z')
  expect(formatLastUsed(null, now)).toBe('사용 안 함')
  expect(formatLastUsed('2026-12-14T11:57:00Z', now)).toBe('3분 전')
  expect(formatLastUsed('2026-12-14T09:00:00Z', now)).toBe('3시간 전')
  expect(formatLastUsed('2026-12-13T10:00:00Z', now)).toBe('어제')
  expect(formatLastUsed('2026-12-04T12:00:00Z', now)).toBe('10일 전')
})
