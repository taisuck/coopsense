import { Navigate, Outlet } from 'react-router-dom'
import { ROUTES } from '../../constants/routes.ts'
import { useMe } from '../../hooks/useMe.ts'
import { useSessionExpiry } from '../../hooks/useSessionExpiry.ts'
import { SideRail } from './SideRail.tsx'
import { TopBar } from './TopBar.tsx'

// 로그인한 사용자만 보는 화면의 틀: 상단 바, 왼쪽 레일, 본문(Outlet)
export function AppLayout() {
  const { data: me, isPending, isError } = useMe()
  const expired = useSessionExpiry()

  // 쓰던 중에 만료되었으면 로그인 화면에서 이유를 알린다.
  if (expired) {
    return <Navigate to={ROUTES.login} replace state={{ expired: true }} />
  }

  if (isPending) {
    return (
      <div className="cs-app" role="status">
        <span className="cs-sr-only">불러오는 중</span>
      </div>
    )
  }
  // 이미 받은 내 정보가 있으면, 다시 확인하다 난 일시 오류로 보던 화면을 없애지 않는다.
  if (isError && me === undefined) {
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
