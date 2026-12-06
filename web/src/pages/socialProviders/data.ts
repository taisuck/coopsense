// 예시 데이터. Google 연동의 요청 권한(scope)과 콜백 주소
export const GOOGLE_SCOPES = ['openid', 'email', 'profile']

export const REDIRECT_URI = 'https://admin.example.com/auth/callback/google'

export const POLICIES = [
  { id: 'autoSignup', label: '자동 가입 허용', help: '처음 로그인하면 계정을 만듭니다.' },
  { id: 'needApproval', label: '관리자 승인 필요', help: '승인 전에는 접속할 수 없습니다.' },
  { id: 'linkSameEmail', label: '동일 이메일 계정 연결', help: '비밀번호 확인 후 연결합니다.' },
] as const

export type PolicyId = (typeof POLICIES)[number]['id']
