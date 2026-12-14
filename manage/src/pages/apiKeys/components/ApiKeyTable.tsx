import { Button, Table } from 'react-bootstrap'
import { Icon } from '../../../shared/components/Icon.tsx'
import { SubtleBadge } from '../../../shared/components/SubtleBadge.tsx'
import { formatDate } from '../../../shared/utils/format.ts'
import { isExpiringSoon, maskKey, scopeOf, statusOf } from '../keyState.ts'
import type { ApiKey } from '../types.ts'

interface Props {
  rows: ApiKey[]
  // 전체 키 보기에서는 키 주인(user_id)을 함께 보여준다.
  showOwner: boolean
  revoking: boolean
  onRevoke: (key: ApiKey) => void
}

export function ApiKeyTable({ rows, showOwner, revoking, onRevoke }: Props) {
  return (
    <div className="table-responsive">
      <Table hover className="align-middle mb-0">
        <thead className="table-light">
          <tr>
            {['이름', '키', '권한', '상태', '생성일', '마지막 사용', '만료일', '작업'].map((h) => (
              <th key={h} scope="col" className="text-nowrap">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((key) => {
            const status = statusOf(key)
            const scope = scopeOf(key)
            const revoked = key.status === 'revoked'
            return (
              <tr key={key.id} className={revoked ? 'text-body-secondary' : undefined}>
                <td>
                  <div className="fw-medium">{key.name}</div>
                  <div className="small text-body-secondary font-monospace">{showOwner ? `사용자 ${key.user_id}` : key.id}</div>
                </td>
                <td className="font-monospace text-nowrap">{maskKey(key)}</td>
                <td>
                  <span title={key.scopes.join(', ')}>
                    <SubtleBadge tone={scope.tone}>{scope.label}</SubtleBadge>
                  </span>
                </td>
                <td>
                  <SubtleBadge tone={status.tone} pill>
                    {status.label}
                  </SubtleBadge>
                </td>
                <td className="text-nowrap text-body-secondary">{formatDate(key.created_at)}</td>
                <td className="text-nowrap text-body-secondary">{key.last_used_at ? formatDate(key.last_used_at) : '사용 안 함'}</td>
                <td className={`text-nowrap ${isExpiringSoon(key) ? 'text-warning-emphasis fw-medium' : 'text-body-secondary'}`}>
                  {revoked ? '-' : key.expires_at ? formatDate(key.expires_at) : '만료 없음'}
                </td>
                <td className="text-nowrap">
                  <Button
                    size="sm"
                    variant="outline-danger"
                    className="d-inline-flex align-items-center gap-1"
                    disabled={revoked || revoking}
                    aria-label={`${key.name} 폐기`}
                    onClick={() => onRevoke(key)}
                  >
                    <Icon name="trash" size={14} />
                    <span>폐기</span>
                  </Button>
                </td>
              </tr>
            )
          })}
        </tbody>
      </Table>
    </div>
  )
}
