// 브라우저 MQTT 연결의 얇은 래퍼. 테스트에서는 이 모듈을 vi.mock으로 가짜로 바꾼다.
// mqtt.js는 채팅 화면에 들어갈 때만 불러온다 (다른 화면의 번들 크기를 늘리지 않게).

export interface MqttConnectOptions {
  url: string
  username: string
  password: string
  clientId: string
  topic: string
}

export interface MqttConnectionHandlers {
  // 접속하고 토픽 구독까지 끝났을 때
  onConnect: () => void
  // 구독한 토픽으로 메시지가 왔을 때 (UTF-8 문자열)
  onMessage: (payload: string) => void
  // 브로커가 계정·비밀번호를 거부했을 때 (접속 정보를 다시 받아야 한다)
  onAuthFailed: () => void
  // 브로커가 구독을 거부했을 때
  onSubscribeFailed: () => void
  // 연결이 끝났을 때 (한 연결에 한 번). end()로 직접 닫은 경우에는 부르지 않는다.
  onClose: () => void
}

export interface MqttConnection {
  end: () => void
}

// CONNACK 거부 코드: MQTT 3.1.1 (4 계정 오류, 5 권한 없음), MQTT 5 (134 계정 오류, 135 권한 없음)
const AUTH_FAILURE_CODES = new Set([4, 5, 134, 135])

export function connectMqtt(options: MqttConnectOptions, handlers: MqttConnectionHandlers): MqttConnection {
  let ended = false
  let closed = false
  let client: { end: (force?: boolean) => unknown } | null = null

  const finish = () => {
    if (closed) return
    closed = true
    client?.end(true)
    if (!ended) handlers.onClose()
  }

  import('mqtt')
    .then(({ default: mqtt }) => {
      if (ended) return
      const c = mqtt.connect(options.url, {
        username: options.username,
        password: options.password,
        clientId: options.clientId,
        clean: true,
        // 재접속은 화면(useChatRealtime)이 직접 한다. 인증 실패 때 접속 정보를 새로 받아야 하기 때문이다.
        reconnectPeriod: 0,
        connectTimeout: 10_000,
        keepalive: 30,
      })
      client = c
      c.on('connect', () => {
        // SUBACK 거부: MQTT 3.1.1은 0x80(128), MQTT 5는 0x80 이상의 reason code(예: 135 권한 없음)
        c.subscribe(options.topic, { qos: 1 }, (error, granted) => {
          if (ended || closed) return
          if (error || !granted || granted.some((g) => g.qos >= 128)) {
            handlers.onSubscribeFailed()
            finish()
            return
          }
          handlers.onConnect()
        })
      })
      c.on('message', (_topic, payload) => {
        if (ended || closed) return
        handlers.onMessage(typeof payload === 'string' ? payload : new TextDecoder().decode(payload))
      })
      c.on('error', (error) => {
        const code = (error as { code?: unknown }).code
        if (typeof code === 'number' && AUTH_FAILURE_CODES.has(code) && !ended) handlers.onAuthFailed()
      })
      c.on('close', finish)
    })
    .catch(() => finish())

  return {
    end: () => {
      ended = true
      closed = true
      client?.end(true)
    },
  }
}
