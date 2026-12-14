import { Icon } from '../../../shared/components/Icon.tsx'
import type { ChatMessage } from '../stores/useChatStore.ts'
import styles from '../ChatPage.module.css'

// 대화 한 줄. 내 질문은 회색 상자, 답변은 보라색 표시 옆에 글로 보여준다.
export function MessageItem({ message }: { message: ChatMessage }) {
  if (message.role === 'user') {
    return (
      <div className={styles.userMessage}>
        <span aria-hidden="true" className={`cs-mono ${styles.userMark}`}>
          &gt;
        </span>
        <span className={styles.preWrap}>{message.text}</span>
      </div>
    )
  }

  return (
    <div className={styles.assistantMessage}>
      <span aria-hidden="true" className={styles.botMark}>
        <Icon name="chevronRight" size={12} strokeWidth={3} />
      </span>
      <div className={styles.assistantBody}>
        {message.text && <p className={styles.preWrap}>{message.text}</p>}
        {message.sources && message.sources.length > 0 && (
          <p className={styles.sources}>참고한 문서: {message.sources.map((page) => `${page}쪽`).join(', ')}</p>
        )}
        {message.error && (
          <div className="cs-notice is-error" role="alert">
            {message.error}
          </div>
        )}
      </div>
    </div>
  )
}
