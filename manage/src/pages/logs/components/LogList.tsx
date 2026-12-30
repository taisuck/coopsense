import truncate from 'lodash/truncate'
import { useEffect, useRef, type CSSProperties } from 'react'
import { Button } from 'react-bootstrap'
import { LoadError } from '../../../shared/components/QueryState.tsx'
import { formatDateTimeSeconds } from '../../../shared/utils/format.ts'
import type { LogRead } from '../types.ts'
import { LogLevelBadge } from './LogLevelBadge.tsx'

// 화면 낭독기가 긴 문장을 끝까지 읽지 않게 글자 수로 먼저 자른다.
const MESSAGE_LENGTH = 200

const TWO_LINES: CSSProperties = { display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 2, overflow: 'hidden' }

interface Props {
  logs: LogRead[]
  hasMore: boolean
  loadingMore: boolean
  // 더 보기에 실패했을 때의 오류
  loadMoreError: Error | null
  onLoadMore: () => void
  onSelect: (log: LogRead) => void
}

export function LogList({ logs, hasMore, loadingMore, loadMoreError, onLoadMore, onSelect }: Props) {
  const listRef = useRef<HTMLUListElement>(null)
  const moreRef = useRef<HTMLButtonElement>(null)
  // 더 보기를 누를 때의 건수. 새로 붙은 첫 로그의 순서와 같다.
  const focusIndex = useRef<number | null>(null)

  // 더 보기로 붙은 첫 로그로 초점을 옮긴다. 기다리는 동안 다른 곳으로 간 초점은 뺏지 않는다.
  useEffect(() => {
    const index = focusIndex.current
    if (index === null || logs.length <= index) return
    focusIndex.current = null
    const active = document.activeElement
    if (active && active !== document.body && active !== moreRef.current) return
    listRef.current?.querySelectorAll<HTMLButtonElement>(':scope > li > button')[index]?.focus()
  }, [logs.length])

  const loadMore = () => {
    if (loadingMore) return
    focusIndex.current = logs.length
    onLoadMore()
  }

  return (
    <>
      <ul ref={listRef} className="list-group list-unstyled mb-0" aria-label="로그">
        {logs.map((log) => (
          <li key={log.id}>
            <button
              type="button"
              className="list-group-item list-group-item-action border-0 border-bottom rounded-0"
              onClick={(e) => {
                // Safari는 누른 버튼에 초점을 주지 않는다. 상세 창이 닫힐 때 돌아올 곳을 정해 둔다.
                e.currentTarget.focus()
                onSelect(log)
              }}
            >
              <span className="row g-2">
                <span className="col-12 col-xl-3">
                  <span className="d-block num small">{formatDateTimeSeconds(log.occurred_at)}</span>
                  <LogLevelBadge level={log.level} />
                </span>
                <span className="col-12 col-xl-6">
                  <span className="text-break" style={TWO_LINES}>
                    {truncate(log.message, { length: MESSAGE_LENGTH })}
                  </span>
                  <span className="d-block small font-monospace text-body-secondary text-break">{log.logger}</span>
                </span>
                {log.exception?.type && (
                  <span className="col-12 col-xl-3 small font-monospace text-break">{log.exception.type}</span>
                )}
              </span>
              <span className="visually-hidden">상세 보기</span>
            </button>
          </li>
        ))}
      </ul>
      {loadMoreError && (
        <div className="mt-3">
          <LoadError error={loadMoreError} />
        </div>
      )}
      {hasMore && (
        <div className="d-flex justify-content-center mt-3">
          <Button
            ref={moreRef}
            variant="outline-primary"
            className={loadingMore ? 'opacity-50' : undefined}
            aria-disabled={loadingMore || undefined}
            onClick={loadMore}
          >
            {loadingMore ? '불러오는 중' : loadMoreError ? '다시 시도' : '더 보기'}
          </Button>
        </div>
      )}
    </>
  )
}
