import { useRef, useState } from 'react'
import { Alert, Button } from 'react-bootstrap'
import { Icon } from '../../shared/components/Icon.tsx'
import { PageHeader } from '../../shared/components/PageHeader.tsx'
import { LoadError, Loading } from '../../shared/components/QueryState.tsx'
import { SectionCard } from '../../shared/components/SectionCard.tsx'
import { useDebouncedValue } from '../../shared/hooks/useDebouncedValue.ts'
import { LogDetailModal } from './components/LogDetailModal.tsx'
import { LogFilter } from './components/LogFilter.tsx'
import { LogList } from './components/LogList.tsx'
import { useLogs } from './hooks/useLogs.ts'
import { checkDates, EMPTY_FILTER, hasCondition, toParams } from './logFilter.ts'
import type { LogFilterValues, LogRead } from './types.ts'

const DATE_ERROR_ID = 'log-date-error'

export default function LogsPage() {
  const titleRef = useRef<HTMLSpanElement>(null)
  const [values, setValues] = useState<LogFilterValues>(EMPTY_FILTER)
  const [resetCount, setResetCount] = useState(0)
  const [selected, setSelected] = useState<LogRead | null>(null)
  const [showDetail, setShowDetail] = useState(false)

  // 네 값을 하나로 묶어 늦춘다. 여러 값이 함께 바뀌어도 한 번만 조회한다.
  const applied = useDebouncedValue(values)
  const dateError = checkDates(applied)
  const params = dateError ? null : toParams(applied)
  const { logs, error, hasMore, isFetching, isLoadingMore, isLoadMoreError, loadMore, reload } = useLogs(params)

  const reloadBlocked = isFetching || params === null
  const filtered = params !== null && hasCondition(params)

  const reset = () => {
    setValues(EMPTY_FILTER)
    setResetCount((n) => n + 1)
  }

  // 누른 버튼이 없어지는 동작은 먼저 카드 제목으로 초점을 옮긴다.
  const focusTitleThen = (action: () => void) => () => {
    titleRef.current?.focus()
    action()
  }

  let status = ''
  if (logs) {
    if (logs.length === 0) status = filtered ? '조건에 맞는 로그가 없습니다.' : '저장된 로그가 없습니다.'
    else status = hasMore ? `로그 ${logs.length}건을 표시했습니다. 더 있습니다.` : `로그 ${logs.length}건을 모두 표시했습니다.`
  }

  return (
    <>
      <PageHeader
        title="로그"
        description="API의 경고와 오류를 최근 30일까지 보여줍니다"
        actions={
          <Button
            variant="outline-primary"
            className={`d-inline-flex align-items-center gap-2${reloadBlocked ? ' opacity-50' : ''}`}
            // disabled는 초점을 잃게 하므로 쓰지 않는다.
            aria-disabled={reloadBlocked || undefined}
            onClick={() => {
              if (!reloadBlocked) reload()
            }}
          >
            <Icon name="arrow-clockwise" />
            <span>새로고침</span>
          </Button>
        }
      />
      <SectionCard
        title={
          <span ref={titleRef} tabIndex={-1}>
            로그 목록
          </span>
        }
      >
        <LogFilter
          values={values}
          resetCount={resetCount}
          dateError={dateError}
          dateErrorId={DATE_ERROR_ID}
          onChange={(patch) => setValues((prev) => ({ ...prev, ...patch }))}
          onReset={reset}
        />
        {/* 화면 낭독기가 바뀐 글자를 읽도록 늘 둔다. */}
        <p role="status" className="small text-body-secondary mt-3 mb-2">
          {status}
        </p>
        {dateError ? (
          <Alert variant="warning" id={DATE_ERROR_ID} className="mb-0">
            {dateError.message}
          </Alert>
        ) : logs ? (
          logs.length > 0 ? (
            <LogList
              logs={logs}
              hasMore={hasMore}
              loadingMore={isLoadingMore}
              loadMoreError={isLoadMoreError ? error : null}
              onLoadMore={loadMore}
              onSelect={(log) => {
                setSelected(log)
                setShowDetail(true)
              }}
            />
          ) : (
            filtered && (
              <div className="d-flex justify-content-center">
                <Button variant="outline-secondary" onClick={focusTitleThen(reset)}>
                  초기화
                </Button>
              </div>
            )
          )
        ) : error ? (
          <LoadError error={error} onRetry={focusTitleThen(reload)} />
        ) : (
          <Loading label="로그를 불러오는 중" />
        )}
      </SectionCard>
      <LogDetailModal show={showDetail} log={selected} onClose={() => setShowDetail(false)} />
    </>
  )
}
