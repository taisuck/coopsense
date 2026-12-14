/// <reference types="vite/client" />

// .env에서 읽는 값의 타입
interface ImportMetaEnv {
  readonly VITE_API_BASE_URL: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
