import { useIsMutating } from '@tanstack/react-query'
import { Button } from 'react-bootstrap'
import { useParams } from 'react-router-dom'
import { HttpError } from '../../shared/api/httpClient.ts'
import { Icon } from '../../shared/components/Icon.tsx'
import { LinkButton } from '../../shared/components/LinkButton.tsx'
import { PageHeader } from '../../shared/components/PageHeader.tsx'
import { LoadError, Loading } from '../../shared/components/QueryState.tsx'
import { TwoColumn } from '../../shared/components/TwoColumn.tsx'
import { ROUTES } from '../../shared/constants/routes.ts'
import { useMe } from '../../shared/hooks/useMe.ts'
import { formatDate } from '../../shared/utils/format.ts'
import { ConnectedAccounts } from './components/ConnectedAccounts.tsx'
import { SecurityPanel } from './components/SecurityPanel.tsx'
import { USER_FORM_ID, UserBasicForm } from './components/UserBasicForm.tsx'
import { useUser } from './hooks/useUser.ts'

export default function UserDetailPage() {
  const { userId = '' } = useParams()
  const user = useUser(userId)
  const { data: me } = useMe()
  const saving = useIsMutating() > 0
  const back = (
    <LinkButton to={ROUTES.users} variant="outline-secondary">
      목록으로
    </LinkButton>
  )

  if (user.isPending) return <Loading />
  if (user.isError) {
    const notFound = user.error instanceof HttpError && user.error.status === 404
    return (
      <>
        <PageHeader title="사용자 상세" actions={back} />
        <LoadError error={notFound ? new Error('사용자를 찾을 수 없습니다.') : user.error} onRetry={notFound ? undefined : () => void user.refetch()} />
      </>
    )
  }

  const u = user.data
  const isSelf = me?.id === u.id

  return (
    <>
      <PageHeader
        title={u.name ?? u.email ?? '이름 없음'}
        description={`${u.id} · 가입일 ${formatDate(u.created_at)}`}
        actions={
          <>
            {back}
            <Button type="submit" form={USER_FORM_ID} disabled={saving} className="d-inline-flex align-items-center gap-2">
              <Icon name="check-lg" />
              <span>저장</span>
            </Button>
          </>
        }
      />
      <TwoColumn
        main={<UserBasicForm key={u.id} user={u} isSelf={isSelf} />}
        side={
          <div className="d-flex flex-column gap-3">
            <ConnectedAccounts identities={u.identities} />
            <SecurityPanel user={u} isSelf={isSelf} />
          </div>
        }
      />
    </>
  )
}
