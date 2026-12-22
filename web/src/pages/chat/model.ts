import type { InfiniteData } from '@tanstack/react-query'
import type { ChatMessage, ChatMessagePage, ChatMessageStatus } from './types.ts'

// 화면 규칙 (docs/ui/49-mqtt-async-chat.md 4.5~4.8, 4.13)

export const QUESTION_MAX = 2000
export const QUESTION_COUNTER_FROM = 1800

// 서버와 같은 기준: 앞뒤 공백을 뺀 유니코드 코드 포인트 수 (Python len(question.strip()))
export function questionLength(text: string): number {
  return [...text.trim()].length
}

const STATUS_RANK: Record<ChatMessageStatus, number> = { queued: 0, processing: 1, completed: 2, failed: 2 }

function rank(status: ChatMessageStatus): number {
  return STATUS_RANK[status] ?? 0
}

export function isPending(message: Pick<ChatMessage, 'status'>): boolean {
  return message.status === 'queued' || message.status === 'processing'
}

export function isFinished(message: Pick<ChatMessage, 'status'>): boolean {
  return message.status === 'completed' || message.status === 'failed'
}

// 같은 id의 두 값을 합친다. 상태를 앞 단계로 되돌리지 않는다 (늦게 온 processing이 completed를 덮지 않게).
export function mergeMessage(current: ChatMessage, incoming: ChatMessage): ChatMessage {
  if (rank(incoming.status) < rank(current.status)) return current
  // 끝 상태끼리는 먼저 받은 값을 지킨다 (서버에서 끝 상태는 바뀌지 않는다).
  if (isFinished(current) && isFinished(incoming)) return current
  return incoming
}

export type HistoryData = InfiniteData<ChatMessagePage, string | null>

// ObjectId(24자리 hex)는 길이가 같아 문자열 비교로 시간순 비교가 된다.
function byIdDesc(a: ChatMessage, b: ChatMessage): number {
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0
}

// 캐시에 메시지들을 합친다. 이미 있는 id는 mergeMessage로 합치고, 없는 id는 첫(최신) 페이지에 넣는다.
// 이미 불러온 이전 기록은 버리지 않는다.
export function upsertMessages(data: HistoryData | undefined, incoming: ChatMessage[]): HistoryData | undefined {
  if (!data || data.pages.length === 0) return data
  const byId = new Map(incoming.map((m) => [m.id, m]))
  let changed = false
  const pages = data.pages.map((page) => {
    let pageChanged = false
    const items = page.items.map((m) => {
      const next = byId.get(m.id)
      if (!next) return m
      byId.delete(m.id)
      const merged = mergeMessage(m, next)
      if (merged !== m) pageChanged = true
      return merged
    })
    if (!pageChanged) return page
    changed = true
    return { ...page, items }
  })
  if (byId.size > 0) {
    changed = true
    pages[0] = { ...pages[0], items: [...byId.values(), ...pages[0].items].sort(byIdDesc) }
  }
  return changed ? { ...data, pages } : data
}

// 최신 페이지를 다시 받은 결과를 캐시에 합친다.
// 받은 페이지와 캐시가 하나도 겹치지 않고 그 사이에 더 있으면(오래 떠나 있던 경우) 캐시를 새 페이지로 바꾼다.
export function mergeLatestPage(data: HistoryData | undefined, fresh: ChatMessagePage): HistoryData {
  if (!data || data.pages.length === 0) return { pages: [fresh], pageParams: [null] }
  const known = new Set(data.pages.flatMap((p) => p.items.map((m) => m.id)))
  const overlaps = fresh.items.some((m) => known.has(m.id))
  if (!overlaps && fresh.has_more && known.size > 0) return { pages: [fresh], pageParams: [null] }
  return upsertMessages(data, fresh.items) ?? data
}

// 화면에 보일 순서(오래된 것이 위)로 펼친다.
export function flattenHistory(data: HistoryData | undefined): ChatMessage[] {
  if (!data) return []
  const seen = new Set<string>()
  const list: ChatMessage[] = []
  for (const page of data.pages) {
    for (const m of page.items) {
      if (seen.has(m.id)) continue
      seen.add(m.id)
      list.push(m)
    }
  }
  return list.reverse()
}

export function findMessage(data: HistoryData | undefined, id: string): ChatMessage | undefined {
  for (const page of data?.pages ?? []) {
    const found = page.items.find((m) => m.id === id)
    if (found) return found
  }
  return undefined
}

// 실패 문구 (모르는 값이나 null이면 기본 문구)
const FAILURE_TEXT: Record<string, string> = {
  llm_timeout: '답변을 만드는 데 시간이 너무 오래 걸려 중단했습니다. 다시 질문해 주세요.',
  llm_unavailable: '답변 서버에 연결하지 못해 답변을 만들지 못했습니다. 잠시 후 다시 질문해 주세요.',
  server_restarted: '서버가 다시 시작되어 답변을 만들지 못했습니다. 다시 질문해 주세요.',
}
export const DEFAULT_FAILURE_TEXT = '답변을 만들지 못했습니다. 다시 질문해 주세요.'

export function failureText(errorCode: string | null): string {
  return (errorCode && Object.hasOwn(FAILURE_TEXT, errorCode) && FAILURE_TEXT[errorCode]) || DEFAULT_FAILURE_TEXT
}

// 경과 시간: 1분 미만은 "1분 미만", 이후 "N분 M초". 시계가 어긋나 음수면 "1분 미만".
export function formatElapsed(fromIso: string, now: number): string {
  const seconds = Math.floor((now - Date.parse(fromIso)) / 1000)
  if (!Number.isFinite(seconds) || seconds < 60) return '1분 미만'
  return `${Math.floor(seconds / 60)}분 ${seconds % 60}초`
}

function dayKey(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`
}

// 날짜 구분선 키 (현지 시간 날짜)
export function localDayKey(iso: string): string {
  return dayKey(new Date(iso))
}

// 날짜 구분선 문구: 오늘 / 어제 / 2026년 12월 20일
export function formatDayLabel(iso: string, now: Date = new Date()): string {
  const date = new Date(iso)
  if (dayKey(date) === dayKey(now)) return '오늘'
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  if (dayKey(date) === dayKey(yesterday)) return '어제'
  return `${date.getFullYear()}년 ${date.getMonth() + 1}월 ${date.getDate()}일`
}

// 질문 시각: 오전 10:02
export function formatTime(iso: string): string {
  const date = new Date(iso)
  const hours = date.getHours()
  const minutes = String(date.getMinutes()).padStart(2, '0')
  return `${hours < 12 ? '오전' : '오후'} ${hours % 12 === 0 ? 12 : hours % 12}:${minutes}`
}

export function formatCount(n: number): string {
  return n.toLocaleString('ko-KR')
}

// "새 답변" 버튼이 포커스를 옮길 답변 요소 id
export function answerElementId(id: string): string {
  return `chat-answer-${id}`
}
