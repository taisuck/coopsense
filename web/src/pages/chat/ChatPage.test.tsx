import { screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { ME, mockApi } from '../../test/mockApi.ts'
import { renderRoute } from '../../test/renderRoute.tsx'
import { useChatStore } from './stores/useChatStore.ts'

afterEach(() => useChatStore.getState().reset())

// SSE 응답을 문자열 그대로 돌려준다.
function sse(...events: string[]) {
  return events.map((e) => `data: ${e}\n\n`).join('')
}

it('질문을 보내면 답변 조각을 이어 붙이고 참고 문서를 보여준다', async () => {
  const { fetchMock } = mockApi({ 'GET /users/me': [200, ME] })
  const base = fetchMock.getMockImplementation()!
  fetchMock.mockImplementation(async (input, init) => {
    if (String(input).endsWith('/llm/stream')) {
      return new Response(sse('{"type": "token", "content": "안녕"}', '{"type": "token", "content": "하세요"}', '{"type": "sources", "pages": [3, 7]}', '[DONE]'), {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      })
    }
    return base(input, init)
  })

  const { user } = renderRoute('/chat')
  await user.type(await screen.findByLabelText('메시지'), '휴가 규정 알려줘')
  await user.click(screen.getByRole('button', { name: '보내기' }))

  expect(await screen.findByText('안녕하세요')).toBeInTheDocument()
  expect(screen.getByText('참고한 문서: 3쪽, 7쪽')).toBeInTheDocument()
  expect(screen.getAllByText('휴가 규정 알려줘').length).toBeGreaterThan(0)
  expect(fetchMock.mock.calls.some(([input, init]) => String(input).endsWith('/llm/stream') && init?.body === JSON.stringify({ question: '휴가 규정 알려줘' }))).toBe(true)
})

it('스트림이 [DONE] 없이 끊기면 안내를 보여준다', async () => {
  const { fetchMock } = mockApi({ 'GET /users/me': [200, ME] })
  const base = fetchMock.getMockImplementation()!
  fetchMock.mockImplementation(async (input, init) =>
    String(input).endsWith('/llm/stream') ? new Response(sse('{"type": "token", "content": "중간"}'), { status: 200 }) : base(input, init),
  )

  const { user } = renderRoute('/chat')
  await user.type(await screen.findByLabelText('메시지'), '질문')
  await user.click(screen.getByRole('button', { name: '보내기' }))

  expect(await screen.findByRole('alert')).toHaveTextContent('답변이 중간에 끊겼습니다')
})

it('추천 질문을 누르면 입력창에 채운다', async () => {
  mockApi({ 'GET /users/me': [200, ME] })
  const { user } = renderRoute('/chat')
  await user.click(await screen.findByRole('button', { name: '이 함수 설명해줘' }))
  expect(screen.getByLabelText('메시지')).toHaveValue('이 함수 설명해줘')
})

it('세션이 만료되어 401이 오면 다시 로그인하라고 안내한다', async () => {
  const { fetchMock } = mockApi({ 'GET /users/me': [200, ME] })
  const base = fetchMock.getMockImplementation()!
  fetchMock.mockImplementation(async (input, init) => {
    const url = String(input)
    if (url.endsWith('/llm/stream')) return new Response(JSON.stringify({ detail: 'Not authenticated' }), { status: 401 })
    if (url.endsWith('/auth/refresh')) return new Response(null, { status: 401 })
    return base(input, init)
  })

  const { user } = renderRoute('/chat')
  await user.type(await screen.findByLabelText('메시지'), '질문')
  await user.click(screen.getByRole('button', { name: '보내기' }))

  expect(await screen.findByRole('alert')).toHaveTextContent('로그인이 만료되었습니다')
})
