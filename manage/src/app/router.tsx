import { createBrowserRouter, Navigate, type RouteObject } from 'react-router-dom'
import ApiKeysPage from '../pages/apiKeys/ApiKeysPage.tsx'
import DashboardPage from '../pages/dashboard/DashboardPage.tsx'
import LoginPage from '../pages/login/LoginPage.tsx'
import LogsPage from '../pages/logs/LogsPage.tsx'
import RolesPage from '../pages/roles/RolesPage.tsx'
import SocialLinkPage from '../pages/socialLink/SocialLinkPage.tsx'
import SocialProvidersPage from '../pages/socialProviders/SocialProvidersPage.tsx'
import SocialSignupPage from '../pages/socialSignup/SocialSignupPage.tsx'
import UserDetailPage from '../pages/users/UserDetailPage.tsx'
import UserListPage from '../pages/users/UserListPage.tsx'
import WatchlistPage from '../pages/watchlist/WatchlistPage.tsx'
import { AppLayout, type RouteHandle } from '../shared/components/layout/AppLayout.tsx'
import { ROUTES } from '../shared/constants/routes.ts'

const crumb = (text: string): RouteHandle => ({ crumb: text })

export const routes: RouteObject[] = [
  { path: '/', element: <Navigate to={ROUTES.dashboard} replace /> },
  { path: ROUTES.login, element: <LoginPage /> },
  { path: ROUTES.socialLink, element: <SocialLinkPage /> },
  { path: ROUTES.socialSignup, element: <SocialSignupPage /> },
  {
    element: <AppLayout />,
    children: [
      { path: ROUTES.dashboard, element: <DashboardPage />, handle: crumb('대시보드') },
      { path: ROUTES.watchlist, element: <WatchlistPage />, handle: crumb('관심주식') },
      { path: ROUTES.users, element: <UserListPage />, handle: crumb('사용자 관리') },
      { path: '/users/:userId', element: <UserDetailPage />, handle: crumb('사용자 상세') },
      { path: ROUTES.roles, element: <RolesPage />, handle: crumb('역할 · 권한') },
      { path: ROUTES.socialProviders, element: <SocialProvidersPage />, handle: crumb('소셜 인증 설정') },
      { path: ROUTES.apiKeys, element: <ApiKeysPage />, handle: crumb('API 키 관리') },
      { path: ROUTES.logs, element: <LogsPage />, handle: crumb('로그') },
    ],
  },
  { path: '*', element: <Navigate to={ROUTES.dashboard} replace /> },
]

export const router = createBrowserRouter(routes)
