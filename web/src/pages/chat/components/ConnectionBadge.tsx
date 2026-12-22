import type { RealtimeStatus } from '../hooks/useChatRealtime.ts'
import styles from '../ChatPage.module.css'

const DESCRIPTION = '실시간 알림이 연결되지 않았습니다. 답변은 30초마다 자동으로 확인합니다.'

// 헤더의 실시간 알림 상태 (4.9). 정상이거나 처음 접속 중이면 보이지 않는다.
export function ConnectionBadge({ status }: { status: RealtimeStatus }) {
  if (status !== 'reconnecting' && status !== 'off') return null
  const off = status === 'off'
  return (
    <span className={`cs-badge ${styles.connectionBadge}`} title={DESCRIPTION}>
      <span aria-hidden="true" className={`${styles.statusDot} ${off ? styles.statusDotOff : ''}`} />
      <span className={styles.badgeLong}>{off ? '실시간 알림 꺼짐' : '실시간 알림 다시 연결 중'}</span>
      <span className={styles.badgeShort}>
        {off ? '알림 꺼짐' : '알림 연결 중'}
      </span>
      <span className="cs-sr-only">. 답변은 30초마다 자동으로 확인합니다.</span>
    </span>
  )
}
