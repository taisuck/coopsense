import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { HttpError } from '../../../shared/api/httpClient.ts'
import { chatApi, chatKeys, defaultMqttUrl } from '../api/chatApi.ts'
import { connectMqtt, type MqttConnection } from '../mqtt/mqttClient.ts'
import type { ChatMessage, ChatMessageEvent, MqttCredentials } from '../types.ts'

// 실시간 알림 상태 (docs/ui/49-mqtt-async-chat.md 4.9)
// - connecting: 처음 접속 중 (배지 숨김)
// - connected: 접속·구독 완료 (배지 숨김)
// - reconnecting: 끊겨서 다시 연결 중 (회색 배지)
// - off: 쓸 수 없음. 접속 정보 503, 연속 5회 실패, 구독 거부 (빨간 배지)
export type RealtimeStatus = 'connecting' | 'connected' | 'reconnecting' | 'off'

// 처음 이 시간 동안은 접속이 안 돼도 배지를 보이지 않는다 (깜박임 방지)
export const CONNECT_GRACE_MS = 5_000
export const MAX_RETRY_MS = 30_000
export const OFF_AFTER_FAILURES = 5

// 재시도 간격: 2, 4, 8, 16, 30초 (최대 30초)
export function retryDelay(failures: number): number {
  return Math.min(2 ** failures * 1000, MAX_RETRY_MS)
}

// 새로 받은 접속 정보가 바로 거부되면(브로커 설정 문제 등) 다시 받기까지 기다리는 시간: 1, 2, 4, 8, 15분
export const REISSUE_BASE_MS = 60_000
export const REISSUE_MAX_MS = 15 * 60_000

export function reissueDelay(rejected: number): number {
  return Math.min(REISSUE_BASE_MS * 2 ** Math.max(rejected - 1, 0), REISSUE_MAX_MS)
}

// 탭(브라우저 메모리)에 두는 접속 정보와 재발급 제한.
// - 접속 정보 API는 호출마다 브로커 계정을 새로 만들고, 사용자당 상한을 넘으면 가장 오래된 계정(다른 탭의 것일 수 있음)을 지운다.
//   그래서 화면에 다시 들어와도 받은 접속 정보를 다시 쓰고, 브로커가 인증을 거부할 때만 새로 받는다.
// - React Query 캐시에 두는 이유: 로그아웃(useLogout)이 queryClient.clear()로 비우므로 함께 버려진다.
//   localStorage 등에는 저장하지 않는다 (캐시를 저장소에 남기는 persister를 붙이면 이 키는 빼야 한다).
export interface MqttCredentialState {
  credentials: MqttCredentials | null
  // 새로 받은 접속 정보가 연결에 한 번도 성공하지 못하고 거부된 횟수 (접속에 성공하면 0)
  rejected: number
  // 이 시각 전에는 접속 정보를 새로 받지 않는다
  reissueNotBefore: number
}

const EMPTY_STATE: MqttCredentialState = { credentials: null, rejected: 0, reissueNotBefore: 0 }

function readState(queryClient: QueryClient): MqttCredentialState {
  return queryClient.getQueryData<MqttCredentialState>(chatKeys.mqttCredentials) ?? EMPTY_STATE
}

function writeState(queryClient: QueryClient, patch: Partial<MqttCredentialState>) {
  // 화면을 떠나 있어도 지워지지 않게 한다 (기본 gcTime 5분)
  queryClient.setQueryDefaults(chatKeys.mqttCredentials, { gcTime: Infinity, staleTime: Infinity })
  queryClient.setQueryData<MqttCredentialState>(chatKeys.mqttCredentials, { ...readState(queryClient), ...patch })
}

interface Options {
  enabled: boolean
  // 접속(재접속 포함)할 때마다. 놓친 알림을 히스토리 재조회로 복구한다.
  onConnected: () => void
  onMessage: (message: ChatMessage) => void
  // 접속 정보 발급이 401 (로그인 만료)
  onUnauthorized: () => void
}

function parseEvent(payload: string): ChatMessage | null {
  try {
    const event = JSON.parse(payload) as Partial<ChatMessageEvent> | null
    // 모르는 type은 무시한다 (형제 토픽·확장 대비)
    if (event?.type !== 'chat.message.updated') return null
    const message = event.message
    if (!message || typeof message.id !== 'string' || typeof message.status !== 'string') return null
    return message
  } catch {
    return null
  }
}

// 채팅 화면에 있는 동안만 MQTT에 접속한다. enabled가 false가 되거나 화면을 떠나면 연결을 닫는다.
export function useChatRealtime({ enabled, onConnected, onMessage, onUnauthorized }: Options): RealtimeStatus {
  const queryClient = useQueryClient()
  const [status, setStatus] = useState<RealtimeStatus>('connecting')
  const handlers = useRef({ onConnected, onMessage, onUnauthorized })
  useEffect(() => {
    handlers.current = { onConnected, onMessage, onUnauthorized }
  })

  useEffect(() => {
    if (!enabled) return
    let disposed = false
    let connection: MqttConnection | null = null
    // 이번 화면에서 새로 받아 아직 접속에 성공하지 못한 접속 정보인지
    let issuedFresh = false
    let failures = 0
    let everConnected = false
    let graceOver = false
    let unusable = false
    let retryTimer: ReturnType<typeof setTimeout> | undefined

    const graceTimer = setTimeout(() => {
      graceOver = true
      if (!disposed) setStatus((s) => (s === 'connecting' ? 'reconnecting' : s))
    }, CONNECT_GRACE_MS)

    const scheduleRetry = () => {
      if (disposed) return
      failures += 1
      const off = unusable || failures >= OFF_AFTER_FAILURES
      unusable = false
      if (off) setStatus('off')
      else if (graceOver || everConnected) setStatus((s) => (s === 'off' ? 'off' : 'reconnecting'))
      retryTimer = setTimeout(attempt, off ? MAX_RETRY_MS : retryDelay(failures))
    }

    async function attempt() {
      if (disposed) return
      let credentials = readState(queryClient).credentials
      if (!credentials) {
        // 새로 받은 접속 정보가 연달아 거부되면 계정을 늘리지 않게 다시 받기를 미룬다.
        const wait = readState(queryClient).reissueNotBefore - Date.now()
        if (wait > 0) {
          retryTimer = setTimeout(attempt, wait)
          return
        }
        try {
          credentials = await chatApi.issueMqttCredentials()
        } catch (error) {
          if (disposed) return
          if (error instanceof HttpError && error.status === 401) {
            writeState(queryClient, { credentials: null })
            handlers.current.onUnauthorized()
            return
          }
          if (error instanceof HttpError && error.status === 503) unusable = true
          scheduleRetry()
          return
        }
        writeState(queryClient, { credentials })
        issuedFresh = true
        if (disposed) return
      }
      const current = credentials
      connection = connectMqtt(
        { url: current.url || defaultMqttUrl(), username: current.username, password: current.password, clientId: current.client_id, topic: current.topic },
        {
          onConnect: () => {
            if (disposed) return
            failures = 0
            everConnected = true
            issuedFresh = false
            writeState(queryClient, { rejected: 0, reissueNotBefore: 0 })
            setStatus('connected')
            handlers.current.onConnected()
          },
          onMessage: (payload) => {
            const message = parseEvent(payload)
            if (message && !disposed) handlers.current.onMessage(message)
          },
          onAuthFailed: () => {
            // 계정이 지워졌거나(만료 정리) 거부됨: 다음 시도에서 접속 정보를 새로 받는다.
            // 방금 받은 접속 정보까지 거부되면 다시 받기를 1, 2, 4 ... 15분 미룬다.
            const state = readState(queryClient)
            if (state.credentials?.username !== current.username) return
            if (issuedFresh) {
              const rejected = state.rejected + 1
              writeState(queryClient, { credentials: null, rejected, reissueNotBefore: Date.now() + reissueDelay(rejected) })
            } else {
              writeState(queryClient, { credentials: null })
            }
            issuedFresh = false
          },
          onSubscribeFailed: () => {
            unusable = true
          },
          onClose: () => {
            connection = null
            scheduleRetry()
          },
        },
      )
    }

    void attempt()

    return () => {
      disposed = true
      clearTimeout(graceTimer)
      clearTimeout(retryTimer)
      connection?.end()
      connection = null
      // 접속 정보는 지우지 않는다 (화면에 다시 들어오면 그대로 쓴다). 다음 접속(화면 재진입, 로그인 회복)은 처음 접속 중 상태에서 시작한다.
      setStatus('connecting')
    }
  }, [enabled, queryClient])

  return enabled ? status : 'connecting'
}
