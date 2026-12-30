// 화면 주소. 링크와 라우터가 같은 값을 쓴다.
export const ROUTES = {
  login: '/login',
  socialLink: '/social/link',
  socialSignup: '/social/signup',
  dashboard: '/dashboard',
  users: '/users',
  userDetail: (userId: string) => `/users/${encodeURIComponent(userId)}`,
  watchlist: '/stocks/watchlist',
  roles: '/roles',
  socialProviders: '/settings/social',
  apiKeys: '/settings/api-keys',
  logs: '/operations/logs',
} as const
