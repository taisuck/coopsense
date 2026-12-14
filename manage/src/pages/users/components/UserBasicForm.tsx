import { useState } from 'react'
import { Alert, Col, Form, Row } from 'react-bootstrap'
import type { UserDetail } from '../../../shared/api/adminUsersApi.ts'
import { Icon } from '../../../shared/components/Icon.tsx'
import { SectionCard } from '../../../shared/components/SectionCard.tsx'
import { ROLE_LABEL, STATUS_LABEL, type UserRole, type UserStatus } from '../../../shared/types/user.ts'
import { useUpdateUser } from '../hooks/useUserMutations.ts'

export const USER_FORM_ID = 'user-basic-form'

// 이름, 역할, 상태를 고친다. 바뀐 값만 보낸다. 저장 버튼은 화면 상단에 있다(form 속성으로 연결).
export function UserBasicForm({ user, isSelf }: { user: UserDetail; isSelf: boolean }) {
  const [name, setName] = useState(user.name ?? '')
  const [role, setRole] = useState<UserRole>(user.role)
  const [status, setStatus] = useState<UserStatus>(user.status)
  const [reason, setReason] = useState('')
  const update = useUpdateUser(user.id)

  const change = {
    ...(name.trim() && name.trim() !== (user.name ?? '') ? { name: name.trim() } : {}),
    ...(role !== user.role ? { role } : {}),
    ...(status !== user.status ? { status, reason } : {}),
  }

  return (
    <SectionCard title="기본 정보">
      <Form
        id={USER_FORM_ID}
        onSubmit={(e) => {
          e.preventDefault()
          if (Object.keys(change).length > 0) update.mutate(change, { onSuccess: () => setReason('') })
        }}
      >
        <Row className="g-3">
        {update.isError && (
          <Col xs={12}>
            <Alert variant="danger" className="mb-0">
              {update.error.message}
            </Alert>
          </Col>
        )}
        {update.isSuccess && (
          <Col xs={12}>
            <Alert variant="success" className="mb-0 d-flex align-items-center gap-2">
              <Icon name="check-circle" />
              저장했습니다.
            </Alert>
          </Col>
        )}
        <Form.Group as={Col} md={6} controlId="user-name">
          <Form.Label>이름</Form.Label>
          <Form.Control value={name} maxLength={50} required onChange={(e) => setName(e.target.value)} />
        </Form.Group>
        <Form.Group as={Col} md={6} controlId="user-email">
          <Form.Label>이메일</Form.Label>
          <Form.Control type="email" value={user.email ?? ''} disabled />
          <Form.Text>{user.email_verified ? '인증된 이메일입니다.' : '인증되지 않은 이메일입니다.'}</Form.Text>
        </Form.Group>
        <Form.Group as={Col} md={6} controlId="user-role">
          <Form.Label>역할</Form.Label>
          <Form.Select value={role} disabled={isSelf} onChange={(e) => setRole(e.target.value as UserRole)}>
            <option value="admin">{ROLE_LABEL.admin}</option>
            <option value="user">{ROLE_LABEL.user}</option>
          </Form.Select>
          {isSelf && <Form.Text>본인의 역할은 바꿀 수 없습니다.</Form.Text>}
        </Form.Group>
        <Form.Group as={Col} md={6} controlId="user-status">
          <Form.Label>상태</Form.Label>
          <Form.Select value={status} disabled={isSelf} onChange={(e) => setStatus(e.target.value as UserStatus)}>
            <option value="active">{STATUS_LABEL.active}</option>
            <option value="disabled">{STATUS_LABEL.disabled}</option>
          </Form.Select>
          {isSelf && <Form.Text>본인 계정은 비활성화할 수 없습니다.</Form.Text>}
        </Form.Group>
        {status === 'disabled' && status !== user.status && (
          <Form.Group as={Col} xs={12} controlId="user-reason">
            <Form.Label>비활성화 사유</Form.Label>
            <Form.Control
              as="textarea"
              rows={2}
              maxLength={200}
              placeholder="내부 참고용 사유 (선택)"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
            <Form.Text>비활성화하면 이 회원은 바로 로그아웃됩니다.</Form.Text>
          </Form.Group>
        )}
        {user.status === 'disabled' && user.disabled_reason && (
          <Col xs={12}>
            <Alert variant="secondary" className="mb-0">
              비활성화 사유: {user.disabled_reason}
            </Alert>
          </Col>
        )}
        </Row>
      </Form>
    </SectionCard>
  )
}
