import { Icon } from '../../../shared/components/Icon.tsx'
import { formatElapsed } from '../model.ts'
import type { ChatMessage } from '../types.ts'
import styles from '../ChatPage.module.css'

interface Props {
  message: ChatMessage
  now: number
  // 실시간 알림이 정상이 아닐 때: 보조 확인 안내와 "지금 확인" 버튼
  realtimeDown: boolean
  onCheckNow: () => void
}

// 답변 대기 중/작성 중 카드 (4.5). 경과 시간은 부모가 10초마다 now를 바꿔 갱신한다.
export function PendingCard({ message, now, realtimeDown, onCheckNow }: Props) {
  const processing = message.status === 'processing'
  let elapsed: string
  if (!processing) elapsed = `접수 후 ${formatElapsed(message.created_at, now)}`
  else if (message.started_at) elapsed = `${formatElapsed(message.started_at, now)}째`
  else elapsed = `접수 후 ${formatElapsed(message.created_at, now)}`

  return (
    <div className={styles.pendingCard}>
      <span aria-hidden="true" className={styles.botMark}>
        <Icon name="chevronRight" size={12} strokeWidth={3} />
      </span>
      <div className={styles.pendingBody}>
        <span className="cs-sr-only">답변</span>
        <div className={styles.pendingRow}>
          {processing ? <span className={`cs-badge ${styles.badgeProcessing}`}>답변 작성 중</span> : <span className="cs-badge">대기 중</span>}
          {processing && (
            <div aria-hidden="true" className="cs-progress">
              <div />
            </div>
          )}
          <span className={`cs-num ${styles.small}`}>{elapsed}</span>
        </div>
        <p className="cs-muted">
          {processing ? '답변이 완성되면 한 번에 표시됩니다. 최대 10분까지 걸릴 수 있습니다.' : '앞선 질문을 처리한 뒤 답변을 만듭니다. 몇 분 걸릴 수 있습니다.'}
        </p>
        <p className={styles.small}>다른 화면으로 가도 답변은 기록에 저장됩니다.</p>
        {realtimeDown && (
          <div className={styles.pendingRow}>
            <span className={styles.small}>실시간 알림이 끊겨 30초마다 답변을 확인합니다.</span>
            <button type="button" className={styles.linkButton} onClick={onCheckNow}>
              지금 확인
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
