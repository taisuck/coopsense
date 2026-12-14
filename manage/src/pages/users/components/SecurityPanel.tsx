import { useState } from 'react'
import { Alert, Button, Modal } from 'react-bootstrap'
import { useNavigate } from 'react-router-dom'
import type { UserDetail } from '../../../shared/api/adminUsersApi.ts'
import { SectionCard } from '../../../shared/components/SectionCard.tsx'
import { ROUTES } from '../../../shared/constants/routes.ts'
import { formatDateTime } from '../../../shared/utils/format.ts'
import { useDeleteUser, useRevokeTokens } from '../hooks/useUserMutations.ts'

// 세션 정보, 강제 로그아웃, 회원 삭제
export function SecurityPanel({ user, isSelf }: { user: UserDetail; isSelf: boolean }) {
  const revoke = useRevokeTokens(user.id)
  const remove = useDeleteUser(user.id)
  const navigate = useNavigate()
  const [confirming, setConfirming] = useState(false)

  return (
    <SectionCard title="보안">
      <div className="d-flex flex-column gap-3">
        <dl className="row small mb-0">
          <dt className="col-6 fw-normal text-body-secondary">활성 세션</dt>
          <dd className="col-6 text-end fw-bold">{user.active_session_count}개</dd>
          <dt className="col-6 fw-normal text-body-secondary">최근 로그인</dt>
          <dd className="col-6 text-end">{formatDateTime(user.last_login_at)}</dd>
          <dt className="col-6 fw-normal text-body-secondary">정보 수정</dt>
          <dd className="col-6 text-end mb-0">{formatDateTime(user.updated_at)}</dd>
        </dl>
        {revoke.isSuccess && (
          <Alert variant="success" className="mb-0 py-2">
            세션 {revoke.data.revoked_count}개를 로그아웃했습니다.
          </Alert>
        )}
        {(revoke.isError || remove.isError) && (
          <Alert variant="danger" className="mb-0 py-2">
            {(revoke.error ?? remove.error)?.message}
          </Alert>
        )}
        <Button variant="outline-secondary" disabled={revoke.isPending} onClick={() => revoke.mutate()}>
          모든 세션 로그아웃
        </Button>
        <Button variant="outline-danger" disabled={isSelf || remove.isPending} onClick={() => setConfirming(true)}>
          회원 삭제
        </Button>
      </div>
      <Modal show={confirming} onHide={() => setConfirming(false)} centered>
        <Modal.Header closeButton>
          <Modal.Title as="h2" className="h5">
            회원을 삭제할까요?
          </Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <strong>{user.name ?? user.email}</strong> 회원과 연결된 소셜 계정, 로그인 세션이 모두 지워집니다. 되돌릴 수 없습니다.
        </Modal.Body>
        <Modal.Footer>
          <Button variant="outline-secondary" onClick={() => setConfirming(false)}>
            취소
          </Button>
          <Button
            variant="danger"
            disabled={remove.isPending}
            onClick={() =>
              remove.mutate(undefined, {
                onSuccess: () => navigate(ROUTES.users, { replace: true }),
                onSettled: () => setConfirming(false),
              })
            }
          >
            삭제
          </Button>
        </Modal.Footer>
      </Modal>
    </SectionCard>
  )
}
