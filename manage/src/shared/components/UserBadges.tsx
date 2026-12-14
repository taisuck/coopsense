import { ROLE_LABEL, STATUS_LABEL, type UserRole, type UserStatus } from '../types/user.ts'
import { SubtleBadge } from './SubtleBadge.tsx'

export function RoleBadge({ role }: { role: UserRole }) {
  return <SubtleBadge tone={role === 'admin' ? 'primary' : 'secondary'}>{ROLE_LABEL[role]}</SubtleBadge>
}

export function StatusBadge({ status }: { status: UserStatus }) {
  return (
    <SubtleBadge tone={status === 'active' ? 'success' : 'secondary'} pill>
      {STATUS_LABEL[status]}
    </SubtleBadge>
  )
}
