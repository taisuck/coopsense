import { useState } from 'react'
import { Alert, Badge, Button, Card, Modal, Nav } from 'react-bootstrap'
import { Icon } from '../../shared/components/Icon.tsx'
import { PageHeader } from '../../shared/components/PageHeader.tsx'
import { PagePagination } from '../../shared/components/PagePagination.tsx'
import { LoadError, Loading } from '../../shared/components/QueryState.tsx'
import { StatGrid } from '../../shared/components/StatCard.tsx'
import { useMe } from '../../shared/hooks/useMe.ts'
import { ApiKeyTable } from './components/ApiKeyTable.tsx'
import { CreateKeyForm } from './components/CreateKeyForm.tsx'
import { NewKeyAlert } from './components/NewKeyAlert.tsx'
import { useAdminApiKeys, useCreateApiKey, useMyApiKeys, useRevokeApiKey } from './hooks/useApiKeys.ts'
import { isExpiringSoon, isUsable } from './keyState.ts'
import { ADMIN_PAGE_SIZE, EXPIRING_SOON_DAYS, type ApiKey, type ApiKeyCreate } from './types.ts'

type View = 'mine' | 'all'

const RECENT_DAYS = 7

export default function ApiKeysPage() {
  const me = useMe()
  const isAdmin = me.data?.role === 'admin'
  const [view, setView] = useState<View>('mine')
  const [page, setPage] = useState(0)
  const [showForm, setShowForm] = useState(false)
  const [newKey, setNewKey] = useState('')
  const [target, setTarget] = useState<ApiKey | null>(null)

  const mine = useMyApiKeys()
  const all = useAdminApiKeys({ offset: page * ADMIN_PAGE_SIZE, limit: ADMIN_PAGE_SIZE }, isAdmin && view === 'all')
  const create = useCreateApiKey()
  const revoke = useRevokeApiKey()

  const myKeys = mine.data ?? []
  // 목록을 받은 시각을 기준으로 센다. (렌더링 중 Date.now 호출을 피한다)
  const now = mine.dataUpdatedAt
  const recentSince = now - RECENT_DAYS * 86_400_000
  const count = (test: (k: ApiKey) => boolean) => (mine.data ? myKeys.filter(test).length : '-')

  const showingAll = isAdmin && view === 'all'
  const query = showingAll ? all : mine
  const rows = showingAll ? (all.data?.items ?? []) : myKeys
  const total = showingAll ? (all.data?.total ?? 0) : myKeys.length
  const pageCount = Math.max(1, Math.ceil(total / ADMIN_PAGE_SIZE))

  const submit = (body: ApiKeyCreate) => {
    create.mutate(body, {
      onSuccess: (created) => {
        setNewKey(created.key)
        setShowForm(false)
      },
    })
  }

  const confirmRevoke = () => {
    if (!target) return
    revoke.mutate({ id: target.id, admin: showingAll }, { onSettled: () => setTarget(null) })
  }

  const switchView = (next: View) => {
    setView(next)
    setPage(0)
  }

  return (
    <>
      <PageHeader
        title="API 키 관리"
        description="외부 서비스와 서버가 coopsense API를 호출할 때 쓰는 키를 발급하고 폐기합니다"
        actions={
          <Button
            className="d-inline-flex align-items-center gap-2"
            onClick={() => {
              create.reset()
              setShowForm((v) => !v)
            }}
          >
            <Icon name="plus-lg" />
            <span>API 키 생성</span>
          </Button>
        }
      />
      {mine.isError ? (
        <LoadError error={mine.error} onRetry={() => void mine.refetch()} />
      ) : (
        <StatGrid
          items={[
            { label: '활성 키', value: count((k) => isUsable(k, now)), caption: '사용 가능', icon: 'key', tone: 'success' },
            { label: '폐기된 키', value: count((k) => k.status === 'revoked'), caption: '호출 차단됨', icon: 'trash', tone: 'secondary' },
            {
              label: '최근 사용',
              value: count((k) => k.last_used_at !== null && new Date(k.last_used_at).getTime() >= recentSince),
              caption: `${RECENT_DAYS}일 안에 호출한 키`,
              icon: 'graph-up',
              tone: 'primary',
            },
            {
              label: '만료 임박',
              value: count((k) => isExpiringSoon(k, now)),
              caption: `${EXPIRING_SOON_DAYS}일 이내 만료`,
              icon: 'clock',
              tone: 'warning',
            },
          ]}
        />
      )}
      {newKey && <NewKeyAlert value={newKey} onDismiss={() => setNewKey('')} />}
      {showForm && (
        <CreateKeyForm pending={create.isPending} error={create.error} onCancel={() => setShowForm(false)} onCreate={submit} />
      )}
      <Card as="section" className="border-0 shadow-sm">
        <Card.Body className="p-4 d-flex flex-column gap-3">
          {isAdmin && (
            <Nav variant="tabs" as="ul">
              {(
                [
                  ['mine', '내 키'],
                  ['all', '전체 사용자 키'],
                ] as const
              ).map(([value, label]) => (
                <Nav.Item as="li" key={value}>
                  <Nav.Link
                    as="button"
                    type="button"
                    active={view === value}
                    className={view === value ? undefined : 'link-secondary'}
                    onClick={() => switchView(value)}
                  >
                    {label}
                  </Nav.Link>
                </Nav.Item>
              ))}
            </Nav>
          )}
          <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
            <h2 className="h6 fw-bold mb-0">
              {showingAll ? '전체 발급 키' : '발급된 키'}{' '}
              <Badge bg="primary-subtle" text="primary-emphasis">
                {total}
              </Badge>
            </h2>
            <span className="small text-body-secondary">전체 키는 발급 시 한 번만 표시됩니다</span>
          </div>
          {revoke.isError && (
            <Alert variant="danger" className="mb-0 py-2" dismissible onClose={() => revoke.reset()}>
              {revoke.error.message}
            </Alert>
          )}
          {query.isError ? (
            <LoadError error={query.error} onRetry={() => void query.refetch()} />
          ) : query.isPending ? (
            <Loading />
          ) : rows.length === 0 ? (
            <p className="text-center text-body-secondary my-4">
              {showingAll ? '발급된 API 키가 없습니다.' : '발급한 API 키가 없습니다. 위의 API 키 생성 버튼으로 만드세요.'}
            </p>
          ) : (
            <ApiKeyTable rows={rows} showOwner={showingAll} revoking={revoke.isPending} onRevoke={setTarget} />
          )}
          {showingAll && pageCount > 1 && (
            <div className="d-flex justify-content-end">
              <PagePagination page={page} pageCount={pageCount} onChange={setPage} />
            </div>
          )}
        </Card.Body>
      </Card>
      <Modal show={target !== null} onHide={() => setTarget(null)} centered>
        <Modal.Header closeButton>
          <Modal.Title as="h2" className="h5">
            API 키를 폐기할까요?
          </Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <strong>{target?.name}</strong> 키로 들어오는 호출이 바로 차단됩니다. 폐기한 키는 다시 쓸 수 없습니다.
        </Modal.Body>
        <Modal.Footer>
          <Button variant="outline-secondary" onClick={() => setTarget(null)}>
            취소
          </Button>
          <Button variant="danger" disabled={revoke.isPending} onClick={confirmRevoke}>
            폐기
          </Button>
        </Modal.Footer>
      </Modal>
    </>
  )
}
