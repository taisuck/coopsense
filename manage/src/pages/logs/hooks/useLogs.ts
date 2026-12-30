import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query'
import { logsApi, logsKeys } from '../api/logsApi.ts'
import type { LogParams } from '../types.ts'

// 네트워크 오류(TypeError)의 문구는 브라우저가 만든 영어라 한국어로 바꾼다.
function toReadable(error: Error | null): Error | null {
  return error instanceof TypeError ? new Error('서버와 통신하지 못했습니다. 잠시 후 다시 시도해 주세요.') : error
}

// 로그를 최신순으로 이어서 불러온다. params가 null이면 조회하지 않는다.
export function useLogs(params: LogParams | null) {
  const queryClient = useQueryClient()
  const queryKey = logsKeys.list(params)
  const query = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam, signal }) => logsApi.list(params ?? {}, pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.has_more ? (last.next_before ?? undefined) : undefined),
    enabled: params !== null,
    // 불러온 쪽을 저절로 다시 조회하지 않고, 전에 받은 목록도 다시 쓰지 않는다.
    staleTime: Infinity,
    gcTime: 0,
    refetchOnReconnect: false,
    // 기본값이면 오프라인일 때 오류 없이 기다리다가, 다시 이어지면 저절로 조회한다.
    networkMode: 'always',
  })

  return {
    logs: query.data?.pages.flatMap((page) => page.items),
    error: toReadable(query.error),
    hasMore: query.hasNextPage,
    isFetching: query.isFetching,
    isLoadingMore: query.isFetchingNextPage,
    // 다시 시도하는 동안에는 앞의 오류를 감춘다.
    isLoadMoreError: query.isFetchNextPageError && !query.isFetchingNextPage,
    loadMore: () => void query.fetchNextPage({ cancelRefetch: false }),
    // refetch는 불러온 쪽을 모두 다시 조회하므로, 비우고 처음 쪽만 조회한다.
    reload: () => void queryClient.resetQueries({ queryKey, exact: true }),
  }
}
