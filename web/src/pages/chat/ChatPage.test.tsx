import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ME, mockApi, type MockHandler } from '../../test/mockApi.ts'
import { renderRoute } from '../../test/renderRoute.tsx'
import { DRAFT_KEY } from './hooks/useDraftRescue.ts'
import type { MqttConnectionHandlers, MqttConnectOptions } from './mqtt/mqttClient.ts'
import { useChatStore } from './stores/useChatStore.ts'
import type { ChatMessage, MqttCredentials } from './types.ts'

// MQTT 연결은 가짜로 바꾼다. 테스트가 handlers를 직접 불러 접속·메시지·끊김을 흉내 낸다.
interface FakeConnection {
  options: MqttConnectOptions
  handlers: MqttConnectionHandlers
  end: ReturnType<typeof vi.fn>
}
const mqtt = vi.hoisted(() => ({ connections: [] as FakeConnection[] }))
vi.mock('./mqtt/mqttClient.ts', () => ({
  connectMqtt: (options: MqttConnectOptions, handlers: MqttConnectionHandlers) => {
    const connection = { options, handlers, end: vi.fn() }
    mqtt.connections.push(connection)
    return connection
  },
}))

beforeEach(() => {
  mqtt.connections.length = 0
})
afterEach(() => {
  useChatStore.getState().reset()
  sessionStorage.clear()
  vi.useRealTimers()
})

const CREDS: MqttCredentials = {
  username: 'coopsense-user-x-1',
  password: 'secret',
  client_id: 'coopsense-user-x-1',
  url: null,
  topic: `coopsense/users/${ME.id}/chat`,
}

function msg(n: number, patch: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: n.toString(16).padStart(24, '0'),
    question: `질문 ${n}`,
    answer: `답변 ${n}`,
    sources: [],
    status: 'completed',
    error_code: null,
    created_at: new Date().toISOString(),
    started_at: null,
    completed_at: null,
    ...patch,
  }
}

// 히스토리 GET: 서버처럼 최신순으로, before보다 오래된 것만, limit건씩 돌려준다.
function historyHandler(getAll: () => ChatMessage[]): MockHandler {
  return ({ url }) => {
    const before = url.searchParams.get('before')
    const limit = Number(url.searchParams.get('limit') ?? 20)
    const newestFirst = [...getAll()].sort((a, b) => (a.id < b.id ? 1 : -1)).filter((m) => !before || m.id < before)
    const items = newestFirst.slice(0, limit)
    const hasMore = newestFirst.length > limit
    return [200, { items, has_more: hasMore, next_before: hasMore ? items[items.length - 1].id : null }]
  }
}

function setup(messages: ChatMessage[] = [], extra: Record<string, MockHandler> = {}) {
  let all = messages
  const api = mockApi({
    'GET /users/me': [200, ME],
    'GET /chat/messages': historyHandler(() => all),
    'POST /chat/mqtt-credentials': [200, CREDS],
    ...extra,
  })
  const historyCalls = () => api.calls.filter((c) => c.method === 'GET' && c.path === '/chat/messages')
  return { ...api, historyCalls, setAll: (next: ChatMessage[]) => (all = next) }
}

const latest = () => mqtt.connections[mqtt.connections.length - 1]
async function connectMqtt() {
  await waitFor(() => expect(mqtt.connections.length).toBeGreaterThan(0))
  act(() => latest().handlers.onConnect())
}
function publish(payload: unknown) {
  act(() => latest().handlers.onMessage(typeof payload === 'string' ? payload : JSON.stringify(payload)))
}
const updated = (message: ChatMessage) => ({ type: 'chat.message.updated', message })

it('히스토리를 오래된 것부터 보이고, 새 대화 버튼이 없고, 받은 접속 정보로 MQTT에 접속한다', async () => {
  setup([msg(1, { sources: [3, 7] }), msg(2)])
  renderRoute('/chat')

  const turns = await screen.findAllByText(/^질문 \d$/)
  expect(turns.map((t) => t.textContent)).toEqual(['질문 1', '질문 2'])
  expect(screen.getByText('참고한 문서: 3쪽, 7쪽')).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: '대화' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /새 대화/ })).not.toBeInTheDocument()
  expect(screen.getByText('오늘')).toBeInTheDocument()
  expect(screen.getByText('최근 90일 기록의 처음입니다.')).toBeInTheDocument()

  await waitFor(() => expect(mqtt.connections).toHaveLength(1))
  const { options } = latest()
  // url이 null이면 현재 출처로 만든다 (jsdom은 http라 ws)
  expect(options.url).toBe(`ws://${window.location.host}/mqtt`)
  expect(options).toMatchObject({ username: CREDS.username, password: CREDS.password, clientId: CREDS.client_id, topic: CREDS.topic })
})

it('기록이 없으면 빈 대화 안내를 보이고 추천 질문 칩은 없다', async () => {
  setup([])
  renderRoute('/chat')
  expect(await screen.findByText('무엇을 도와드릴까요?')).toBeInTheDocument()
  expect(screen.getByText(/사내 문서에서 찾아 답해 드립니다/)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: '이 함수 설명해줘' })).not.toBeInTheDocument()
})

it('보내면 대기 중을 보이고, MQTT 알림으로 같은 자리에 답변을 보이며, 늦게 온 processing이 완료를 덮지 않는다', async () => {
  const created = msg(10, { question: '휴가 규정 알려줘', answer: null, status: 'queued' })
  const { calls } = setup([], { 'POST /chat/messages': [202, created] })
  const { user } = renderRoute('/chat')

  const input = await screen.findByLabelText('질문')
  await user.type(input, '  휴가 규정 알려줘  ')
  await waitFor(() => expect(screen.getByRole('button', { name: '보내기' })).toBeEnabled())
  await user.click(screen.getByRole('button', { name: '보내기' }))

  expect(await screen.findByText('대기 중')).toBeInTheDocument()
  expect(calls.find((c) => c.method === 'POST' && c.path === '/chat/messages')?.body).toEqual({ question: '휴가 규정 알려줘' })
  expect(input).toHaveValue('')
  expect(screen.getByText('질문을 보냈습니다. 답변을 기다리는 중입니다.')).toBeInTheDocument()
  // 미완료가 있으면 보내기를 막고 안내 줄을 바꾼다
  await user.type(input, '다음 질문')
  expect(screen.getByRole('button', { name: '보내기' })).toBeDisabled()
  expect(screen.getByText('앞 질문의 답변이 끝나면 보낼 수 있습니다.')).toBeInTheDocument()

  await connectMqtt()
  publish(updated({ ...created, status: 'processing', started_at: new Date().toISOString() }))
  expect(await screen.findByText('답변 작성 중')).toBeInTheDocument()

  publish(updated({ ...created, status: 'completed', answer: '연차는 그룹웨어에서 신청합니다.', sources: [3] }))
  expect(await screen.findByText('연차는 그룹웨어에서 신청합니다.')).toBeInTheDocument()
  expect(screen.getByText('참고한 문서: 3쪽')).toBeInTheDocument()
  expect(screen.getByText('답변이 도착했습니다.')).toBeInTheDocument()

  publish(updated({ ...created, status: 'processing' }))
  expect(screen.queryByText('답변 작성 중')).not.toBeInTheDocument()
  expect(screen.getByText('연차는 그룹웨어에서 신청합니다.')).toBeInTheDocument()
  expect(screen.getAllByText('휴가 규정 알려줘')).toHaveLength(1)
  expect(screen.getByRole('button', { name: '보내기' })).toBeEnabled()
})

it('모르는 type은 무시하고, 화면에 없는 id의 완료 알림은 히스토리를 다시 받는다', async () => {
  const { historyCalls, setAll } = setup([msg(1)])
  renderRoute('/chat')
  await screen.findByText('질문 1')
  await connectMqtt()
  await waitFor(() => expect(historyCalls()).toHaveLength(2)) // 접속하면 다시 받는다

  publish({ type: 'stock.batch.done', message: msg(5) })
  publish('JSON 아님')
  expect(historyCalls()).toHaveLength(2)

  setAll([msg(1), msg(2, { answer: '다른 탭 답변' })])
  publish(updated(msg(2, { answer: '다른 탭 답변' })))
  expect(await screen.findByText('다른 탭 답변')).toBeInTheDocument()
  expect(historyCalls()).toHaveLength(3)
})

it('실패하면 error_code 문구를 보이고 다시 질문하면 같은 질문으로 새 턴을 만든다', async () => {
  const failed = msg(1, { question: '출장비 기한', answer: null, status: 'failed', error_code: 'llm_timeout' })
  const retried = msg(2, { question: '출장비 기한', answer: null, status: 'queued' })
  const { calls } = setup([failed, msg(0, { status: 'failed', error_code: 'brand_new_code', answer: null })], {
    'POST /chat/messages': [202, retried],
  })
  const { user } = renderRoute('/chat')

  expect(await screen.findByText('답변을 만드는 데 시간이 너무 오래 걸려 중단했습니다. 다시 질문해 주세요.')).toBeInTheDocument()
  expect(screen.getByText('답변을 만들지 못했습니다. 다시 질문해 주세요.')).toBeInTheDocument()

  const retryButtons = screen.getAllByRole('button', { name: '다시 질문' })
  await waitFor(() => expect(retryButtons[1]).toBeEnabled())
  await user.click(retryButtons[1])

  expect(await screen.findByText('대기 중')).toBeInTheDocument()
  expect(calls.find((c) => c.method === 'POST' && c.path === '/chat/messages')?.body).toEqual({ question: '출장비 기한' })
  expect(screen.getAllByText('출장비 기한')).toHaveLength(2)
  for (const button of screen.getAllByRole('button', { name: '다시 질문' })) expect(button).toBeDisabled()
})

it('409면 기록을 다시 받고 기다리라고 안내한다. 글은 그대로 둔다', async () => {
  const { historyCalls, setAll } = setup([], { 'POST /chat/messages': [409, { detail: 'x' }] })
  const { user } = renderRoute('/chat')
  const input = await screen.findByLabelText('질문')
  await user.type(input, '질문')
  await waitFor(() => expect(screen.getByRole('button', { name: '보내기' })).toBeEnabled())
  setAll([msg(3, { question: '다른 탭 질문', status: 'queued', answer: null })])
  await user.click(screen.getByRole('button', { name: '보내기' }))

  expect(await screen.findByText('아직 답변을 기다리는 질문이 있습니다. 답변이 끝나면 다시 보내 주세요.')).toBeInTheDocument()
  expect(screen.getByText('다른 탭 질문')).toBeInTheDocument()
  expect(historyCalls().length).toBeGreaterThanOrEqual(2)
  expect(input).toHaveValue('질문')
})

it('503이면 대기열이 가득 찼다고 알리고 글을 남긴다', async () => {
  setup([], { 'POST /chat/messages': [503, { detail: 'busy' }] })
  const { user } = renderRoute('/chat')
  const input = await screen.findByLabelText('질문')
  await user.type(input, '질문')
  await waitFor(() => expect(screen.getByRole('button', { name: '보내기' })).toBeEnabled())
  await user.click(screen.getByRole('button', { name: '보내기' }))

  expect(await screen.findByRole('alert')).toHaveTextContent('지금은 질문이 많아 받을 수 없습니다')
  expect(input).toHaveValue('질문')
  expect(screen.queryByText('보내는 중…')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: '보내기' })).toBeEnabled()
})

it('422면 서버 원문 대신 정해진 안내를 보인다', async () => {
  setup([], { 'POST /chat/messages': [422, { detail: [{ loc: ['body', 'question'], msg: 'internal', type: 'x' }] }] })
  const { user } = renderRoute('/chat')
  await user.type(await screen.findByLabelText('질문'), '질문')
  await waitFor(() => expect(screen.getByRole('button', { name: '보내기' })).toBeEnabled())
  await user.click(screen.getByRole('button', { name: '보내기' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('질문을 보낼 수 없습니다. 빈 질문이 아닌지, 2,000자를 넘지 않는지 확인해 주세요.')
  expect(screen.queryByText('internal')).not.toBeInTheDocument()
})

it('네트워크 오류면 안내하고 접수됐는지 기록을 다시 확인한다', async () => {
  const { fetchMock, historyCalls } = setup([])
  const base = fetchMock.getMockImplementation()!
  fetchMock.mockImplementation(async (input, init) => {
    if (String(input).endsWith('/chat/messages') && init?.method === 'POST') throw new TypeError('Failed to fetch')
    return base(input, init)
  })
  const { user } = renderRoute('/chat')
  const input = await screen.findByLabelText('질문')
  await user.type(input, '질문')
  await waitFor(() => expect(screen.getByRole('button', { name: '보내기' })).toBeEnabled())
  await user.click(screen.getByRole('button', { name: '보내기' }))

  expect(await screen.findByRole('alert')).toHaveTextContent('질문을 보내지 못했습니다. 연결을 확인하고 다시 시도해 주세요.')
  expect(input).toHaveValue('질문')
  await waitFor(() => expect(historyCalls()).toHaveLength(2))
})

it('로그인이 만료되면 로그인 화면으로 보내고, 다시 로그인하면 쓰던 질문을 되살린다', async () => {
  const handlers: Record<string, MockHandler> = { 'POST /chat/messages': [401], 'POST /auth/refresh': [401] }
  setup([msg(1)], handlers)
  const { user, router, unmount } = renderRoute('/chat')
  await screen.findByText('질문 1')
  await waitFor(() => expect(mqtt.connections).toHaveLength(1))
  await user.type(screen.getByLabelText('질문'), '쓰던 질문')
  await waitFor(() => expect(screen.getByRole('button', { name: '보내기' })).toBeEnabled())
  const connection = latest()
  const visited: string[] = []
  router.subscribe((state) => visited.push(state.location.pathname))
  await user.click(screen.getByRole('button', { name: '보내기' }))
  await waitFor(() => expect(visited).toContain('/login'))
  expect(connection.end).toHaveBeenCalled()

  // 구글 로그인을 거치면 페이지가 새로 열려 스토어가 비워진다.
  unmount()
  useChatStore.getState().reset()
  setup([msg(1)])
  const again = renderRoute('/chat')
  await waitFor(() => expect(screen.getByLabelText('질문')).toHaveValue('쓰던 질문'))
  expect(sessionStorage).toHaveLength(0)
  again.unmount()
})

it('다른 사용자가 로그인하면 앞 사용자가 쓰던 질문을 보이지 않고 지운다', async () => {
  sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ userId: 'other', draft: '남의 질문' }))
  setup([msg(1)])
  renderRoute('/chat')
  await screen.findByText('질문 1')
  expect(screen.getByLabelText('질문')).toHaveValue('')
  expect(sessionStorage).toHaveLength(0)
})

it('2,000자까지는 보낼 수 있고 넘으면 자르지 않고 보내기만 막는다', async () => {
  setup([])
  const { user } = renderRoute('/chat')
  const input = await screen.findByLabelText('질문')
  await screen.findByText('무엇을 도와드릴까요?')

  fireEvent.change(input, { target: { value: '가'.repeat(1799) } })
  expect(screen.queryByText(/\/2,000$/)).not.toBeInTheDocument()

  fireEvent.change(input, { target: { value: ` ${'가'.repeat(2000)} ` } })
  expect(screen.getByText('2,000/2,000')).toBeInTheDocument()
  expect(input).not.toHaveAttribute('aria-invalid')
  expect(screen.getByRole('button', { name: '보내기' })).toBeEnabled()

  // 이모지는 코드 포인트 1개로 센다
  fireEvent.change(input, { target: { value: `${'가'.repeat(1999)}😀😀` } })
  expect(screen.getByText('2,001/2,000')).toBeInTheDocument()
  expect(input).toHaveAttribute('aria-invalid', 'true')
  expect(input).toHaveValue(`${'가'.repeat(1999)}😀😀`)
  expect(screen.getByRole('button', { name: '보내기' })).toBeDisabled()
  expect(screen.getByText('질문은 2,000자까지 보낼 수 있습니다. 1자를 줄여 주세요.')).toBeInTheDocument()

  await user.clear(input)
  expect(screen.getByRole('button', { name: '보내기' })).toBeDisabled()
})

it('Enter로 보내고, Shift+Enter와 한글 조합 중 Enter는 보내지 않는다', async () => {
  const { calls } = setup([], { 'POST /chat/messages': [202, msg(1, { status: 'queued', answer: null })] })
  const { user } = renderRoute('/chat')
  const input = await screen.findByLabelText('질문')
  await screen.findByText('무엇을 도와드릴까요?')
  await user.type(input, '첫 줄{Shift>}{Enter}{/Shift}둘째 줄')
  expect(input).toHaveValue('첫 줄\n둘째 줄')

  fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
  fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 })
  expect(calls.filter((c) => c.method === 'POST' && c.path === '/chat/messages')).toHaveLength(0)

  await user.keyboard('{Enter}')
  await waitFor(() => expect(calls.filter((c) => c.method === 'POST' && c.path === '/chat/messages')).toHaveLength(1))
  expect(calls.find((c) => c.method === 'POST' && c.path === '/chat/messages')?.body).toEqual({ question: '첫 줄\n둘째 줄' })
})

it('연결이 끊기면 배지를 보이고, 미완료 질문이 있으면 지금 확인으로 기록을 다시 받는다', async () => {
  const pending = msg(1, { status: 'queued', answer: null })
  const { historyCalls, setAll } = setup([pending])
  const { user } = renderRoute('/chat')
  await screen.findByText('대기 중')
  await connectMqtt()
  await waitFor(() => expect(historyCalls()).toHaveLength(2))
  expect(screen.queryByText('실시간 알림 다시 연결 중')).not.toBeInTheDocument()

  act(() => latest().handlers.onClose())
  expect(await screen.findByText('실시간 알림 다시 연결 중')).toBeInTheDocument()
  expect(screen.getByText('실시간 알림이 끊겨 30초마다 답변을 확인합니다.')).toBeInTheDocument()

  setAll([{ ...pending, status: 'completed', answer: '재조회로 받은 답변' }])
  await user.click(screen.getByRole('button', { name: '지금 확인' }))
  expect(await screen.findByText('재조회로 받은 답변')).toBeInTheDocument()
  expect(screen.queryByText('실시간 알림이 끊겨 30초마다 답변을 확인합니다.')).not.toBeInTheDocument()
})

it('접속 정보가 503이면 실시간 알림 꺼짐을 보이고 미완료 질문을 30초마다 다시 확인한다', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  const pending = msg(1, { status: 'processing', answer: null, started_at: new Date().toISOString() })
  const { historyCalls, setAll } = setup([pending], { 'POST /chat/mqtt-credentials': [503, { detail: 'down' }] })
  renderRoute('/chat')

  expect(await screen.findByText('실시간 알림 꺼짐')).toBeInTheDocument()
  expect(mqtt.connections).toHaveLength(0)
  expect(historyCalls()).toHaveLength(1)

  setAll([{ ...pending, status: 'completed', answer: '폴링으로 받은 답변' }])
  await act(() => vi.advanceTimersByTimeAsync(30_000))
  expect(await screen.findByText('폴링으로 받은 답변')).toBeInTheDocument()
  expect(historyCalls().length).toBeGreaterThanOrEqual(2)
})

it('연결이 정상인데 알림이 오지 않아도 30초마다 확인해 답변을 보이고, 완료되면 확인을 멈춘다', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  const pending = msg(1, { status: 'processing', answer: null, started_at: new Date().toISOString() })
  const { historyCalls, setAll } = setup([pending])
  renderRoute('/chat')
  await screen.findByText('질문 1')
  await connectMqtt()
  await waitFor(() => expect(historyCalls()).toHaveLength(2))

  setAll([{ ...pending, status: 'completed', answer: '알림 없이 받은 답변' }])
  await act(() => vi.advanceTimersByTimeAsync(30_000))
  expect(await screen.findByText('알림 없이 받은 답변')).toBeInTheDocument()
  // 연결은 정상이므로 끊김 안내는 보이지 않는다
  expect(screen.queryByText('실시간 알림이 끊겨 30초마다 답변을 확인합니다.')).not.toBeInTheDocument()

  const calls = historyCalls().length
  await act(() => vi.advanceTimersByTimeAsync(90_000))
  expect(historyCalls()).toHaveLength(calls)
})

it('페이지가 다시 보이면 기록을 다시 받는다', async () => {
  const { historyCalls } = setup([msg(1)])
  renderRoute('/chat')
  await screen.findByText('질문 1')
  act(() => document.dispatchEvent(new Event('visibilitychange')))
  await waitFor(() => expect(historyCalls()).toHaveLength(2))
})

it('이전 기록 더 보기는 가장 오래된 id를 before로 보낸다', async () => {
  const all = Array.from({ length: 25 }, (_, i) => msg(i + 1))
  const { historyCalls } = setup(all)
  const { user } = renderRoute('/chat')
  await screen.findByText('질문 25')
  expect(screen.queryByText('질문 5')).not.toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: '이전 기록 더 보기' }))
  expect(await screen.findByText('질문 1')).toBeInTheDocument()
  const olderCall = historyCalls().find((c) => c.url.searchParams.has('before'))!
  expect(olderCall.url.searchParams.get('before')).toBe(msg(6).id)
  expect(screen.getByText('최근 90일 기록의 처음입니다.')).toBeInTheDocument()
  expect(screen.getByText('이전 기록 5건을 불러왔습니다.')).toBeInTheDocument()
})

it('첫 조회가 실패하면 다시 시도를 보이고 그동안 보내기와 MQTT 접속을 하지 않는다', async () => {
  let fail = true
  const { user } = (() => {
    setup([], { 'GET /chat/messages': () => (fail ? [500, { detail: 'x' }] : [200, { items: [msg(1)], has_more: false, next_before: null }]) })
    return renderRoute('/chat')
  })()
  expect(await screen.findByText('대화 기록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.', {}, { timeout: 5000 })).toBeInTheDocument()
  expect(mqtt.connections).toHaveLength(0)
  expect(screen.getByRole('button', { name: '보내기' })).toBeDisabled()

  fail = false
  await user.click(screen.getByRole('button', { name: '다시 시도' }))
  expect(await screen.findByText('질문 1')).toBeInTheDocument()
  await waitFor(() => expect(mqtt.connections).toHaveLength(1))
})

it('화면을 떠나면 MQTT 연결을 닫는다', async () => {
  setup([msg(1)])
  const { unmount } = renderRoute('/chat')
  await screen.findByText('질문 1')
  await connectMqtt()
  unmount()
  expect(latest().end).toHaveBeenCalled()
})

it('기록 목록은 대화 기록 영역 안의 목록이다', async () => {
  setup([msg(1)])
  renderRoute('/chat')
  const region = await screen.findByRole('region', { name: '대화 기록' })
  await within(region).findByText('질문 1')
  expect(within(region).getByRole('list')).toBeInTheDocument()
  expect(within(region).getByText('내 질문')).toBeInTheDocument()
})

const credentialCalls = (calls: { method: string; path: string }[]) => calls.filter((c) => c.method === 'POST' && c.path === '/chat/mqtt-credentials')

it('화면을 떠났다 다시 들어오면 받아 둔 접속 정보를 다시 쓰고, 로그아웃하면(캐시 비움) 버린다', async () => {
  const { calls } = setup([msg(1)])
  const { router, queryClient } = renderRoute('/chat')
  await screen.findByText('질문 1')
  await connectMqtt()
  expect(credentialCalls(calls)).toHaveLength(1)

  await act(() => router.navigate('/dashboard'))
  expect(latest().end).toHaveBeenCalled()
  await act(() => router.navigate('/chat'))
  await waitFor(() => expect(mqtt.connections).toHaveLength(2))
  expect(latest().options.password).toBe(CREDS.password)
  expect(credentialCalls(calls)).toHaveLength(1)

  // useLogout은 queryClient.clear()를 부른다
  await act(() => router.navigate('/dashboard'))
  act(() => queryClient.clear())
  await act(() => router.navigate('/chat'))
  await waitFor(() => expect(credentialCalls(calls)).toHaveLength(2))
})

it('브로커가 인증을 거부하면 그때 접속 정보를 새로 받는다', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  let issued = 0
  const { calls } = setup([msg(1)], {
    'POST /chat/mqtt-credentials': () => {
      issued += 1
      return [200, { ...CREDS, username: `u-${issued}`, client_id: `u-${issued}`, password: `p-${issued}` }]
    },
  })
  renderRoute('/chat')
  await screen.findByText('질문 1')
  await connectMqtt()
  expect(credentialCalls(calls)).toHaveLength(1)

  // 연결에 성공했던 계정이 만료 정리로 지워져 끊긴 경우: 다음 시도에서 바로 새로 받는다
  act(() => {
    latest().handlers.onAuthFailed()
    latest().handlers.onClose()
  })
  await act(() => vi.advanceTimersByTimeAsync(2_000))
  await waitFor(() => expect(mqtt.connections).toHaveLength(2))
  expect(credentialCalls(calls)).toHaveLength(2)
  expect(latest().options).toMatchObject({ username: 'u-2', password: 'p-2' })

  // 방금 받은 계정까지 거부되면 다시 받기를 미룬다 (계정을 늘리지 않게)
  act(() => {
    latest().handlers.onAuthFailed()
    latest().handlers.onClose()
  })
  await act(() => vi.advanceTimersByTimeAsync(30_000))
  expect(credentialCalls(calls)).toHaveLength(2)
  await act(() => vi.advanceTimersByTimeAsync(60_000))
  await waitFor(() => expect(credentialCalls(calls)).toHaveLength(3))
})

it('인증 거부가 아닌 끊김에는 같은 접속 정보로 다시 접속한다', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  const { calls } = setup([msg(1)])
  renderRoute('/chat')
  await screen.findByText('질문 1')
  await connectMqtt()
  act(() => latest().handlers.onClose())
  await act(() => vi.advanceTimersByTimeAsync(2_000))
  await waitFor(() => expect(mqtt.connections).toHaveLength(2))
  expect(credentialCalls(calls)).toHaveLength(1)
})
