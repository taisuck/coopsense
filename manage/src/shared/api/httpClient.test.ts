import { describe, expect, it } from 'vitest'
import { mockApi } from '../../test/mockApi.ts'
import { HttpError, httpClient, toQuery } from './httpClient.ts'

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

  it('빈 값은 빼고 쿼리 문자열을 만든다', () => {
    expect(toQuery({ q: '김', status: undefined, role: '', offset: 0 })).toBe('?q=%EA%B9%80&offset=0')
    expect(toQuery({})).toBe('')
  })
})
