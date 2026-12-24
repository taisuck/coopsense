import { useId, type Ref } from 'react'
import styles from '../StocksPage.module.css'

interface Props {
  error: string | null
  onCloseError: () => void
  // 되돌릴 수 있는 종목의 이름. 없으면 null
  undoName: string | null
  restoring: boolean
  onRestore: () => void
  onCloseUndo: () => void
  undoButtonRef: Ref<HTMLButtonElement>
}

// 삭제·되돌리기 오류와 되돌리기 안내. 스크롤해도 화면 위쪽에 붙어 있다.
export function WatchlistNotice({ error, onCloseError, undoName, restoring, onRestore, onCloseUndo, undoButtonRef }: Props) {
  const undoId = useId()
  if (error === null && undoName === null) return null
  return (
    <div className={styles.actionNotices}>
      {error !== null && (
        <div className={`cs-notice is-error ${styles.notice}`}>
          <span role="alert">{error}</span>
          <span className={styles.noticeActions}>
            <button type="button" className="cs-btn" onClick={onCloseError}>
              닫기
            </button>
          </span>
        </div>
      )}
      {undoName !== null && (
        <div className={`cs-notice ${styles.notice}`}>
          <span id={undoId} role="status">
            {undoName} 종목을 삭제했습니다.
          </span>
          <span className={styles.noticeActions}>
            <button
              ref={undoButtonRef}
              type="button"
              className="cs-btn"
              aria-describedby={undoId}
              aria-disabled={restoring || undefined}
              onClick={onRestore}
            >
              {restoring ? '되돌리는 중' : '되돌리기'}
            </button>
            <button type="button" className="cs-btn" onClick={onCloseUndo}>
              닫기
            </button>
          </span>
        </div>
      )}
    </div>
  )
}
