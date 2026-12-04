// 백엔드 API 호출 공통 함수. 기본 경로는 .env의 VITE_API_BASE_URL에서 읽는다.
const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '/api/v1'

export class HttpError extends Error {
  readonly status: number
  readonly body: unknown

  constructor(status: number, body: unknown) {
    super(`HTTP ${status}`)
    this.status = status
    this.body = body
  }
}

export async function httpClient<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${BASE_URL}${path}`, {
    ...init,
    credentials: 'include', // 인증 쿠키(HttpOnly)를 함께 보낸다.
    headers: { 'Content-Type': 'application/json', ...init.headers },
  })

  if (!response.ok) {
    const body = await response.json().catch(() => null)
    throw new HttpError(response.status, body)
  }

  if (response.status === 204) {
    return undefined as T
  }
  return (await response.json()) as T
}
