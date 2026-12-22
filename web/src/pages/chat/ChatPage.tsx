import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { HttpError } from '../../shared/api/httpClient.ts'
import { Icon } from '../../shared/components/Icon.tsx'
import { chatApi } from './api/chatApi.ts'
import { Composer } from './components/Composer.tsx'
import { ComposerNotice, type NoticeKind } from './components/ComposerNotice.tsx'
import { ConnectionBadge } from './components/ConnectionBadge.tsx'
import { HistoryTop } from './components/HistoryTop.tsx'
import { MessageTurn, SendingTurn } from './components/MessageTurn.tsx'
import { useChatHistory, type StatusChange } from './hooks/useChatHistory.ts'
import { useChatRealtime } from './hooks/useChatRealtime.ts'
import { answerElementId, flattenHistory, formatDayLabel, isFinished, isPending, localDayKey } from './model.ts'
import { useChatStore } from './stores/useChatStore.ts'
import type { ChatMessage, ChatMessageStatus } from './types.ts'
import styles from './ChatPage.module.css'

// 연결이 정상이 아니고 미완료 질문이 있을 때 히스토리를 다시 확인하는 간격
export const POLL_INTERVAL_MS = 30_000
// 경과 시간 갱신 간격 (스크린리더 소음과 렌더 비용을 줄이려고 1초가 아니라 10초)
const TICK_MS = 10_000
// 이 시간 안에 첫 응답이 오면 자리 표시를 보이지 않는다 (깜박임 방지)
const SKELETON_DELAY_MS = 400
const NEAR_BOTTOM_PX = 80
const AUTO_LOAD_TOP_PX = 200

function isUnauthorized(error: unknown): boolean {
  return error instanceof HttpError && error.status === 401
}

const STATUS_ANNOUNCEMENT: Partial<Record<ChatMessageStatus, string>> = {
  processing: '답변을 작성하고 있습니다.',
  completed: '답변이 도착했습니다.',
  failed: '답변을 만들지 못했습니다.',
}

// 채팅 화면 (docs/ui/49-mqtt-async-chat.md). 사용자별 단일 대화.
// 질문은 POST /chat/messages로 접수하고, 답변은 MQTT 알림 또는 히스토리 재조회로 한 번에 받는다.
export default function ChatPage() {
  const draft = useChatStore((s) => s.draft)
  const setDraft = useChatStore((s) => s.setDraft)

  const [sending, setSending] = useState<string | null>(null)
  const [notice, setNotice] = useState<NoticeKind | null>(null)
  const [unauthorized, setUnauthorized] = useState(false)
  const [announcement, setAnnouncement] = useState('')
  const [now, setNow] = useState(() => Date.now())
  const [newAnswerId, setNewAnswerId] = useState<string | null>(null)
  const [showSkeleton, setShowSkeleton] = useState(false)

  // 스크롤 상태 (렌더와 무관한 값이라 ref)
  const scrollRef = useRef<HTMLElement>(null)
  const nearBottom = useRef(true)
  const programmaticTop = useRef<number | null>(null)
  const restoreFromBottom = useRef<number | null>(null)

  // 이미 보이던 메시지의 상태가 바뀌면(MQTT 또는 재조회) 스크린리더로 알리고,
  // 위를 보고 있을 때 답변이 끝나면 "새 답변" 버튼을 띄운다 (맨 아래 근처면 아래 layout effect가 내려 준다).
  const onStatusChange = useCallback((changes: StatusChange[]) => {
    const last = changes[changes.length - 1].after
    const text = STATUS_ANNOUNCEMENT[last.status]
    if (text) setAnnouncement(text)
    const finished = changes.filter((c) => isFinished(c.after)).pop()
    if (finished && !nearBottom.current) setNewAnswerId(finished.after.id)
  }, [])

  const history = useChatHistory(onStatusChange)
  const { refreshLatest, upsert, knows, fetchNextPage } = history

  const messages = flattenHistory(history.data)
  const loaded = history.data !== undefined
  const hasPending = sending !== null || messages.some(isPending)
  // 어느 요청이든 401(토큰 갱신 실패)이면 세션 만료
  const sessionExpired = unauthorized || isUnauthorized(history.error)
  const active = loaded && !sessionExpired

  const expireSession = useCallback(() => setUnauthorized(true), [])

  // 최신 페이지 조용한 재조회. 실패는 보이지 않고 다음 주기에 다시 한다. 401만 처리한다.
  const refresh = useCallback(() => {
    refreshLatest().catch((error: unknown) => {
      if (isUnauthorized(error)) expireSession()
    })
  }, [refreshLatest, expireSession])

  const onRealtimeMessage = useCallback(
    (message: ChatMessage) => {
      // 화면에 있는 id면 합친다. 없는 id는 접수 알림(queued)이면 끝에 넣고, 아니면 최신 페이지를 다시 받는다.
      if (knows(message.id) || message.status === 'queued') upsert([message])
      else refresh()
    },
    [knows, upsert, refresh],
  )

  const realtime = useChatRealtime({ enabled: active, onConnected: refresh, onMessage: onRealtimeMessage, onUnauthorized: expireSession })
  const realtimeDown = realtime === 'reconnecting' || realtime === 'off'

  // 다른 화면에 다녀와 캐시가 남아 있으면 그것을 먼저 보이고 뒤에서 최신 페이지를 다시 받는다.
  const hadCacheOnMount = useRef(loaded)
  useEffect(() => {
    if (hadCacheOnMount.current) refresh()
  }, [refresh])

  // 첫 로딩 자리 표시는 400ms 뒤에 보인다.
  useEffect(() => {
    if (loaded) return
    const timer = setTimeout(() => setShowSkeleton(true), SKELETON_DELAY_MS)
    return () => clearTimeout(timer)
  }, [loaded])

  // 페이지가 다시 보이면 최신 페이지를 다시 받는다.
  useEffect(() => {
    if (!active) return
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [active, refresh])

  // 보조 폴링: 미완료 질문이 있을 때만 30초마다. 연결이 정상이어도 알림은 유실될 수 있으므로
  // (예: 브로커는 권한 없는 발행을 오류 없이 버린다) 실시간 연결 상태와 관계없이 확인한다.
  const shouldPoll = active && hasPending
  useEffect(() => {
    if (!shouldPoll) return
    const timer = setInterval(refresh, POLL_INTERVAL_MS)
    return () => clearInterval(timer)
  }, [shouldPoll, refresh])

  // 경과 시간 갱신
  useEffect(() => {
    if (!hasPending) return
    const timer = setInterval(() => setNow(Date.now()), TICK_MS)
    return () => clearInterval(timer)
  }, [hasPending])

  // ---- 스크롤 ----
  const scrollToBottom = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    const top = el.scrollHeight - el.clientHeight
    programmaticTop.current = top
    el.scrollTop = top
    nearBottom.current = true
  }, [])

  const loadOlder = () => {
    if (!history.hasNextPage || history.isFetchingNextPage) return
    const el = scrollRef.current
    if (el) restoreFromBottom.current = el.scrollHeight - el.scrollTop
    void fetchNextPage().then((result) => {
      if (isUnauthorized(result.error)) expireSession()
      const pages = result.data?.pages
      if (!result.isError && pages) setAnnouncement(`이전 기록 ${pages[pages.length - 1].items.length}건을 불러왔습니다.`)
    })
  }

  const onScroll = () => {
    const el = scrollRef.current
    if (!el) return
    nearBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX
    if (nearBottom.current) setNewAnswerId(null)
    if (programmaticTop.current !== null && Math.abs(el.scrollTop - programmaticTop.current) < 2) {
      programmaticTop.current = null
      return
    }
    programmaticTop.current = null
    // 자동 불러오기는 사용자가 직접 스크롤했을 때만 (기록이 짧을 때 무한 호출 방지)
    if (el.scrollTop < AUTO_LOAD_TOP_PX && !history.isFetchNextPageError) loadOlder()
  }

  const pageCount = history.data?.pages.length ?? 0
  useLayoutEffect(() => {
    const el = scrollRef.current
    // 이전 기록을 불러왔으면 보던 위치를 지킨다.
    if (restoreFromBottom.current !== null && el) {
      const top = el.scrollHeight - restoreFromBottom.current
      restoreFromBottom.current = null
      programmaticTop.current = top
      el.scrollTop = top
    }
  }, [pageCount])

  // 기록이 바뀌면: 처음 그릴 때와 맨 아래 근처에 있을 때는 맨 아래로 내린다. 위를 보고 있으면 움직이지 않는다.
  const initialScrollDone = useRef(false)
  useLayoutEffect(() => {
    if (!loaded) return
    if (!initialScrollDone.current || nearBottom.current) scrollToBottom()
    initialScrollDone.current = true
  }, [loaded, history.data, sending, scrollToBottom])

  const goToNewAnswer = () => {
    if (!newAnswerId) return
    const target = document.getElementById(answerElementId(newAnswerId))
    setNewAnswerId(null)
    target?.scrollIntoView({ block: 'start' })
    target?.focus()
  }

  // ---- 보내기 ----
  const send = async (question: string, fromComposer: boolean) => {
    setNotice((n) => (n === 'conflict' ? null : n))
    setSending(question)
    try {
      const created = await chatApi.create(question)
      upsert([created])
      setNotice(null)
      // 보내는 동안 글을 바꿨으면 지우지 않는다.
      if (fromComposer && useChatStore.getState().draft.trim() === question) setDraft('')
      setAnnouncement('질문을 보냈습니다. 답변을 기다리는 중입니다.')
    } catch (error) {
      const status = error instanceof HttpError ? error.status : 0
      if (status === 401) expireSession()
      else if (status === 409) {
        // 화면이 모르는 미완료 질문(다른 탭 등)이 있다. 기록을 다시 받아 보여 준 뒤 안내한다.
        await refreshLatest().catch((e: unknown) => {
          if (isUnauthorized(e)) expireSession()
        })
        setNotice('conflict')
      } else if (status === 422 || status === 400) setNotice('invalid')
      else if (status === 503) setNotice('busy')
      else {
        // 네트워크 오류나 서버 오류: 접수됐는지 모르므로 한 번 다시 확인한다.
        setNotice('network')
        refresh()
      }
    } finally {
      setSending(null)
    }
  }

  const onSubmit = () => {
    if (!active || hasPending) return
    void send(draft.trim(), true)
  }
  const onRetry = (question: string) => {
    if (!active || hasPending) return
    void send(question, false)
  }

  const retryDisabled = hasPending || sessionExpired
  const firstLoadFailed = !loaded && history.isError && !isUnauthorized(history.error)

  // 409 안내는 미완료 질문이 끝나면(완료·실패 반영) 보이지 않는다.
  const visibleNotice = notice === 'conflict' && !hasPending ? null : notice
  const shownNotice: NoticeKind | null = sessionExpired ? 'session' : visibleNotice
  // 날짜가 바뀌는 첫 턴 위에 구분선을 넣는다.
  const rows = messages.map((m, i) => ({ message: m, divider: i === 0 || localDayKey(m.created_at) !== localDayKey(messages[i - 1].created_at) }))

  return (
    <main className={`cs-main ${styles.main}`}>
      <header className={styles.header}>
        <h1 className={styles.title}>대화</h1>
        <ConnectionBadge status={active ? realtime : 'connecting'} />
      </header>

      <section ref={scrollRef} className={styles.scroll} aria-label="대화 기록" onScroll={onScroll}>
        <div className={styles.column}>
          {!loaded && !firstLoadFailed && showSkeleton && (
            <div className={styles.skeleton} role="status">
              <span className="cs-sr-only">대화 기록을 불러오는 중입니다</span>
              {[0, 1].map((i) => (
                <Fragment key={i}>
                  <div className={styles.skeletonQuestion} />
                  <div className={styles.skeletonAnswer}>
                    <span className={styles.botMark} style={{ opacity: 0.35 }} />
                    <div className={styles.skeletonLines}>
                      <div className="cs-hatch" style={{ width: '85%' }} />
                      <div className="cs-hatch" style={{ width: '50%' }} />
                    </div>
                  </div>
                </Fragment>
              ))}
            </div>
          )}

          {firstLoadFailed && (
            <div className={styles.loadFailed}>
              <div className="cs-notice is-error" role="alert" style={{ alignItems: 'center' }}>
                <span>대화 기록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</span>
              </div>
              <button type="button" className="cs-btn is-sm" onClick={() => void history.refetch()}>
                다시 시도
              </button>
            </div>
          )}

          {loaded && messages.length === 0 && sending === null && (
            <div className={styles.empty}>
              <div className={styles.emptyTitle}>무엇을 도와드릴까요?</div>
              <p className="cs-muted" style={{ fontSize: 15 }}>
                사내 문서에서 찾아 답해 드립니다. 답변에는 몇 분 걸릴 수 있고, 다른 화면에 다녀와도 기록에 남습니다.
              </p>
              <p className={styles.small}>대화 기록은 최근 90일 동안 보관됩니다.</p>
            </div>
          )}

          {loaded && messages.length > 0 && (
            <HistoryTop
              hasMore={!!history.hasNextPage}
              loading={history.isFetchingNextPage}
              failed={history.isFetchNextPageError}
              onLoadMore={loadOlder}
            />
          )}

          {(messages.length > 0 || sending !== null) && (
            <ol className={styles.list}>
              {rows.map(({ message: m, divider }) => {
                return (
                  <Fragment key={m.id}>
                    {divider && <li className={styles.dateDivider}>{formatDayLabel(m.created_at)}</li>}
                    <li className={styles.turn}>
                      <MessageTurn
                        message={m}
                        now={now}
                        retryDisabled={retryDisabled}
                        onRetry={onRetry}
                        realtimeDown={realtimeDown && active}
                        onCheckNow={refresh}
                      />
                    </li>
                  </Fragment>
                )
              })}
              {sending !== null && (
                <li className={styles.turn}>
                  <SendingTurn question={sending} />
                </li>
              )}
            </ol>
          )}

          {newAnswerId && (
            <button type="button" className={`cs-btn is-sm is-dark ${styles.newAnswer}`} onClick={goToNewAnswer}>
              새 답변
              <Icon name="chevronDown" size={16} />
            </button>
          )}
        </div>
      </section>

      <div className="cs-sr-only" role="status" aria-live="polite">
        {announcement}
      </div>

      <div className={styles.composerArea}>
        <div className={styles.column} style={{ gap: 10 }}>
          {shownNotice && <ComposerNotice kind={shownNotice} />}
          <Composer draft={draft} onDraftChange={setDraft} onSubmit={onSubmit} blocked={!active || sending !== null} waiting={hasPending} />
        </div>
      </div>
    </main>
  )
}
