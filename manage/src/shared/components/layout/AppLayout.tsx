import { Alert, Button, Spinner } from 'react-bootstrap'
import { Navigate, Outlet, useLocation, useMatches } from 'react-router-dom'
import { ROUTES } from '../../constants/routes.ts'
import { useLogout } from '../../hooks/useLogout.ts'
import { useMe } from '../../hooks/useMe.ts'
import { useSessionExpiry } from '../../hooks/useSessionExpiry.ts'
import { AuthLayout } from '../AuthLayout.tsx'
import { Sidebar } from './Sidebar.tsx'
import { Topbar } from './Topbar.tsx'

// 라우트의 handle에 적은 crumb를 상단 경로 표시에 쓴다.
export interface RouteHandle {
  crumb: string
}

function FullScreen({ children }: { children: React.ReactNode }) {
  return (
    <div className="d-flex flex-column align-items-center justify-content-center gap-3 bg-body-tertiary p-3" style={{ minHeight: '100vh' }}>
      {children}
    </div>
  )
}

function Forbidden() {
  const logout = useLogout()
  return (
    <AuthLayout subtitle="관리자 페이지">
      <h1 className="h4 fw-bold mb-0">관리자 권한이 필요합니다</h1>
      <p className="text-body-secondary mb-0">이 계정은 관리자 페이지를 볼 수 없습니다. 관리자에게 권한을 요청하세요.</p>
      <Button variant="outline-secondary" onClick={() => logout.mutate()} disabled={logout.isPending}>
        다른 계정으로 로그인
      </Button>
    </AuthLayout>
  )
}

// 관리자 화면 틀. 로그인하지 않았으면 로그인 화면으로, 관리자가 아니면 안내 화면을 보여준다.
export function AppLayout() {
  const { data: me, isPending, isError, error, refetch } = useMe()
  const expired = useSessionExpiry()
  const matches = useMatches()
  const location = useLocation()
  const handle = matches.at(-1)?.handle as RouteHandle | undefined

  // 쓰던 중에 만료되었으면 로그인 화면에서 이유를 알린다.
  if (expired) {
    return <Navigate to={ROUTES.login} replace state={{ expired: true }} />
  }

  if (isPending) {
    return (
      <FullScreen>
        <Spinner animation="border" variant="primary" role="status">
          <span className="visually-hidden">불러오는 중</span>
        </Spinner>
      </FullScreen>
    )
  }
  // 이미 받은 내 정보가 있으면, 다시 확인하다 난 일시 오류로 보던 화면을 없애지 않는다.
  if (isError && me === undefined) {
    return (
      <FullScreen>
        <Alert variant="danger" className="mb-0">
          로그인 정보를 확인하지 못했습니다. {error.message}
        </Alert>
        <Button variant="outline-primary" onClick={() => void refetch()}>
          다시 시도
        </Button>
      </FullScreen>
    )
  }
  if (!me) {
    return <Navigate to={ROUTES.login} replace state={{ from: location.pathname }} />
  }
  if (me.role !== 'admin') {
    return <Forbidden />
  }

  return (
    <div className="d-flex flex-wrap bg-body-tertiary" style={{ minHeight: '100vh' }}>
      <div className="bg-white border-end" style={{ flex: '1 1 256px' }}>
        <Sidebar me={me} />
      </div>
      <div style={{ flex: '999 1 600px', minWidth: 0 }}>
        <Topbar crumb={handle?.crumb ?? ''} />
        <main className="p-4 d-flex flex-column gap-4">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
