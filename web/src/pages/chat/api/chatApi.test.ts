import { describe, expect, it } from 'vitest'
import { parseSse } from './chatApi.ts'

describe('parseSse', () => {
  it('완성된 이벤트만 꺼내고 나머지는 남긴다', () => {
    const { events, rest } = parseSse('data: {"type": "token", "content": "안녕"}\n\ndata: {"type": "tok')
    expect(events).toEqual([{ type: 'token', content: '안녕' }])
    expect(rest).toBe('data: {"type": "tok')
  })

  it('sources와 [DONE]을 읽는다', () => {
    const { events } = parseSse('data: {"type": "sources", "pages": [3, 7]}\r\n\r\ndata: [DONE]\n\n')
    expect(events).toEqual([{ type: 'sources', pages: [3, 7] }, { type: 'done' }])
  })

  it('JSON이 아닌 줄은 건너뛴다', () => {
    expect(parseSse('data: 이상한 값\n\n').events).toEqual([])
  })
})
