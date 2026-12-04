import { Navigate } from 'react-router-dom'
import { authApi } from '../../shared/api/authApi.ts'
import { BrandSymbol, BrandWordmark } from '../../shared/components/BrandLogo.tsx'
import { ProviderLogo } from '../../shared/components/ProviderLogo.tsx'
import { ROUTES } from '../../shared/constants/routes.ts'
import { useMe } from '../../shared/hooks/useMe.ts'

// 로고를 가운데에 크게 두고, 아래에 Google 로그인 버튼 하나만 둔다.
export default function LoginPage() {
  const { data: me } = useMe()

  if (me) {
    return <Navigate to={ROUTES.dashboard} replace />
  }

  return (
    <main className="d-flex flex-column align-items-center bg-white px-4 py-5" style={{ minHeight: '100vh' }}>
      <div className="flex-grow-1 d-flex flex-column align-items-center justify-content-center gap-4">
        <BrandSymbol size={144} />
        <h1 className="m-0 d-flex justify-content-center">
          <BrandWordmark height={60} />
        </h1>
      </div>
      <a
        href={authApi.googleLoginUrl}
        className="btn btn-outline-secondary text-body rounded-pill w-100 d-flex align-items-center justify-content-center gap-3 fw-medium mb-4"
        style={{ maxWidth: 400, minHeight: 56 }}
      >
        <ProviderLogo provider="google" size={28} />
        <span>Google로 계속하기</span>
      </a>
    </main>
  )
}
