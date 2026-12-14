import { PROVIDERS, type LogoProvider } from '../constants/providers.ts'

// 소셜 제공자 로고 자리. 실제 로고 대신 글자와 브랜드 색으로 표시한다.
export function ProviderLogo({ provider, size = 24 }: { provider: LogoProvider; size?: number }) {
  const p = PROVIDERS[provider]
  return (
    <span
      aria-hidden="true"
      className="d-inline-flex align-items-center justify-content-center rounded-2 border fw-bold flex-shrink-0"
      style={{
        width: size,
        height: size,
        background: p.background,
        color: p.color,
        fontSize: Math.round(size * 0.44),
      }}
    >
      {p.mark}
    </span>
  )
}
