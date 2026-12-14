import { Form, Table } from 'react-bootstrap'
import { Icon } from '../../../shared/components/Icon.tsx'
import { LinkButton } from '../../../shared/components/LinkButton.tsx'
import { ProviderLogo } from '../../../shared/components/ProviderLogo.tsx'
import { RoleBadge, StatusBadge } from '../../../shared/components/UserBadges.tsx'
import { UserAvatar } from '../../../shared/components/UserAvatar.tsx'
import { PROVIDERS } from '../../../shared/constants/providers.ts'
import { ROUTES } from '../../../shared/constants/routes.ts'
import type { UserSummary } from '../../../shared/types/user.ts'
import { formatDateTime } from '../../../shared/utils/format.ts'
import { useUserFilterStore } from '../stores/useUserFilterStore.ts'

const COLUMNS = ['이름', '이메일', '역할', '로그인 방식', '상태', '최근 로그인', '작업']

export function UserTable({ rows }: { rows: UserSummary[] }) {
  const { selected, toggleSelected, setSelected } = useUserFilterStore()
  const allChecked = rows.length > 0 && rows.every((r) => selected.includes(r.id))

  return (
    <Table hover responsive className="align-middle mb-0">
      <thead className="table-light">
        <tr>
          <th scope="col">
            <Form.Check
              aria-label="전체 선택"
              checked={allChecked}
              disabled={rows.length === 0}
              onChange={() => setSelected(allChecked ? [] : rows.map((r) => r.id))}
            />
          </th>
          {COLUMNS.map((c) => (
            <th key={c} scope="col" className="text-nowrap">
              {c}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((u) => {
          const checked = selected.includes(u.id)
          const label = u.name ?? u.email ?? u.id
          return (
            <tr key={u.id} className={checked ? 'table-active' : undefined}>
              <td>
                <Form.Check aria-label={`${label} 선택`} checked={checked} onChange={() => toggleSelected(u.id)} />
              </td>
              <td>
                <div className="d-flex align-items-center gap-2">
                  <UserAvatar name={u.name} email={u.email} picture={u.picture} />
                  <div className="text-nowrap">
                    <div className="fw-medium">{u.name ?? '이름 없음'}</div>
                    <div className="small text-body-secondary">가입 {formatDateTime(u.created_at).slice(0, 10)}</div>
                  </div>
                </div>
              </td>
              <td className="text-body-secondary">{u.email ?? '-'}</td>
              <td>
                <RoleBadge role={u.role} />
              </td>
              <td>
                <div className="d-flex gap-1">
                  {u.providers.length === 0 && <span className="text-body-secondary">-</span>}
                  {u.providers.map((p) => (
                    <span key={p} title={PROVIDERS[p]?.name ?? p} className="d-inline-flex">
                      <ProviderLogo provider={p} />
                      <span className="visually-hidden">{PROVIDERS[p]?.name ?? p}</span>
                    </span>
                  ))}
                </div>
              </td>
              <td>
                <StatusBadge status={u.status} />
              </td>
              <td className="text-nowrap text-body-secondary">{formatDateTime(u.last_login_at)}</td>
              <td className="text-nowrap">
                <LinkButton to={ROUTES.userDetail(u.id)} variant="light" size="sm" ariaLabel={`${label} 상세 보기`}>
                  <Icon name="pencil" />
                </LinkButton>
              </td>
            </tr>
          )
        })}
      </tbody>
    </Table>
  )
}
