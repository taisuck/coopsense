import { PageHeader } from '../../shared/components/PageHeader.tsx'
import { LoadError } from '../../shared/components/QueryState.tsx'
import { StatGrid } from '../../shared/components/StatCard.tsx'
import { RecentUsersTable } from './components/RecentUsersTable.tsx'
import { useRecentUsers, useStats } from './hooks/useDashboard.ts'

export default function DashboardPage() {
  const stats = useStats()
  const recentLogins = useRecentUsers('-last_login_at')
  const recentSignups = useRecentUsers('-created_at')
  const s = stats.data

  return (
    <>
      <PageHeader title="대시보드" description="사용자와 인증 현황" />
      {stats.isError ? (
        <LoadError error={stats.error} onRetry={() => void stats.refetch()} />
      ) : (
        <StatGrid
          items={[
            {
              label: '전체 사용자',
              value: s?.total ?? '-',
              caption: s ? `활성 ${s.active} · 비활성 ${s.disabled}` : '불러오는 중',
              icon: 'people',
              tone: 'primary',
            },
            { label: '오늘 가입', value: s?.new_today ?? '-', caption: '한국 시간 기준', icon: 'person-plus', tone: 'success' },
            { label: '최근 7일 가입', value: s?.new_last_7_days ?? '-', caption: '오늘 포함', icon: 'calendar-week', tone: 'warning' },
            { label: '관리자', value: s?.admin_count ?? '-', caption: '전체 권한', icon: 'shield-check', tone: 'secondary' },
          ]}
        />
      )}
      <RecentUsersTable title="최근 로그인한 회원" query={recentLogins} timeField="last_login_at" timeLabel="최근 로그인" />
      <RecentUsersTable title="최근 가입한 회원" query={recentSignups} timeField="created_at" timeLabel="가입일" />
    </>
  )
}
