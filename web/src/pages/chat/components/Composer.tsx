import { useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { Icon } from '../../../shared/components/Icon.tsx'
import { formatCount, QUESTION_COUNTER_FROM, QUESTION_MAX, questionLength } from '../model.ts'
import styles from '../ChatPage.module.css'

interface Props {
  draft: string
  onDraftChange: (draft: string) => void
  onSubmit: () => void
  // 보내기를 막는 이유가 있는지 (첫 로딩, 세션 만료, 보내는 중). 글 길이는 여기서 판단한다.
  blocked: boolean
  // 미완료 질문이 있음
  waiting: boolean
}

const FOOTNOTE_ID = 'composer-footnote'
const COUNTER_ID = 'composer-counter'

// 질문 입력 (2.3, 4.13). Enter 보내기, Shift+Enter 줄바꿈, 한글 조합 중 Enter 무시.
export function Composer({ draft, onDraftChange, onSubmit, blocked, waiting }: Props) {
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const [multiline, setMultiline] = useState(false)

  const length = questionLength(draft)
  const over = length > QUESTION_MAX
  const canSend = !blocked && !waiting && length > 0 && !over

  // 내용에 따라 높이를 늘린다 (최대 높이는 CSS max-height, 넘으면 안쪽 스크롤).
  useLayoutEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
    setMultiline(draft.includes('\n') || el.scrollHeight > 48)
  }, [draft])

  const submit = (e?: FormEvent) => {
    e?.preventDefault()
    if (canSend) onSubmit()
  }

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Enter' || e.shiftKey) return
    // 한글 조합 중 Enter는 조합을 끝내는 키라 보내지 않는다 (마지막 글자 중복 방지)
    if (e.nativeEvent.isComposing || e.keyCode === 229) return
    e.preventDefault()
    submit()
  }

  let footnote = 'Enter로 보내기 · Shift+Enter로 줄바꿈'
  if (over) footnote = `질문은 2,000자까지 보낼 수 있습니다. ${formatCount(length - QUESTION_MAX)}자를 줄여 주세요.`
  else if (waiting) footnote = '앞 질문의 답변이 끝나면 보낼 수 있습니다.'

  const showCounter = length >= QUESTION_COUNTER_FROM
  const describedBy = showCounter ? `${FOOTNOTE_ID} ${COUNTER_ID}` : FOOTNOTE_ID

  return (
    <>
      <form className={`${styles.composer} ${multiline ? styles.composerMulti : ''} ${over ? styles.composerInvalid : ''}`} onSubmit={submit}>
        <label className="cs-sr-only" htmlFor="composer">
          질문
        </label>
        <textarea
          ref={textareaRef}
          id="composer"
          rows={1}
          autoComplete="off"
          placeholder="사내 문서에 대해 물어보세요"
          value={draft}
          onChange={(e) => onDraftChange(e.target.value)}
          onKeyDown={onKeyDown}
          aria-describedby={describedBy}
          aria-invalid={over || undefined}
          className={styles.input}
        />
        {showCounter && (
          <span id={COUNTER_ID} className={`cs-num ${styles.counter} ${over ? styles.counterOver : ''}`}>
            {formatCount(length)}/{formatCount(QUESTION_MAX)}
          </span>
        )}
        <button
          type="submit"
          aria-label="보내기"
          aria-describedby={FOOTNOTE_ID}
          disabled={!canSend}
          className={`${styles.sendButton} ${canSend ? styles.sendReady : ''}`}
        >
          <Icon name="send" />
        </button>
      </form>
      <div id={FOOTNOTE_ID} className={`${styles.footnote} ${over ? styles.footnoteOver : ''}`} aria-live="polite">
        {footnote}
      </div>
    </>
  )
}
