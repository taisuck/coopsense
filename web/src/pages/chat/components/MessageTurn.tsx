import { Icon } from '../../../shared/components/Icon.tsx'
import { answerElementId, failureText, formatTime } from '../model.ts'
import type { ChatMessage } from '../types.ts'
import styles from '../ChatPage.module.css'
import { PendingCard } from './PendingCard.tsx'

function BotMark() {
  return (
    <span aria-hidden="true" className={styles.botMark}>
      <Icon name="chevronRight" size={12} strokeWidth={3} />
    </span>
  )
}

export function QuestionBox({ question, createdAt }: { question: string; createdAt?: string }) {
  return (
    <div className={styles.userMessage}>
      <span aria-hidden="true" className={`cs-mono ${styles.userMark}`}>
        &gt;
      </span>
      <span className="cs-sr-only">내 질문</span>
      <span className={styles.preWrap}>{question}</span>
      {createdAt && (
        <time className={styles.questionTime} dateTime={createdAt}>
          {formatTime(createdAt)}
        </time>
      )}
    </div>
  )
}

interface Props {
  message: ChatMessage
  now: number
  retryDisabled: boolean
  onRetry: (question: string) => void
  realtimeDown: boolean
  onCheckNow: () => void
}

// 한 턴: 질문 상자 + 상태별 답변 영역 (대기 카드 / 답변 / 실패 안내)
export function MessageTurn({ message, now, retryDisabled, onRetry, realtimeDown, onCheckNow }: Props) {
  return (
    <>
      <QuestionBox question={message.question} createdAt={message.created_at} />
      {message.status === 'queued' || message.status === 'processing' ? (
        <PendingCard message={message} now={now} realtimeDown={realtimeDown} onCheckNow={onCheckNow} />
      ) : (
        <div className={styles.assistantMessage} id={answerElementId(message.id)} tabIndex={-1}>
          <BotMark />
          <div className={styles.assistantBody}>
            <span className="cs-sr-only">답변</span>
            {message.status === 'completed' ? (
              <>
                {message.answer && <p className={styles.preWrap}>{message.answer}</p>}
                {message.sources.length > 0 && <p className={styles.sources}>참고한 문서: {message.sources.map((page) => `${page}쪽`).join(', ')}</p>}
              </>
            ) : (
              // 기록 안의 정적 내용이라 role을 두지 않는다. 실시간 도착은 숨긴 status 영역으로 알린다.
              <div className={styles.failRow}>
                <div className="cs-notice is-error">{failureText(message.error_code)}</div>
                <button type="button" className="cs-btn is-sm" disabled={retryDisabled} onClick={() => onRetry(message.question)}>
                  다시 질문
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  )
}

// 202를 받기 전 화면 임시 항목
export function SendingTurn({ question }: { question: string }) {
  return (
    <>
      <QuestionBox question={question} />
      <div className={styles.assistantMessage}>
        <BotMark />
        <div className={styles.assistantBody}>
          <span className="cs-muted">보내는 중…</span>
        </div>
      </div>
    </>
  )
}
