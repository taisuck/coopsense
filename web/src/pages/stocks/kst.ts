// 날짜와 시각 표기. 브라우저 시간대와 관계없이 항상 KST(UTC+9)로 표시한다.

const HOUR = 3_600_000
const KST_OFFSET = 9 * HOUR
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토']

export interface KstTime {
  ms: number // 유닉스 시각 (ms)
  year: number
  month: number // 1~12
  date: number
  weekday: number // 0 = 일요일
  hour: number
  minute: number
  day: number // 1970-01-01부터 센 KST 날짜 수. 같은 날인지 비교할 때 쓴다.
}

export function toKst(value: string | number): KstTime {
  const ms = typeof value === 'number' ? value : new Date(value).getTime()
  // 9시간을 더한 뒤 UTC 값을 읽으면 KST가 된다.
  const d = new Date(ms + KST_OFFSET)
  return {
    ms,
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    date: d.getUTCDate(),
    weekday: d.getUTCDay(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    day: Math.floor((ms + KST_OFFSET) / (24 * HOUR)),
  }
}

// 날짜만 다룰 때는 'YYYY-MM-DD' 글자를 쓴다. 이 형식은 글자 순서가 날짜 순서와 같다.
export const kstToday = () => new Date(Date.now() + KST_OFFSET).toISOString().slice(0, 10)

// 'YYYY-MM-DD'의 KST 0시
export const parseKstDate = (date: string) => toKst(`${date}T00:00:00+09:00`)

export const thisKstYear = () => toKst(Date.now()).year

// 월요일에 시작하는 주의 번호 (1970-01-01은 목요일)
export const weekOf = (t: KstTime) => Math.floor((t.day + 3) / 7)

// 12/23. 올해가 아니면 2025/12/23
export function formatDate(t: KstTime, thisYear = thisKstYear()): string {
  return `${t.year === thisYear ? '' : `${t.year}/`}${t.month}/${t.date}`
}

// 12/23 (수)
export const formatDay = (t: KstTime, thisYear?: number) => `${formatDate(t, thisYear)} (${WEEKDAYS[t.weekday]})`

// 09:05
export const formatTime = (t: KstTime) => `${String(t.hour).padStart(2, '0')}:${String(t.minute).padStart(2, '0')}`

// 12/23 14:20
export const formatDateTime = (t: KstTime, thisYear?: number) => `${formatDate(t, thisYear)} ${formatTime(t)}`

// 3월. 1월이거나 올해가 아니면 2026년 1월
export function formatMonth(t: KstTime, thisYear = thisKstYear()): string {
  return `${t.month === 1 || t.year !== thisYear ? `${t.year}년 ` : ''}${t.month}월`
}
