import { Breadcrumb, Button } from 'react-bootstrap'
import { Link } from 'react-router-dom'
import { ROUTES } from '../../constants/routes.ts'
import { useLogout } from '../../hooks/useLogout.ts'
import { Icon } from '../Icon.tsx'

export function Topbar({ crumb }: { crumb: string }) {
  const logout = useLogout()

  return (
    <header className="d-flex flex-wrap align-items-center gap-3 px-4 py-2 bg-white border-bottom" style={{ minHeight: 64 }}>
      <Breadcrumb aria-label="현재 위치" className="me-auto" listProps={{ className: 'mb-0' }}>
        <Breadcrumb.Item linkAs={Link} linkProps={{ to: ROUTES.dashboard }}>홈</Breadcrumb.Item>
        <Breadcrumb.Item active>{crumb}</Breadcrumb.Item>
      </Breadcrumb>
      <Button
        variant="outline-secondary"
        className="d-inline-flex align-items-center gap-2"
        disabled={logout.isPending}
        onClick={() => logout.mutate()}
      >
        <Icon name="box-arrow-right" />
        <span>로그아웃</span>
      </Button>
    </header>
  )
}
