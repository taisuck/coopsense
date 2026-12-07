import { Badge, Card, Nav } from 'react-bootstrap'
import { PageHeader } from '../../shared/components/PageHeader.tsx'
import { LoadError, Loading } from '../../shared/components/QueryState.tsx'
import { StatGrid } from '../../shared/components/StatCard.tsx'
import { UserFilter } from './components/UserFilter.tsx'
import { PagePagination } from '../../shared/components/PagePagination.tsx'
import { UserTable } from './components/UserTable.tsx'
import { useUsers, useUserStats } from './hooks/useUsers.ts'
import { useUserFilterStore } from './stores/useUserFilterStore.ts'
import { PAGE_SIZE, STATUS_TABS } from './types.ts'

export default function UserListPage() {
  const users = useUsers()
  const stats = useUserStats()
  const { tab, page, setTab, setPage } = useUserFilterStore()

  const s = stats.data
  const tabCount = { all: s?.total, active: s?.active, disabled: s?.disabled }
  const total = users.data?.total ?? 0
  const rows = users.data?.items ?? []

  return (
    <>
      <PageHeader title="사용자 관리" description="계정, 역할, 상태를 관리합니다" />
      {stats.isError ? (
        <LoadError error={stats.error} onRetry={() => void stats.refetch()} />
      ) : (
        <StatGrid
          items={[
            { label: '전체 사용자', value: s?.total ?? '-', caption: '등록된 계정', icon: 'people', tone: 'primary' },
            { label: '활성', value: s?.active ?? '-', caption: '로그인 가능', icon: 'check-circle', tone: 'success' },
            { label: '비활성', value: s?.disabled ?? '-', caption: '로그인 차단', icon: 'slash-circle', tone: 'warning' },
            { label: '관리자', value: s?.admin_count ?? '-', caption: '전체 권한', icon: 'shield-check', tone: 'secondary' },
          ]}
        />
      )}
      <Card as="section" className="border-0 shadow-sm">
        <Card.Body className="p-4 d-flex flex-column gap-3">
          <Nav variant="tabs" as="ul">
            {STATUS_TABS.map((t) => (
              <Nav.Item as="li" key={t.value}>
                <Nav.Link
                  as="button"
                  type="button"
                  active={t.value === tab}
                  className={t.value === tab ? undefined : 'link-secondary'}
                  onClick={() => setTab(t.value)}
                >
                  {t.label}{' '}
                  <Badge bg="secondary-subtle" text="secondary-emphasis">
                    {tabCount[t.value] ?? '-'}
                  </Badge>
                </Nav.Link>
              </Nav.Item>
            ))}
          </Nav>
          <UserFilter />
          {users.isError ? (
            <LoadError error={users.error} onRetry={() => void users.refetch()} />
          ) : users.isPending ? (
            <Loading />
          ) : (
            <>
              <UserTable rows={rows} />
              {rows.length === 0 && <p className="text-center text-body-secondary my-4">조건에 맞는 사용자가 없습니다.</p>}
            </>
          )}
          <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
            <span className="small text-body-secondary">
              전체 {total}명 중 {rows.length}명 표시
            </span>
            <PagePagination page={page} pageCount={Math.max(1, Math.ceil(total / PAGE_SIZE))} onChange={setPage} />
          </div>
        </Card.Body>
      </Card>
    </>
  )
}
