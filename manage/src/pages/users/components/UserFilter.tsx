import { Form } from 'react-bootstrap'
import { ROLE_LABEL } from '../../../shared/types/user.ts'
import { useUserFilterStore } from '../stores/useUserFilterStore.ts'
import type { RoleFilter } from '../types.ts'
import { BulkActions } from './BulkActions.tsx'

export function UserFilter() {
  const { query, role, setQuery, setRole } = useUserFilterStore()

  return (
    <div className="d-flex flex-wrap gap-2 align-items-center">
      <Form.Control
        type="search"
        style={{ maxWidth: 320 }}
        placeholder="이름 또는 이메일 검색"
        aria-label="사용자 검색"
        maxLength={100}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <Form.Select style={{ maxWidth: 160 }} aria-label="역할 필터" value={role} onChange={(e) => setRole(e.target.value as RoleFilter)}>
        <option value="">모든 역할</option>
        <option value="admin">{ROLE_LABEL.admin}</option>
        <option value="user">{ROLE_LABEL.user}</option>
      </Form.Select>
      <BulkActions />
    </div>
  )
}
