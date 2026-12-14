import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { watchlistApi, watchlistKeys } from '../api/watchlistApi.ts'

// 종목 목록은 자주 바뀌지 않으므로 한 번 받은 뒤 다시 받지 않는다.
export function useStocks() {
  return useQuery({ queryKey: watchlistKeys.stocks, queryFn: watchlistApi.stocks, staleTime: Infinity })
}

export function useWatchlist() {
  return useQuery({ queryKey: watchlistKeys.watchlist, queryFn: watchlistApi.list })
}

// 등록에 성공하거나 이미 등록된 종목(409)이면 목록을 다시 받는다.
export function useAddWatchlistStock() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: watchlistApi.add,
    onSettled: () => queryClient.invalidateQueries({ queryKey: watchlistKeys.watchlist }),
  })
}

// 삭제에 성공하거나 이미 없는 종목(404)이면 목록을 다시 받는다.
export function useRemoveWatchlistStock() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: watchlistApi.remove,
    onSettled: () => queryClient.invalidateQueries({ queryKey: watchlistKeys.watchlist }),
  })
}
