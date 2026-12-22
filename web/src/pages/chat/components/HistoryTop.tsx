import styles from '../ChatPage.module.css'

interface Props {
  hasMore: boolean
  loading: boolean
  failed: boolean
  onLoadMore: () => void
}

// 기록 맨 위: 이전 기록 더 보기 / 불러오는 중 / 실패 / 처음입니다 (4.4)
export function HistoryTop({ hasMore, loading, failed, onLoadMore }: Props) {
  if (loading) {
    return (
      <div className={styles.historyTop} role="status">
        <div aria-hidden="true" className={`cs-progress ${styles.progressSmall}`}>
          <div />
        </div>
        <span className={styles.small}>이전 기록을 불러오는 중…</span>
      </div>
    )
  }
  if (failed) {
    return (
      <div className={styles.historyTop}>
        <span className="cs-muted">이전 기록을 불러오지 못했습니다.</span>
        <button type="button" className="cs-btn is-sm" onClick={onLoadMore}>
          다시 시도
        </button>
      </div>
    )
  }
  if (hasMore) {
    return (
      <div className={styles.historyTop}>
        <button type="button" className="cs-btn is-sm" onClick={onLoadMore}>
          이전 기록 더 보기
        </button>
      </div>
    )
  }
  return (
    <div className={styles.historyTop}>
      <span className={styles.small}>최근 90일 기록의 처음입니다.</span>
    </div>
  )
}
