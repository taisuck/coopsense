// 예시 데이터. 역할 · 권한 API가 생기면 api/와 hooks/로 바꾼다.
export interface RoleInfo {
  name: string
  members: number
  description: string
}

export const ROLES: RoleInfo[] = [
  { name: '관리자', members: 2, description: '모든 기능 사용' },
  { name: '매니저', members: 2, description: '사용자 관리 담당' },
  { name: '개발자', members: 3, description: '인증 설정 담당' },
  { name: '일반', members: 3, description: '조회 위주' },
]

export const MENUS = ['대시보드', '사용자 관리', '역할 · 권한', '소셜 인증 설정', '감사 로그']
export const ACTIONS = ['조회', '생성', '수정', '삭제']

// [역할][메뉴][작업] 허용 여부
export type PermissionGrid = boolean[][][]

const RAW = [
  ['1111', '1111', '1111', '1111', '1111'],
  ['1000', '1110', '1000', '1000', '1000'],
  ['1000', '1000', '0000', '1110', '1000'],
  ['1000', '0000', '0000', '0000', '0000'],
]

export const INITIAL_PERMISSIONS: PermissionGrid = RAW.map((role) => role.map((menu) => menu.split('').map((c) => c === '1')))
