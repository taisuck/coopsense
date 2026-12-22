import { expect, it } from 'vitest'
import { mockApi } from '../../../test/mockApi.ts'
import { chatApi, defaultMqttUrl } from './chatApi.ts'

it('접속 주소가 없으면 현재 출처로 만든다 (https는 wss)', () => {
  expect(defaultMqttUrl({ protocol: 'https:', host: 'example.com' })).toBe('wss://example.com/mqtt')
  expect(defaultMqttUrl({ protocol: 'http:', host: 'localhost:5174' })).toBe('ws://localhost:5174/mqtt')
})

it('히스토리는 before와 limit을 쿼리로 보낸다', async () => {
  const { calls } = mockApi({ 'GET /chat/messages': [200, { items: [], has_more: false, next_before: null }] })
  await chatApi.list({ before: 'b'.repeat(24) })
  await chatApi.list()
  expect(calls[0].url.searchParams.get('before')).toBe('b'.repeat(24))
  expect(calls[0].url.searchParams.get('limit')).toBe('20')
  expect(calls[1].url.searchParams.has('before')).toBe(false)
})

it('질문 접수와 접속 정보 발급은 POST다', async () => {
  const { calls } = mockApi({
    'POST /chat/messages': [202, { id: 'c'.repeat(24) }],
    'POST /chat/mqtt-credentials': [200, { username: 'u' }],
  })
  await chatApi.create('질문')
  await chatApi.issueMqttCredentials()
  expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(['POST /chat/messages', 'POST /chat/mqtt-credentials'])
  expect(calls[0].body).toEqual({ question: '질문' })
})
