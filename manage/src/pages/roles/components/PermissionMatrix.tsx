import { Form, Table } from 'react-bootstrap'
import { SectionCard } from '../../../shared/components/SectionCard.tsx'
import { SubtleBadge } from '../../../shared/components/SubtleBadge.tsx'
import { ACTIONS, MENUS } from '../data.ts'

// permissions: [메뉴][작업] 허용 여부
export function PermissionMatrix({
  roleName,
  permissions,
  onToggle,
}: {
  roleName: string
  permissions: boolean[][]
  onToggle: (menu: number, action: number) => void
}) {
  return (
    <SectionCard title="권한 매트릭스" action={<SubtleBadge tone="primary">{roleName}</SubtleBadge>}>
      <Table responsive className="align-middle mb-0">
        <thead className="table-light">
          <tr>
            <th>메뉴</th>
            {ACTIONS.map((a) => (
              <th key={a} className="text-center">
                {a}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {MENUS.map((menu, m) => (
            <tr key={menu}>
              <th scope="row" className="fw-medium">
                {menu}
              </th>
              {ACTIONS.map((action, a) => (
                <td key={action} className="text-center">
                  <Form.Check
                    className="d-inline-block mb-0"
                    aria-label={`${menu} ${action}`}
                    checked={permissions[m][a]}
                    onChange={() => onToggle(m, a)}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </Table>
    </SectionCard>
  )
}
