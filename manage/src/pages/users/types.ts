import type { UserRole, UserStatus } from '../../shared/types/user.ts'

export type StatusTab = 'all' | UserStatus
export type RoleFilter = '' | UserRole

export const STATUS_TABS: { value: StatusTab; label: string }[] = [
  { value: 'all', label: '전체' },
  { value: 'active', label: '활성' },
  { value: 'disabled', label: '비활성' },
]

export const PAGE_SIZE = 20
