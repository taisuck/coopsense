import { Navigate, Outlet } from 'react-router-dom'
import { ROUTES } from '../../constants/routes.ts'
import { useMe } from '../../hooks/useMe.ts'
import { SideRail } from './SideRail.tsx'
import { TopBar } from './TopBar.tsx'

// 로그인한 사용자만 보는 화면의 틀: 상단 바, 왼쪽 레일, 본문(Outlet)
export function AppLayout() {
  const { data: me, isPending, isError } = useMe()

  if (isPending) {
    return (
      <div className="cs-app" role="status">
        <span className="cs-sr-only">불러오는 중</span>
      </div>
    )
  }
  if (isError) {
    return (
      <div className="cs-app">
        <div className="cs-notice is-error" role="alert">
          서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.
        </div>
      </div>
    )
  }
  if (!me) {
    return <Navigate to={ROUTES.login} replace />
  }

  return (
    <div className="cs-app">
      <TopBar me={me} />
      <div className="cs-body">
        <SideRail me={me} />
        <Outlet />
      </div>
    </div>
  )
}
