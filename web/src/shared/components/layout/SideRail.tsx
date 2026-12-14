import { NavLink, useLocation } from 'react-router-dom'
import { ROUTES } from '../../constants/routes.ts'
import { useLogout } from '../../hooks/useLogout.ts'
import type { Me } from '../../types/user.ts'
import { Icon, type IconName } from '../Icon.tsx'
import { UserAvatar } from '../UserAvatar.tsx'

const ITEMS: { to: string; label: string; icon: IconName; end?: boolean }[] = [
  { to: ROUTES.dashboard, label: '대시보드', icon: 'dashboard' },
  { to: ROUTES.stocks, label: '주식', icon: 'stocks' },
  { to: ROUTES.chat, label: '채팅', icon: 'chat' },
  // 설정 아래 어느 화면이든 설정 아이콘을 켠다.
  { to: '/settings', label: '설정', icon: 'settings' },
]

// 왼쪽 아이콘 레일. 위는 화면 이동, 아래는 내 계정과 로그아웃
export function SideRail({ me }: { me: Me }) {
  const logout = useLogout()
  const { pathname } = useLocation()
  return (
    <aside className="cs-rail" aria-label="사이드 레일">
      <nav className="cs-rail-group" aria-label="주 메뉴">
        {ITEMS.map((item) => (
          <NavLink
            key={item.to}
            to={item.to === '/settings' ? ROUTES.settingsApiKeys : item.to}
            className={({ isActive }) => {
              const settingsActive = item.to === '/settings' && pathname.startsWith('/settings')
              return `cs-rail-link${isActive || settingsActive ? ' active' : ''}`
            }}
            aria-label={item.label}
            title={item.label}
          >
            <Icon name={item.icon} />
          </NavLink>
        ))}
      </nav>
      <div style={{ flex: 1 }} />
      <div className="cs-rail-group">
        <UserAvatar me={me} size={42} />
        <button
          type="button"
          className="cs-rail-link"
          aria-label="로그아웃"
          title="로그아웃"
          onClick={() => logout.mutate()}
          disabled={logout.isPending}
        >
          <Icon name="logout" />
        </button>
      </div>
    </aside>
  )
}
