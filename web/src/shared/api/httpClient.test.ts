import { describe, expect, it, vi } from 'vitest'
import { mockApi, type MockHandler } from '../../test/mockApi.ts'
import { HttpError, httpClient, onSessionExpired, toQuery } from './httpClient.ts'

describe('httpClient', () => {
  it('기본 경로를 붙이고 쿠키를 함께 보낸다', async () => {
    const { fetchMock } = mockApi({ 'GET /users/me': [200, { id: 1 }] })

    await expect(httpClient('/users/me')).resolves.toEqual({ id: 1 })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/v1/users/me')
    expect(init?.credentials).toBe('include')
  })

  it('204 응답이면 undefined를 돌려준다', async () => {
    mockApi({ 'POST /auth/logout': [204] })
    await expect(httpClient('/auth/logout', { method: 'POST' })).resolves.toBeUndefined()
  })

  it('실패 응답이면 서버의 detail을 메시지로 담은 HttpError를 던진다', async () => {
    mockApi({ 'GET /admin/users': [403, { detail: '관리자 권한이 필요합니다.' }] })
    const error = await httpClient('/admin/users').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(HttpError)
    expect((error as HttpError).status).toBe(403)
    expect((error as HttpError).message).toBe('관리자 권한이 필요합니다.')
  })

  it('401이면 토큰을 갱신하고 한 번 더 요청한다. 갱신이 실패하면 401을 그대로 던진다', async () => {
    let ok = false
    const { calls } = mockApi({
      'GET /users/me': () => (ok ? [200, { id: 1 }] : [401]),
      'POST /auth/refresh': () => {
        ok = true
        return [204]
      },
    })
    await expect(httpClient('/users/me')).resolves.toEqual({ id: 1 })
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(['GET /users/me', 'POST /auth/refresh', 'GET /users/me'])

    mockApi({ 'GET /users/me': [401], 'POST /auth/refresh': [401] })
    await expect(httpClient('/users/me')).rejects.toMatchObject({ status: 401 })
  })

  it('갱신해도 401일 때만 만료를 알리고, 듣기를 그만두면 알리지 않는다', async () => {
    const listener = vi.fn()
    const stop = onSessionExpired(listener)
    const table: Record<string, MockHandler> = { 'GET /users/me': [401], 'GET /auth/x': [401], 'POST /auth/refresh': [503] }
    mockApi(table)
    await expect(httpClient('/users/me')).rejects.toThrow()
    await expect(httpClient('/auth/x')).rejects.toThrow()
    expect(listener).not.toHaveBeenCalled()
    table['POST /auth/refresh'] = [200, {}] // 갱신은 됐지만 다시 보낸 요청도 401
    await expect(httpClient('/users/me')).rejects.toMatchObject({ status: 401 })
    expect(listener).toHaveBeenCalledTimes(1)
    table['POST /auth/refresh'] = [401]
    await expect(httpClient('/users/me')).rejects.toMatchObject({ status: 401 })
    expect(listener).toHaveBeenCalledTimes(2)
    stop()
    await expect(httpClient('/users/me')).rejects.toThrow()
    expect(listener).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['503', () => new Response(null, { status: 503 })],
    ['429', () => new Response(null, { status: 429 })],
    ['네트워크 오류', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('토큰 갱신이 일시 오류(%s)면 401로 알리지 않고, 다음 요청에서 다시 갱신한다', async (_, fail) => {
    let refreshed = false
    let broken = true
    const { fetchMock } = mockApi({
      'GET /users/me': () => (refreshed ? [200, { id: 1 }] : [401]),
      'POST /auth/refresh': () => {
        refreshed = true
        return [204]
      },
    })
    const original = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (input, init) => (broken && String(input).endsWith('/auth/refresh') ? fail() : original(input, init)))

    // 함께 보낸 요청은 갱신 한 번을 나눠 쓰고, 모두 같은 오류를 받는다.
    const errors = await Promise.all([1, 2].map(() => httpClient('/users/me').catch((e: unknown) => e)))
    for (const error of errors) {
      expect(error).toBeInstanceOf(Error)
      expect(error).not.toBeInstanceOf(HttpError)
    }
    expect(fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/auth/refresh'))).toHaveLength(1)

    broken = false
    await expect(httpClient('/users/me')).resolves.toEqual({ id: 1 })
  })

  it('빈 값은 빼고 쿼리 문자열을 만든다', () => {
    expect(toQuery({ q: '김', status: undefined, role: '', offset: 0 })).toBe('?q=%EA%B9%80&offset=0')
    expect(toQuery({})).toBe('')
  })
})
