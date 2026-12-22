import { beforeEach, expect, it, vi } from 'vitest'
import { connectMqtt, type MqttConnectionHandlers } from './mqttClient.ts'

// mqtt.js를 가짜 클라이언트로 바꾼다. 테스트가 이벤트와 SUBACK 결과를 직접 정한다.
type Listener = (...args: unknown[]) => void
const fake = vi.hoisted(() => {
  const state = {
    listeners: new Map<string, Listener[]>(),
    granted: [{ topic: 't', qos: 1 }] as { topic: string; qos: number }[],
    connectOptions: null as unknown,
    end: (() => {}) as () => void,
  }
  return state
})
vi.mock('mqtt', () => ({
  default: {
    connect: (_url: string, options: unknown) => {
      fake.connectOptions = options
      return {
        on: (event: string, listener: Listener) => {
          fake.listeners.set(event, [...(fake.listeners.get(event) ?? []), listener])
        },
        subscribe: (_topic: string, _options: unknown, callback: (error: Error | null, granted: unknown) => void) => callback(null, fake.granted),
        end: fake.end,
      }
    },
  },
}))

function emit(event: string, ...args: unknown[]) {
  for (const listener of fake.listeners.get(event) ?? []) listener(...args)
}

function handlers(): MqttConnectionHandlers & Record<string, ReturnType<typeof vi.fn>> {
  return { onConnect: vi.fn(), onMessage: vi.fn(), onAuthFailed: vi.fn(), onSubscribeFailed: vi.fn(), onClose: vi.fn() }
}

const OPTIONS = { url: 'ws://localhost/mqtt', username: 'u', password: 'p', clientId: 'u', topic: 't' }

async function open(h: MqttConnectionHandlers) {
  const connection = connectMqtt(OPTIONS, h)
  await vi.waitFor(() => expect(fake.listeners.size).toBeGreaterThan(0))
  return connection
}

beforeEach(() => {
  fake.listeners.clear()
  fake.granted = [{ topic: 't', qos: 1 }]
  fake.end = vi.fn(() => emit('close'))
})

it('접속 정보로 접속하고, 구독이 되면 onConnect를 부른다', async () => {
  const h = handlers()
  await open(h)
  expect(fake.connectOptions).toMatchObject({ username: 'u', password: 'p', clientId: 'u', clean: true, reconnectPeriod: 0 })
  emit('connect')
  expect(h.onConnect).toHaveBeenCalledTimes(1)
  emit('message', 't', new TextEncoder().encode('{"a":"가"}'))
  expect(h.onMessage).toHaveBeenCalledWith('{"a":"가"}')
})

it.each([128, 135, 143])('SUBACK %i(0x80 이상)은 구독 거부로 보고 연결을 닫는다', async (qos) => {
  fake.granted = [{ topic: 't', qos }]
  const h = handlers()
  await open(h)
  emit('connect')
  expect(h.onSubscribeFailed).toHaveBeenCalledTimes(1)
  expect(h.onConnect).not.toHaveBeenCalled()
  expect(fake.end).toHaveBeenCalled()
  expect(h.onClose).toHaveBeenCalledTimes(1)
})

it.each([4, 5, 134, 135])('CONNACK 거부 코드 %i은 인증 실패로 알린다', async (code) => {
  const h = handlers()
  await open(h)
  emit('error', Object.assign(new Error('refused'), { code }))
  expect(h.onAuthFailed).toHaveBeenCalledTimes(1)
})

it('그 밖의 오류는 인증 실패가 아니다', async () => {
  const h = handlers()
  await open(h)
  emit('error', Object.assign(new Error('econnrefused'), { code: 'ECONNREFUSED' }))
  emit('error', Object.assign(new Error('server unavailable'), { code: 3 }))
  expect(h.onAuthFailed).not.toHaveBeenCalled()
})

it('직접 end()로 닫으면 onClose를 부르지 않는다', async () => {
  const h = handlers()
  const connection = await open(h)
  connection.end()
  expect(fake.end).toHaveBeenCalled()
  expect(h.onClose).not.toHaveBeenCalled()
})

it('끊기면 onClose를 한 번만 부른다', async () => {
  const h = handlers()
  await open(h)
  emit('close')
  emit('close')
  expect(h.onClose).toHaveBeenCalledTimes(1)
})
