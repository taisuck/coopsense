import { Outlet } from 'react-router-dom'
import { SettingsNav } from './components/SettingsNav.tsx'

// 설정 화면 틀: 왼쪽 설정 메뉴 + 오른쪽 본문
export default function SettingsLayout() {
  return (
    <>
      <SettingsNav />
      <Outlet />
    </>
  )
}
