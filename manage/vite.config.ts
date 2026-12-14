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
      },
    },
    test: {
      environment: 'jsdom',
      setupFiles: ['./src/test/setup.ts'],
      css: false,
    },
  }
})
