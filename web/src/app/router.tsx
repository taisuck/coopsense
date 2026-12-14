import { createBrowserRouter, Navigate, type RouteObject } from 'react-router-dom'
import ChatPage from '../pages/chat/ChatPage.tsx'
import DashboardPage from '../pages/dashboard/DashboardPage.tsx'
import LoginPage from '../pages/login/LoginPage.tsx'
import ApiKeysPage from '../pages/settings/apiKeys/ApiKeysPage.tsx'
import PasswordPage from '../pages/settings/password/PasswordPage.tsx'
import ProfilePage from '../pages/settings/profile/ProfilePage.tsx'
import SettingsLayout from '../pages/settings/SettingsLayout.tsx'
import StocksPage from '../pages/stocks/StocksPage.tsx'
import { AppLayout } from '../shared/components/layout/AppLayout.tsx'
import { ROUTES } from '../shared/constants/routes.ts'

export const routes: RouteObject[] = [
  { path: '/', element: <Navigate to={ROUTES.dashboard} replace /> },
  { path: ROUTES.login, element: <LoginPage /> },
  {
    element: <AppLayout />,
    children: [
      { path: ROUTES.dashboard, element: <DashboardPage /> },
      { path: ROUTES.stocks, element: <StocksPage /> },
      { path: ROUTES.chat, element: <ChatPage /> },
      {
        path: '/settings',
        element: <SettingsLayout />,
        children: [
          { index: true, element: <Navigate to={ROUTES.settingsApiKeys} replace /> },
          { path: ROUTES.settingsApiKeys, element: <ApiKeysPage /> },
          { path: ROUTES.settingsProfile, element: <ProfilePage /> },
          { path: ROUTES.settingsPassword, element: <PasswordPage /> },
        ],
      },
    ],
  },
  { path: '*', element: <Navigate to={ROUTES.dashboard} replace /> },
]

export const router = createBrowserRouter(routes)
