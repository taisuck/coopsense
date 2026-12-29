import { Alert } from 'react-bootstrap'
import { Navigate, useLocation } from 'react-router-dom'
import { authApi } from '../../shared/api/authApi.ts'
import { BrandSymbol, BrandWordmark } from '../../shared/components/BrandLogo.tsx'
import { ROUTES } from '../../shared/constants/routes.ts'
import { useMe } from '../../shared/hooks/useMe.ts'

// Google 로그인 버튼 안내(흰 바탕, 회색 테두리, Google Sans 500 14px)를 따른 모양
const GOOGLE_BUTTON_STYLE = {
  maxWidth: 320,
  height: 40,
  padding: '0 12px',
  gap: 10,
  background: '#ffffff',
  border: '1px solid #747775',
  color: '#1f1f1f',
  fontFamily: "'Google Sans', 'Noto Sans KR', system-ui, sans-serif",
  fontWeight: 500,
  fontSize: 14,
  lineHeight: '20px',
}

// 로고를 가운데에 크게 두고, 바로 아래에 Google 로그인 버튼 하나만 둔다.
// 쓰던 중에 만료되어 왔으면(state.expired) 버튼 위에 이유를 알린다.
export default function LoginPage() {
  const { data: me } = useMe()
  const expired = (useLocation().state as { expired?: boolean } | null)?.expired === true

  if (me) {
    return <Navigate to={ROUTES.dashboard} replace />
  }

  return (
    <main className="d-flex flex-column align-items-center bg-white px-4 py-5" style={{ minHeight: '100vh' }}>
      <div className="flex-grow-1 w-100 d-flex flex-column align-items-center justify-content-center gap-4">
        <BrandSymbol size={144} />
        <h1 className="m-0 d-flex justify-content-center">
          <BrandWordmark height={60} />
        </h1>
        {expired && (
          <Alert variant="danger" className="mb-0">
            로그인이 만료되었습니다. 다시 로그인해 주세요.
          </Alert>
        )}
        <a
          href={authApi.googleLoginUrl}
          className="btn rounded-pill w-100 d-flex align-items-center justify-content-center mt-2"
          style={GOOGLE_BUTTON_STYLE}
        >
          <span
            aria-hidden="true"
            className="d-inline-flex align-items-center justify-content-center fw-bold flex-shrink-0"
            style={{ width: 20, height: 20, color: '#1a56c4', fontSize: 16 }}
          >
            G
          </span>
          <span>Google 계정으로 로그인</span>
        </a>
      </div>
    </main>
  )
}
