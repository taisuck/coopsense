import { useState } from 'react'
import { Collapse, Nav } from 'react-bootstrap'
import { NavLink } from 'react-router-dom'
import { ROUTES } from '../../constants/routes.ts'
import type { Me } from '../../types/user.ts'
import { initialOf } from '../../utils/format.ts'
import { BrandLogo } from '../BrandLogo.tsx'
import { Icon } from '../Icon.tsx'

interface MenuLink {
  to: string
  label: string
  icon: string
}

// 하위 메뉴를 펼치고 접는 묶음
interface MenuFolder {
  label: string
  icon: string
  children: MenuLink[]
}

type MenuItem = MenuLink | MenuFolder

const MENU: { group: string; items: MenuItem[] }[] = [
  {
    group: '개요',
    items: [
      { to: ROUTES.dashboard, label: '대시보드', icon: 'grid-1x2' },
      { label: '주식', icon: 'graph-up', children: [{ to: ROUTES.watchlist, label: '관심주식', icon: 'star-fill' }] },
    ],
  },
  {
    group: '사용자',
    items: [
      { to: ROUTES.users, label: '사용자 관리', icon: 'people' },
      { to: ROUTES.roles, label: '역할 · 권한', icon: 'shield-lock' },
    ],
  },
  {
    group: '인증',
    items: [
      { to: ROUTES.socialProviders, label: '소셜 인증 설정', icon: 'key' },
      { to: ROUTES.apiKeys, label: 'API 키 관리', icon: 'key' },
    ],
  },
  {
    group: '운영',
    items: [{ to: ROUTES.logs, label: '로그', icon: 'journal-text' }],
  },
]

function MenuLinkItem({ item, indent = false }: { item: MenuLink; indent?: boolean }) {
  return (
    <Nav.Link
      as={NavLink}
      to={item.to}
      className="d-flex align-items-center gap-2 link-dark"
      style={indent ? { paddingLeft: '2.25rem' } : undefined}
    >
      <Icon name={item.icon} />
      <span>{item.label}</span>
    </Nav.Link>
  )
}

function MenuFolderItem({ folder }: { folder: MenuFolder }) {
  const [open, setOpen] = useState(true)
  return (
    <div>
      <button
        type="button"
        className="btn w-100 d-flex align-items-center gap-2 px-3 py-2 fw-medium text-body border-0"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <Icon name={folder.icon} />
        <span>{folder.label}</span>
        <span className="ms-auto">
          <Icon name={open ? 'chevron-down' : 'chevron-right'} size={12} />
        </span>
      </button>
      <Collapse in={open}>
        <div>
          <div className="d-flex flex-column gap-1 mt-1">
            {folder.children.map((child) => (
              <MenuLinkItem key={child.to} item={child} indent />
            ))}
          </div>
        </div>
      </Collapse>
    </div>
  )
}

export function Sidebar({ me }: { me: Me }) {
  return (
    <div className="d-flex flex-column bg-white h-100">
      <div className="d-flex align-items-center px-3 border-bottom" style={{ height: 64 }}>
        <BrandLogo size="md" />
      </div>
      <Nav as="nav" variant="pills" aria-label="주 메뉴" className="flex-column flex-nowrap gap-1 p-2 flex-grow-1">
        {MENU.map((section) => (
          <div key={section.group} className="d-flex flex-column gap-1">
            <div className="px-3 pt-3 pb-1 small fw-bold text-body-secondary">{section.group}</div>
            {section.items.map((item) =>
              'children' in item ? <MenuFolderItem key={item.label} folder={item} /> : <MenuLinkItem key={item.to} item={item} />,
            )}
          </div>
        ))}
      </Nav>
      <div className="d-flex align-items-center gap-2 p-3 border-top">
        {me.picture ? (
          <img src={me.picture} alt="" width={36} height={36} className="rounded-circle flex-shrink-0" referrerPolicy="no-referrer" />
        ) : (
          <span
            className="d-inline-flex align-items-center justify-content-center rounded-circle bg-primary-subtle text-primary-emphasis fw-bold flex-shrink-0"
            style={{ width: 36, height: 36 }}
            aria-hidden="true"
          >
            {initialOf(me.name, me.email)}
          </span>
        )}
        <div className="small text-truncate">
          <div className="fw-bold text-truncate">{me.name ?? '이름 없음'}</div>
          <div className="text-body-secondary text-truncate">{me.email}</div>
        </div>
      </div>
    </div>
  )
}
