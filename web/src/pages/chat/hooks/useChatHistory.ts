import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef } from 'react'
import { HttpError } from '../../../shared/api/httpClient.ts'
import { chatApi, chatKeys } from '../api/chatApi.ts'
import { findMessage, mergeLatestPage, upsertMessages, type HistoryData } from '../model.ts'
import type { ChatMessage, ChatMessagePage } from '../types.ts'

// 대화 히스토리. 첫 페이지(최신 20건)와 "이전 기록 더 보기"는 React Query 무한 쿼리로 받는다.
// 최신 페이지 재조회와 MQTT 알림은 refreshLatest/upsert로 캐시에 합친다 (상태를 앞 단계로 되돌리지 않는다).
// 무한 쿼리의 기본 refetch는 모든 페이지를 통째로 바꿔 늦게 온 응답이 더 새로운 상태를 덮을 수 있어 쓰지 않는다.
// 이미 화면에 있던 메시지의 상태가 바뀐 것 (스크린리더 알림, "새 답변" 버튼에 쓴다)
export interface StatusChange {
  before: ChatMessage
  after: ChatMessage
}

function statusChanges(data: HistoryData | undefined, next: HistoryData | undefined): StatusChange[] {
  if (!data || !next || data === next) return []
  const before = new Map(data.pages.flatMap((p) => p.items.map((m) => [m.id, m] as const)))
  const changes: StatusChange[] = []
  for (const page of next.pages) {
    for (const after of page.items) {
      const prev = before.get(after.id)
      if (prev && prev.status !== after.status) changes.push({ before: prev, after })
    }
  }
  return changes
}

export function useChatHistory(onStatusChange?: (changes: StatusChange[]) => void) {
  const queryClient = useQueryClient()
  const onChange = useRef(onStatusChange)
  useEffect(() => {
    onChange.current = onStatusChange
  })

  // 캐시를 바꾸고, 상태가 바뀐 메시지가 있으면 알린다.
  const apply = useCallback(
    (update: (data: HistoryData | undefined) => HistoryData | undefined) => {
      const current = queryClient.getQueryData<HistoryData>(chatKeys.messages)
      const next = update(current)
      if (next === current) return
      queryClient.setQueryData<HistoryData>(chatKeys.messages, next)
      const changes = statusChanges(current, next)
      if (changes.length > 0) onChange.current?.(changes)
    },
    [queryClient],
  )

  const query = useInfiniteQuery<ChatMessagePage, Error, HistoryData, typeof chatKeys.messages, string | null>({
    queryKey: chatKeys.messages,
    queryFn: ({ pageParam }) => chatApi.list({ before: pageParam }),
    initialPageParam: null,
    getNextPageParam: (last) => (last.has_more && last.next_before ? last.next_before : undefined),
    // 다시 받는 시점은 화면이 정한다 (진입, MQTT 접속, 화면이 다시 보임, 보조 폴링).
    staleTime: Infinity,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: (count, error) => !(error instanceof HttpError && error.status === 401) && count < 1,
  })

  // 최신 페이지를 다시 받아 합친다. 실패는 호출한 쪽이 정한다 (보통 조용히 무시, 401만 처리).
  const refreshLatest = useCallback(async () => {
    const fresh = await chatApi.list()
    apply((data) => mergeLatestPage(data, fresh))
  }, [apply])

  const upsert = useCallback(
    (messages: ChatMessage[]) => {
      apply((data) => upsertMessages(data, messages))
    },
    [apply],
  )

  // 화면(캐시)에 이미 있는 메시지인지
  const knows = useCallback((id: string) => !!findMessage(queryClient.getQueryData<HistoryData>(chatKeys.messages), id), [queryClient])

  return { ...query, refreshLatest, upsert, knows }
}
