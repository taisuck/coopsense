import { httpClient, toQuery } from '../../../shared/api/httpClient.ts'
import type { ChatMessage, ChatMessagePage, MqttCredentials } from '../types.ts'

// 채팅 API (docs/openapi.yml의 tag chat)

export const HISTORY_PAGE_SIZE = 20

export const chatKeys = {
  messages: ['chat', 'messages'] as const,
  // MQTT 접속 정보(탭 메모리 전용, useChatRealtime 참고). 서버 조회 결과를 캐시하는 키가 아니다.
  mqttCredentials: ['chat', 'mqtt-credentials'] as const,
}

export const chatApi = {
  // 내 대화 히스토리. 최신순으로 오고, before를 주면 그 id보다 오래된 것만 온다.
  list: (params: { before?: string | null; limit?: number } = {}) =>
    httpClient<ChatMessagePage>(`/chat/messages${toQuery({ before: params.before ?? undefined, limit: params.limit ?? HISTORY_PAGE_SIZE })}`),

  // 질문 접수. 202로 status=queued 메시지를 돌려준다. 401/409/422/503은 HttpError로 던진다.
  create: (question: string) => httpClient<ChatMessage>('/chat/messages', { method: 'POST', body: JSON.stringify({ question }) }),

  // MQTT 접속 정보 발급 (호출마다 새 계정). 401/503은 HttpError로 던진다.
  issueMqttCredentials: () => httpClient<MqttCredentials>('/chat/mqtt-credentials', { method: 'POST' }),
}

// 접속 정보의 url이 null일 때 쓰는 주소. 운영 HTTPS에서는 wss://<host>/mqtt, 개발(http)은 ws://<host>/mqtt.
export function defaultMqttUrl(location: Pick<Location, 'protocol' | 'host'> = window.location): string {
  const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${scheme}//${location.host}/mqtt`
}
