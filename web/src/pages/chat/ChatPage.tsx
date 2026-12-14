import { useEffect, useRef, type FormEvent } from 'react'
import { Icon } from '../../shared/components/Icon.tsx'
import { MessageItem } from './components/MessageItem.tsx'
import { useChatStore } from './stores/useChatStore.ts'
import styles from './ChatPage.module.css'

const SUGGESTIONS = ['콜백 테스트 작성해줘', '이 함수 설명해줘', '리팩터링 제안해줘']

// 채팅 화면. 질문을 보내면 답변을 조각조각 받아 이어 붙인다.
export default function ChatPage() {
  const { messages, draft, pending, setDraft, send, reset } = useChatStore()
  const scrollRef = useRef<HTMLDivElement>(null)

  // 새 메시지나 답변 조각이 오면 맨 아래로 내린다.
  useEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages])

  const canSend = !!draft.trim() && !pending
  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    void send()
  }

  const title = messages.find((m) => m.role === 'user')?.text ?? '새 대화'
  const last = messages[messages.length - 1]
  const thinking = pending && last?.role === 'assistant' && !last.text

  return (
    <main className={`cs-main ${styles.main}`}>
      <header className={styles.header}>
        <h1 className={styles.title}>{title}</h1>
        <button type="button" className="cs-btn is-sm" style={{ marginLeft: 'auto' }} onClick={reset} disabled={messages.length === 0}>
          <Icon name="plus" size={16} />새 대화
        </button>
      </header>

      <div ref={scrollRef} className={styles.scroll}>
        <div className={styles.column}>
          {messages.length === 0 && (
            <div className={styles.empty}>
              <div className={styles.emptyTitle}>무엇을 도와드릴까요?</div>
              <div className="cs-muted" style={{ fontSize: 15 }}>
                저장소에 대해 묻거나, 바꾸고 싶은 코드를 설명해 주세요.
              </div>
            </div>
          )}
          {messages.map((m) => (thinking && m === last ? null : <MessageItem key={m.id} message={m} />))}
          {thinking && (
            <div className={styles.thinking} role="status">
              <span aria-hidden="true" className={styles.botMark} />
              <span className="cs-muted">생각하는 중…</span>
              <div aria-hidden="true" className="cs-progress">
                <div />
              </div>
            </div>
          )}
        </div>
      </div>

      <div className={styles.composerArea}>
        <div className={styles.column} style={{ gap: 10 }}>
          <div className={styles.chips}>
            {SUGGESTIONS.map((label) => (
              <button key={label} type="button" className="cs-chip" onClick={() => setDraft(label)}>
                {label}
              </button>
            ))}
          </div>
          <form className={styles.composer} onSubmit={onSubmit}>
            <label className="cs-sr-only" htmlFor="composer">
              메시지
            </label>
            <input
              id="composer"
              type="text"
              autoComplete="off"
              placeholder="무엇이든 물어보세요"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              className={styles.input}
            />
            <button type="submit" aria-label="보내기" disabled={!canSend} className={`${styles.sendButton} ${canSend ? styles.sendReady : ''}`}>
              <Icon name="send" />
            </button>
          </form>
          <div className={styles.footnote}>Enter로 보내기</div>
        </div>
      </div>
    </main>
  )
}
