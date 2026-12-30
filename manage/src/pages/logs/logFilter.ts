import type { LogFilterValues, LogParams } from './types.ts'

export const EMPTY_FILTER: LogFilterValues = { level: '', dateFrom: '', dateTo: '', badFrom: false, badTo: false, q: '' }

// 서버가 받는 연도의 범위 (docs/openapi-admin.yml)
const MIN_YEAR = 2000
const MAX_YEAR = 2099

export interface DateError {
  message: string
  // 잘못된 칸
  from: boolean
  to: boolean
}

function isOutOfRange(date: string): boolean {
  if (!date) return false
  const year = Number(date.split('-')[0])
  return year < MIN_YEAR || year > MAX_YEAR
}

// 날짜 칸을 검사한다. 먼저 맞는 잘못 하나만 돌려주고, 문제가 없으면 null이다.
export function checkDates({ dateFrom, dateTo, badFrom, badTo }: LogFilterValues): DateError | null {
  if (badFrom || badTo) {
    return { message: '날짜를 끝까지 입력해 주세요.', from: badFrom, to: badTo }
  }
  const from = isOutOfRange(dateFrom)
  const to = isOutOfRange(dateTo)
  if (from || to) {
    return { message: '날짜를 확인해 주세요.', from, to }
  }
  // 'YYYY-MM-DD'는 글자 순서가 날짜 순서와 같다.
  if (dateFrom && dateTo && dateFrom > dateTo) {
    return { message: '시작일이 종료일보다 늦습니다. 날짜를 고쳐 주세요.', from: true, to: true }
  }
  return null
}

// 날짜는 고른 값을 그대로 보낸다. 한국 시간의 하루로 바꾸는 일은 서버가 한다.
export function toParams({ level, dateFrom, dateTo, q }: LogFilterValues): LogParams {
  return {
    level: level || undefined,
    date_from: dateFrom || undefined,
    date_to: dateTo || undefined,
    q: q.trim() || undefined,
  }
}

export function hasCondition(params: LogParams): boolean {
  return Object.values(params).some((value) => value !== undefined)
}
