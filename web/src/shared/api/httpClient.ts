// 백엔드 API 호출 공통 함수. 기본 경로는 .env의 VITE_API_BASE_URL에서 읽는다.
export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '/api/v1'

export class HttpError extends Error {
  readonly status: number
  readonly body: unknown

  constructor(status: number, body: unknown) {
    super(errorMessage(status, body))
    this.status = status
    this.body = body
  }
}

// 백엔드 오류 본문({ detail })에서 사람이 읽을 문구를 꺼낸다.
function errorMessage(status: number, body: unknown): string {
  const detail = (body as { detail?: unknown } | null)?.detail
  if (typeof detail === 'string') return detail
  if (Array.isArray(detail)) return '입력값을 확인해 주세요.'
  return `요청을 처리하지 못했습니다. (HTTP ${status})`
}

// 동시에 여러 요청이 401을 받아도 토큰 갱신은 한 번만 한다.
// 갱신했으면 true, 로그인이 만료되었으면 false. 서버나 네트워크의 일시 오류면 만료인지 알 수 없으므로 오류를 던진다.
// 원래 요청의 응답이 아니므로 상태 코드가 있는 HttpError로 던지지 않는다. (화면이 503, 404 등을 다르게 처리한다)
let refreshing: Promise<boolean> | null = null

function refreshTokens(): Promise<boolean> {
  refreshing ??= fetch(`${API_BASE_URL}/auth/refresh`, { method: 'POST', credentials: 'include' })
    .catch(() => null)
    .then((r) => {
      if (!r || r.status >= 500 || r.status === 429) {
        throw new Error('로그인 상태를 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.')
      }
      return r.ok
    })
    .finally(() => {
      refreshing = null
    })
  return refreshing
}

// 토큰을 갱신해도 401이면 로그인이 만료된 것이다. 듣는 곳(AppLayout 등)에 알린다. 돌려주는 함수를 부르면 그만 듣는다.
const expiryListeners = new Set<() => void>()

export function onSessionExpired(listener: () => void): () => void {
  expiryListeners.add(listener)
  return () => {
    expiryListeners.delete(listener)
  }
}

async function send(path: string, init: RequestInit): Promise<Response> {
  const headers = new Headers(init.headers)
  if (init.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  return fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers,
    credentials: 'include', // 인증 쿠키(HttpOnly)를 함께 보낸다.
  })
}

// access 토큰이 만료되어 401이 오면 refresh 후 한 번 더 시도한다. (/auth/* 요청은 제외)
// 응답 본문을 직접 읽어야 하는 요청(스트리밍 등)은 이 함수를 쓴다.
export async function fetchWithRefresh(path: string, init: RequestInit = {}): Promise<Response> {
  let response = await send(path, init)
  if (response.status !== 401 || path.startsWith('/auth/')) return response
  if (await refreshTokens()) response = await send(path, init)
  if (response.status === 401) expiryListeners.forEach((listener) => listener())
  return response
}

export async function httpClient<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetchWithRefresh(path, init)

  if (!response.ok) {
    const body = await response.json().catch(() => null)
    throw new HttpError(response.status, body)
  }

  if (response.status === 204) {
    return undefined as T
  }
  return (await response.json()) as T
}

// 쿼리 문자열을 만든다. 빈 값(undefined, '')은 뺀다.
export function toQuery(params: Record<string, string | number | boolean | undefined>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') search.set(key, String(value))
  }
  const text = search.toString()
  return text ? `?${text}` : ''
}
