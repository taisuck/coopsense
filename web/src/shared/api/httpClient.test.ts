import { afterEach, describe, expect, it, vi } from 'vitest'
import { HttpError, httpClient } from './httpClient.ts'

function mockFetch(status: number, body?: unknown) {
  const fetchMock = vi.fn().mockResolvedValue(
    new Response(body === undefined ? null : JSON.stringify(body), { status }),
  )
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

describe('httpClient', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('기본 경로를 붙이고 쿠키를 함께 보낸다', async () => {
    const fetchMock = mockFetch(200, { id: 1 })

    const data = await httpClient<{ id: number }>('/users/me')

    expect(data).toEqual({ id: 1 })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/v1/users/me')
    expect(init.credentials).toBe('include')
  })

  it('204 응답이면 undefined를 돌려준다', async () => {
    mockFetch(204)
    await expect(httpClient('/auth/logout', { method: 'POST' })).resolves.toBeUndefined()
  })

  it('실패 응답이면 상태 코드와 본문을 담은 HttpError를 던진다', async () => {
    mockFetch(401, { code: 'UNAUTHORIZED' })

    const error = await httpClient('/users/me').catch((e: unknown) => e)

    expect(error).toBeInstanceOf(HttpError)
    expect((error as HttpError).status).toBe(401)
    expect((error as HttpError).body).toEqual({ code: 'UNAUTHORIZED' })
  })
})
