import { expect, it } from 'vitest'
import { formatDate, formatDateTime, formatDay, formatMonth, toKst, weekOf } from './kst.ts'

it('어떤 시간대로 적힌 시각이든 KST로 표시한다', () => {
  // UTC로는 12/22 15:30이지만 KST로는 다음 날이다.
  expect(formatDateTime(toKst('2026-12-22T15:30:00Z'), 2026)).toBe('12/23 00:30')
  expect(formatDateTime(toKst('2026-12-23T00:30:00+09:00'), 2026)).toBe('12/23 00:30')
  expect(formatDateTime(toKst('2026-12-23T15:29:58.482+09:00'), 2026)).toBe('12/23 15:29')
})

it('올해가 아닌 날짜에는 연도를 붙인다', () => {
  expect(formatDate(toKst('2025-12-24T09:00:00+09:00'), 2026)).toBe('2025/12/24')
  expect(formatDay(toKst('2026-12-07T09:00:00+09:00'), 2026)).toBe('12/7 (월)')
  expect(formatMonth(toKst('2026-03-02T09:00:00+09:00'), 2026)).toBe('3월')
  expect(formatMonth(toKst('2026-01-02T09:00:00+09:00'), 2026)).toBe('2026년 1월')
  expect(formatMonth(toKst('2025-12-24T09:00:00+09:00'), 2026)).toBe('2025년 12월')
})

it('주는 월요일에 시작한다', () => {
  const week = (date: string) => weekOf(toKst(`${date}T09:00:00+09:00`))
  expect(week('2026-12-20')).toBe(week('2026-12-14')) // 일요일과 그 주 월요일
  expect(week('2026-12-21')).toBe(week('2026-12-20') + 1)
})
