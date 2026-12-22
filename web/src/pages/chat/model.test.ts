import { describe, expect, it } from 'vitest'
import {
  failureText,
  flattenHistory,
  formatDayLabel,
  formatElapsed,
  formatTime,
  mergeLatestPage,
  mergeMessage,
  questionLength,
  upsertMessages,
  type HistoryData,
} from './model.ts'
import type { ChatMessage } from './types.ts'

function msg(id: string, patch: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: id.padStart(24, '0'),
    question: `질문 ${id}`,
    answer: null,
    sources: [],
    status: 'completed',
    error_code: null,
    created_at: '2026-12-21T01:00:00Z',
    started_at: null,
    completed_at: null,
    ...patch,
  }
}

function history(...pages: ChatMessage[][]): HistoryData {
  return {
    pages: pages.map((items, i) => ({ items, has_more: i < pages.length - 1, next_before: i < pages.length - 1 ? items[items.length - 1].id : null })),
    pageParams: pages.map((_, i) => (i === 0 ? null : pages[i - 1][pages[i - 1].length - 1].id)),
  }
}

describe('questionLength', () => {
  it('앞뒤 공백을 빼고 코드 포인트로 센다', () => {
    expect(questionLength('  가나다  ')).toBe(3)
    expect(questionLength('😀😀')).toBe(2) // UTF-16으로는 4
    expect(questionLength('   ')).toBe(0)
  })
})

describe('mergeMessage', () => {
  it('상태를 앞 단계로 되돌리지 않는다', () => {
    const done = msg('1', { status: 'completed', answer: '답' })
    expect(mergeMessage(done, msg('1', { status: 'processing' }))).toBe(done)
    const queued = msg('1', { status: 'queued' })
    expect(mergeMessage(queued, msg('1', { status: 'processing' })).status).toBe('processing')
  })

  it('끝 상태끼리는 먼저 받은 값을 지킨다', () => {
    const failed = msg('1', { status: 'failed' })
    expect(mergeMessage(failed, msg('1', { status: 'completed' }))).toBe(failed)
  })
})

describe('upsertMessages / mergeLatestPage', () => {
  it('있는 id는 합치고 없는 id는 최신 페이지 앞에 넣는다', () => {
    const data = history([msg('3', { status: 'queued' }), msg('2')], [msg('1')])
    const next = upsertMessages(data, [msg('3', { status: 'completed', answer: '답' }), msg('4', { status: 'queued' })])!
    expect(flattenHistory(next).map((m) => [m.id.slice(-1), m.status])).toEqual([
      ['1', 'completed'],
      ['2', 'completed'],
      ['3', 'completed'],
      ['4', 'queued'],
    ])
    // 이전 페이지와 커서는 그대로다
    expect(next.pageParams).toEqual(data.pageParams)
  })

  it('바뀐 것이 없으면 같은 객체를 돌려준다', () => {
    const data = history([msg('2')])
    expect(upsertMessages(data, [msg('2', { status: 'processing' })])).toBe(data)
  })

  it('최신 페이지가 캐시와 겹치지 않고 더 있으면 새 페이지로 바꾼다', () => {
    const data = history([msg('2'), msg('1')])
    const fresh = { items: [msg('9'), msg('8')], has_more: true, next_before: msg('8').id }
    expect(mergeLatestPage(data, fresh).pages).toEqual([fresh])
  })
})

describe('문구', () => {
  it('error_code별 실패 문구, 모르면 기본 문구', () => {
    expect(failureText('llm_timeout')).toContain('시간이 너무 오래 걸려')
    expect(failureText('something_new')).toBe('답변을 만들지 못했습니다. 다시 질문해 주세요.')
    expect(failureText(null)).toBe('답변을 만들지 못했습니다. 다시 질문해 주세요.')
    expect(failureText('constructor')).toBe('답변을 만들지 못했습니다. 다시 질문해 주세요.')
  })

  it('경과 시간', () => {
    const from = '2026-12-21T01:00:00Z'
    const t = Date.parse(from)
    expect(formatElapsed(from, t + 59_000)).toBe('1분 미만')
    expect(formatElapsed(from, t + 130_000)).toBe('2분 10초')
    expect(formatElapsed(from, t - 5_000)).toBe('1분 미만')
  })

  it('날짜 구분선과 시각', () => {
    const now = new Date(2026, 11, 21, 15, 0)
    expect(formatDayLabel(new Date(2026, 11, 21, 9, 0).toISOString(), now)).toBe('오늘')
    expect(formatDayLabel(new Date(2026, 11, 20, 9, 0).toISOString(), now)).toBe('어제')
    expect(formatDayLabel(new Date(2026, 10, 3, 9, 0).toISOString(), now)).toBe('2026년 11월 3일')
    expect(formatTime(new Date(2026, 11, 21, 10, 2).toISOString())).toBe('오전 10:02')
    expect(formatTime(new Date(2026, 11, 21, 12, 5).toISOString())).toBe('오후 12:05')
    expect(formatTime(new Date(2026, 11, 21, 0, 5).toISOString())).toBe('오전 12:05')
  })
})
