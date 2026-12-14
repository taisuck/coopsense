import { fetchWithRefresh, HttpError } from '../../../shared/api/httpClient.ts'

// 답변 스트리밍 API (docs/openapi.yml의 POST /llm/stream, SSE)
// 이벤트는 `data: {...}` 줄과 빈 줄로 구분되고, 마지막에 `data: [DONE]`이 온다.

export type ChatEvent = { type: 'token'; content: string } | { type: 'sources'; pages: number[] } | { type: 'done' }

// 받은 텍스트에서 완성된 이벤트를 꺼내고, 아직 덜 온 나머지를 돌려준다.
export function parseSse(buffer: string): { events: ChatEvent[]; rest: string } {
  const blocks = buffer.replace(/\r\n/g, '\n').split('\n\n')
  const rest = blocks.pop() ?? ''
  const events: ChatEvent[] = []
  for (const block of blocks) {
    const data = block
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trimStart())
      .join('\n')
    if (!data) continue
    if (data === '[DONE]') {
      events.push({ type: 'done' })
      continue
    }
    try {
      const event = JSON.parse(data) as ChatEvent
      if (event.type === 'token' || event.type === 'sources') events.push(event)
    } catch {
      // 형식이 맞지 않는 줄은 건너뛴다.
    }
  }
  return { events, rest }
}

// 질문을 보내고 이벤트가 올 때마다 onEvent를 부른다. [DONE]을 받으면 true를 돌려준다.
export async function streamAnswer(question: string, onEvent: (event: ChatEvent) => void, signal?: AbortSignal): Promise<boolean> {
  const response = await fetchWithRefresh('/llm/stream', {
    method: 'POST',
    body: JSON.stringify({ question }),
    headers: { Accept: 'text/event-stream' },
    signal,
  })
  if (!response.ok || !response.body) {
    const body = await response.json().catch(() => null)
    throw new HttpError(response.status, body)
  }

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  let done = false
  for (;;) {
    const chunk = await reader.read()
    if (chunk.done) break
    const parsed = parseSse(buffer + chunk.value)
    buffer = parsed.rest
    for (const event of parsed.events) {
      if (event.type === 'done') done = true
      else onEvent(event)
    }
  }
  // 마지막 이벤트 뒤에 빈 줄이 없이 끝난 경우
  for (const event of parseSse(buffer + '\n\n').events) {
    if (event.type === 'done') done = true
    else onEvent(event)
  }
  return done
}
