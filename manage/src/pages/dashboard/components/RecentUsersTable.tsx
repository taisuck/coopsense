import type { UseQueryResult } from '@tanstack/react-query'
import { Table } from 'react-bootstrap'
import { Link } from 'react-router-dom'
import { LoadError, Loading } from '../../../shared/components/QueryState.tsx'
import { SectionCard } from '../../../shared/components/SectionCard.tsx'
import { RoleBadge, StatusBadge } from '../../../shared/components/UserBadges.tsx'
import { ROUTES } from '../../../shared/constants/routes.ts'
import type { UserListResponse } from '../../../shared/types/user.ts'
import { formatDateTime } from '../../../shared/utils/format.ts'

// 최근 회원 표. timeField로 어떤 시각을 보여줄지 고른다.
export function RecentUsersTable({
  title,
  query,
  timeField,
  timeLabel,
}: {
  title: string
  query: UseQueryResult<UserListResponse>
  timeField: 'last_login_at' | 'created_at'
  timeLabel: string
}) {
  return (
    <SectionCard
      title={title}
      action={
        <Link to={ROUTES.users} className="small text-decoration-none">
          전체 보기
        </Link>
      }
    >
      {query.isPending ? (
        <Loading />
      ) : query.isError ? (
        <LoadError error={query.error} onRetry={() => void query.refetch()} />
      ) : query.data.items.length === 0 ? (
        <p className="text-body-secondary mb-0">아직 회원이 없습니다.</p>
      ) : (
        <Table responsive className="align-middle mb-0">
          <thead className="table-light">
            <tr>
              <th>사용자</th>
              <th>역할</th>
              <th>상태</th>
              <th>{timeLabel}</th>
            </tr>
          </thead>
          <tbody>
            {query.data.items.map((u) => (
              <tr key={u.id}>
                <td>
                  <Link to={ROUTES.userDetail(u.id)} className="fw-medium text-decoration-none">
                    {u.name ?? '이름 없음'}
                  </Link>
                  <div className="small text-body-secondary">{u.email}</div>
                </td>
                <td>
                  <RoleBadge role={u.role} />
                </td>
                <td>
                  <StatusBadge status={u.status} />
                </td>
                <td className="text-body-secondary text-nowrap">{formatDateTime(u[timeField])}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </SectionCard>
  )
}
