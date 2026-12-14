import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ROUTES } from '../../constants/routes.ts'
import { useLogout } from '../../hooks/useLogout.ts'
import type { Me } from '../../types/user.ts'
import { BrandLogo } from '../BrandLogo.tsx'
import { Icon } from '../Icon.tsx'
import { UserAvatar } from '../UserAvatar.tsx'

// 상단 바: 왼쪽 로고, 오른쪽 알림과 프로필 메뉴
export function TopBar({ me }: { me: Me }) {
  const [menuOpen, setMenuOpen] = useState(false)
  const boxRef = useRef<HTMLDivElement>(null)
  const logout = useLogout()
  const name = me.name || '내 계정'

  // 메뉴 밖을 누르거나 Esc를 누르면 닫는다.
  useEffect(() => {
    if (!menuOpen) return
    const onPointer = (e: PointerEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setMenuOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [menuOpen])

  const close = () => setMenuOpen(false)

  return (
    <header className="cs-topbar">
      <Link to={ROUTES.dashboard} className="cs-logo-pill" aria-label="coopsense 대시보드">
        <BrandLogo />
      </Link>
      <div className="cs-top-actions" ref={boxRef}>
        {/* 알림 API가 아직 없어 버튼만 둔다. */}
        <button type="button" className="cs-icon-btn" aria-label="알림" title="알림 (준비 중)" disabled>
          <Icon name="bell" size={20} />
        </button>
        <div aria-hidden="true" className="cs-divider-v" />
        <button
          type="button"
          className="cs-profile-btn"
          aria-label="프로필 메뉴"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((open) => !open)}
        >
          <UserAvatar me={me} />
          <span className="cs-profile-text">
            <span className="cs-profile-name">{name}</span>
            <span className="cs-profile-email">{me.email}</span>
          </span>
          <Icon name="chevronDown" size={16} />
        </button>
        {menuOpen && (
          <div className="cs-menu" role="menu" aria-label="프로필 메뉴">
            <div className="cs-menu-head">
              <UserAvatar me={me} size={36} />
              <span className="cs-profile-text">
                <span className="cs-profile-name">{name}</span>
                <span className="cs-profile-email">{me.email}</span>
              </span>
            </div>
            <Link className="cs-menu-item" role="menuitem" to={ROUTES.settingsProfile} onClick={close}>
              <Icon name="user" size={16} />
              프로필 수정
            </Link>
            <Link className="cs-menu-item" role="menuitem" to={ROUTES.settingsPassword} onClick={close}>
              <Icon name="lock" size={16} />
              비밀번호
            </Link>
            <div aria-hidden="true" className="cs-menu-sep" />
            <button
              type="button"
              className="cs-menu-item is-danger"
              role="menuitem"
              onClick={() => logout.mutate()}
              disabled={logout.isPending}
            >
              <Icon name="logout" size={16} />
              로그아웃
            </button>
          </div>
        )}
      </div>
    </header>
  )
}
