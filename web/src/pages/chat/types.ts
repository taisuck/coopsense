// 채팅 API 형식 (docs/openapi.yml의 tag chat, components/schemas/Chat*, MqttCredentials)

// 처리 상태. queued → processing → completed | failed 순서로만 바뀐다.
export type ChatMessageStatus = 'queued' | 'processing' | 'completed' | 'failed'

// 실패 사유. 값이 늘어날 수 있으므로 모르는 값도 문자열로 받는다.
export type ChatErrorCode = 'llm_timeout' | 'llm_unavailable' | 'server_restarted' | 'internal_error'

// 질문 1개와 그 답변(한 턴). REST 응답과 MQTT 페이로드가 같은 형식이다. 시각은 UTC ISO 8601.
export interface ChatMessage {
  id: string
  question: string
  answer: string | null
  sources: number[]
  status: ChatMessageStatus
  error_code: ChatErrorCode | (string & {}) | null
  created_at: string
  started_at: string | null
  completed_at: string | null
}

// 히스토리 한 페이지. items는 최신순(id 내림차순)이다.
export interface ChatMessagePage {
  items: ChatMessage[]
  has_more: boolean
  next_before: string | null
}

// 브라우저 MQTT 접속 정보. password는 메모리에만 두고 저장·로그에 남기지 않는다.
export interface MqttCredentials {
  username: string
  password: string
  client_id: string
  // null이면 현재 페이지 출처로 만든다 (https: → wss:, http: → ws:, 경로 /mqtt)
  url: string | null
  topic: string
}

// MQTT 페이로드. 모르는 type은 무시한다.
export interface ChatMessageEvent {
  type: 'chat.message.updated'
  message: ChatMessage
}
