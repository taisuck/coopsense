/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // .env 값을 읽는다. 세 번째 인자 ''는 VITE_가 없는 키도 읽겠다는 뜻이다.
  const env = loadEnv(mode, process.cwd(), '')

  return {
    plugins: [react()],
    server: {
      port: Number(env.DEV_SERVER_PORT || 5173),
      // 백엔드(FastAPI)로 API 요청을 넘겨서 쿠키를 같은 출처로 주고받는다.
      proxy: {
        '/api': env.DEV_PROXY_TARGET || 'http://localhost:8000',
        // 채팅 결과 알림(MQTT over WebSocket). 브라우저는 같은 출처 ws://localhost:<port>/mqtt로 접속하고
        // 개발 서버가 브로커(Mosquitto의 websockets 리스너)로 넘긴다. 경로는 그대로 넘긴다.
        '/mqtt': {
          target: env.DEV_MQTT_PROXY_TARGET || 'ws://localhost:9001',
          ws: true,
          changeOrigin: true,
        },
      },
    },
    test: {
      environment: 'jsdom',
      setupFiles: ['./src/test/setup.ts'],
      css: false,
    },
  }
})
