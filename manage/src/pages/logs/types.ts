// 로그 화면의 타입. API 항목은 docs/openapi-admin.yml의 LogRead, LogPage를 따른다.

// 한 번에 불러오는 건수
export const PAGE_SIZE = 50

export const LOG_LEVELS = ['DEBUG', 'INFO', 'WARNING', 'ERROR', 'CRITICAL'] as const
export type LogLevel = (typeof LOG_LEVELS)[number]

export interface LogLocation {
  file: string
  line: number
  function: string
}

export interface LogException {
  type: string
  // 바로 앞 원인이 처음이다.
  causes: string[]
  // 호출한 순서. 예외가 난 곳이 마지막이다.
  frames: LogLocation[]
  // 가운데에서 줄인 위치의 수
  omitted_frames: number
}

export interface LogRead {
  id: string
  source: string
  level: LogLevel
  occurred_at: string
  logger: string
  message: string
  location: LogLocation
  exception: LogException | null
  // 처리하지 못한 예외에만 있다.
  request: { method: string; path: string } | null
}

export interface LogPage {
  items: LogRead[]
  has_more: boolean
  next_before: string | null
}

// 조회 조건. 없는 조건은 undefined다.
export interface LogParams {
  level?: LogLevel
  date_from?: string
  date_to?: string
  q?: string
}

// 필터 칸에 입력 중인 값. 날짜를 일부만 입력하면 값은 ''이고 bad*가 참이다.
export interface LogFilterValues {
  level: LogLevel | ''
  dateFrom: string
  dateTo: string
  badFrom: boolean
  badTo: boolean
  q: string
}
