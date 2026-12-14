import { vi } from 'vitest'

// fetch를 가짜로 바꾼다. 키는 'GET /users/me'처럼 "메서드 경로"(쿼리 제외)이다.
// 값은 [상태 코드, 본문] 또는 요청을 받아 그것을 돌려주는 함수다. 없는 키는 404.
export type MockReply = [number, unknown?]
export type MockHandler = MockReply | ((req: { url: URL; body: unknown }) => MockReply)

export function mockApi(handlers: Record<string, MockHandler>) {
  const calls: { method: string; path: string; url: URL; body: unknown }[] = []
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input), 'http://localhost')
    const method = (init.method ?? 'GET').toUpperCase()
    const path = url.pathname.replace(/^\/api\/v1/, '')
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : undefined
    calls.push({ method, path, url, body })
    const handler = handlers[`${method} ${path}`]
    const [status, payload] = !handler ? [404, { detail: 'not found' }] : typeof handler === 'function' ? handler({ url, body }) : handler
    return new Response(payload === undefined ? null : JSON.stringify(payload), { status })
  })
  vi.stubGlobal('fetch', fetchMock)
  return { calls, fetchMock }
}

// 로그인한 일반 사용자
export const ME = { id: 'a'.repeat(24), email: 'me@example.com', name: '김코옵', picture: null, role: 'user', status: 'active' }
