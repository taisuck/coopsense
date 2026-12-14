import { NavLink } from 'react-router-dom'
import { Icon, type IconName } from '../../../shared/components/Icon.tsx'
import { ROUTES } from '../../../shared/constants/routes.ts'

const ITEMS: { to: string; label: string; desc: string; icon: IconName }[] = [
  { to: ROUTES.settingsApiKeys, label: 'API 키', desc: '외부 연동에 쓰는 키 관리', icon: 'key' },
  { to: ROUTES.settingsProfile, label: '프로필 수정', desc: '이름, 사진, 표시 정보', icon: 'user' },
  { to: ROUTES.settingsPassword, label: '비밀번호', desc: '비밀번호 변경과 보안', icon: 'lock' },
]

export function SettingsNav() {
  return (
    <nav className="cs-settings-nav" aria-label="설정 메뉴">
      {ITEMS.map((item) => (
        <NavLink key={item.to} to={item.to} className="cs-settings-link">
          <span className="cs-settings-icon">
            <Icon name={item.icon} size={16} />
          </span>
          <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
            <span className="cs-settings-label">{item.label}</span>
            <span className="cs-settings-desc">{item.desc}</span>
          </span>
        </NavLink>
      ))}
    </nav>
  )
}
