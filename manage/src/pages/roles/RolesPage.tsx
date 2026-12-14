import { useState } from 'react'
import { Button } from 'react-bootstrap'
import { Icon } from '../../shared/components/Icon.tsx'
import { PageHeader } from '../../shared/components/PageHeader.tsx'
import { PermissionMatrix } from './components/PermissionMatrix.tsx'
import { RoleList } from './components/RoleList.tsx'
import { INITIAL_PERMISSIONS, ROLES } from './data.ts'

export default function RolesPage() {
  const [current, setCurrent] = useState(0)
  const [grid, setGrid] = useState(INITIAL_PERMISSIONS)

  const toggle = (menu: number, action: number) =>
    setGrid((prev) =>
      prev.map((role, r) =>
        r !== current ? role : role.map((row, m) => (m !== menu ? row : row.map((on, a) => (a === action ? !on : on)))),
      ),
    )

  return (
    <>
      <PageHeader
        title="역할 · 권한"
        description="역할별로 허용할 작업을 설정합니다 (예시 데이터, 저장 API 준비 중)"
        actions={
          <>
            <Button variant="outline-primary" className="d-inline-flex align-items-center gap-2">
              <Icon name="plus-lg" />
              <span>역할 추가</span>
            </Button>
            <Button>변경 저장</Button>
          </>
        }
      />
      <div className="d-flex flex-wrap gap-3 align-items-start">
        <div style={{ flex: '1 1 280px' }}>
          <RoleList roles={ROLES} current={current} onSelect={setCurrent} />
        </div>
        <div style={{ flex: '3 1 520px', minWidth: 0 }}>
          <PermissionMatrix roleName={ROLES[current].name} permissions={grid[current]} onToggle={toggle} />
        </div>
      </div>
    </>
  )
}
